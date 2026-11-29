const VolunteerProfile = require('../../models/VolunteerProfile');
const Delivery = require('../../models/Delivery');
const Organization = require('../../models/Organization');
const { HttpError } = require('../../utils/httpError');
const { volunteerSettings, areaKey } = require('./input');
const { requireApproved, donationWindow } = require('./access');
const { pagination, pageInfo } = require('../../utils/query');
const Donation = require('../../models/Donation');

function capacityFilter({ amount, unit }) {
  const options = [{ 'quantity.unit': unit, 'quantity.amount': { $lte: amount } }];
  if (unit === 'kilograms') options.push({ 'quantity.unit': 'pounds', 'quantity.amount': { $lte: amount / 0.45359237 } });
  if (unit === 'pounds') options.push({ 'quantity.unit': 'kilograms', 'quantity.amount': { $lte: amount * 0.45359237 } });
  return options;
}

function matchProfile(profile, now = new Date()) {
  const [lon, lat] = profile.serviceCenter;
  const angle = Math.PI / 180;
  const coordinate = index => ({ $multiply: [angle, { $arrayElemAt: ['$origin', index] }] });
  const cosine = { $add: [
    { $multiply: [Math.sin(lat * angle), { $sin: coordinate(1) }] },
    { $multiply: [Math.cos(lat * angle), { $cos: coordinate(1) }, { $cos: { $subtract: [coordinate(0), lon * angle] } }] }
  ] };
  return {
    status: 'available', pickupEnd: { $gt: now }, deadline: { $gt: now },
    $and: [
      { $or: capacityFilter(profile.capacity) },
      { $or: [{ storage: { $exists: false } }, { storage: { $in: profile.storage } }] },
      { $or: [
        { origin: { $exists: false }, areaKey: areaKey(profile.serviceCity) },
        { $expr: { $cond: [{ $isArray: '$origin' }, { $gte: [cosine, Math.cos(profile.radiusMiles / 3959)] }, false] } }
      ] },
      { $or: profile.availability.filter(window => window.end > now)
        .map(window => ({ pickupStart: { $lt: window.end }, pickupEnd: { $gt: new Date(Math.max(+now, +window.start)) } })) }
    ]
  };
}

async function myProfile(req, res) {
  const [profile, verification] = await Promise.all([
    VolunteerProfile.findOne({ user: req.user._id }),
    Organization.findOne({ owner: req.user._id, type: 'individual-volunteer' }).select('status')
  ]);
  res.json({ profile, verification: verification?.status || 'not-submitted' });
}

async function saveProfile(req, res) {
  const values = volunteerSettings(req.body);
  const profile = await VolunteerProfile.findOneAndUpdate({ user: req.user._id },
    { $set: values, $inc: { __v: 1 } }, { upsert: true, new: true, runValidators: true });
  res.json({ profile });
}

async function recommendations(req, res) {
  await requireApproved(req.user);
  const profile = await VolunteerProfile.findOne({ user: req.user._id });
  if (!profile) throw new HttpError(409, 'Save your volunteer preferences and availability first');
  const { page, limit, skip } = pagination(req.query, 15);
  const match = matchProfile(profile);
  if (!match.$and.at(-1).$or.length) return res.json({ tasks: [], ...pageInfo(0, page, limit) });
  const pipeline = [
    { $match: match },
    { $lookup: { from: 'deliverydeclines', let: { id: '$_id', round: '$thread' },
      pipeline: [{ $match: { volunteer: req.user._id, $expr: { $and: [
        { $eq: ['$delivery', '$$id'] }, { $eq: ['$thread', '$$round'] }
      ] } } }, { $limit: 1 }], as: 'declined' } },
    { $match: { declined: [] } },
    { $lookup: { from: 'donations', localField: 'donation', foreignField: '_id', pipeline: [
      { $match: { status: 'claimed', safetyHold: { $exists: false } } }, { $project: { _id: 1 } }
    ], as: 'eligible' } },
    { $match: { 'eligible.0': { $exists: true } } },
    { $project: { title: 1, quantity: 1, storage: 1, status: 1, pickupCity: 1, destinationCity: 1,
      pickupStart: 1, pickupEnd: 1, deadline: 1, mappedPickup: { $isArray: '$origin' } } },
    { $facet: { tasks: [{ $sort: { pickupEnd: 1, _id: 1 } }, { $skip: skip }, { $limit: limit }], totals: [{ $count: 'count' }] } }
  ];
  const [result] = await Delivery.aggregate(pipeline).option({ maxTimeMS: 3500 });
  const ranked = await require('../matching/volunteer').rankTasks(result.tasks, req.user);
  res.json({ ...ranked, ...pageInfo(ranked.busy ? 0 : result.totals[0]?.count || 0, page, limit) });
}

async function canAccept(delivery, actor, session) {
  const profile = await VolunteerProfile.findOne({ user: actor._id }, null, { session });
  if (!profile) return false;
  const match = matchProfile(profile);
  if (!match.$and.at(-1).$or.length) return false;
  const candidate = await Delivery.exists({ ...match, _id: delivery._id }).session(session);
  if (!candidate) return false;
  if (profile.routeConsent && process.env.FOODSHARE_OSRM_URL && ['car', 'van'].includes(profile.transportation)) {
    const current = await Delivery.findById(delivery._id, null, { session }).select('+pickup +dropoff');
    if (!await require('../matching/volunteer').feasibility(current, profile)) return false;
  }
  const donation = await Donation.exists(donationWindow(delivery)).session(session);
  if (!donation) return false;
  const result = await VolunteerProfile.updateOne({ _id: profile._id, __v: profile.__v }, { $inc: { __v: 1 } },
    { session, timestamps: false });
  return result.matchedCount === 1;
}

module.exports = { myProfile, saveProfile, recommendations, canAccept };
