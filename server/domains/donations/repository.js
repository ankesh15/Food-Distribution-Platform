const Donation = require('../../models/Donation');
const { applyStatus } = require('../../utils/donationStatus');
const { coarseRadius, viewport, coarseDistance } = require('../../utils/locationPrivacy');
const { condition } = require('./lifecycle');
const { pagination, pageInfo, escapeRegex, donationSort } = require('../../utils/query');

const donorFields = 'profile.firstName profile.lastName profile.organization';
const listingFields = 'title description foodType quantity preparationDate expiryDate pickupWindow allergens isUrgent tags images donor safety status createdAt location';

async function list(options) {
  const { status, foodType, search, latitude, longitude, maxDistance = 50,
    isUrgent, sortBy = 'createdAt', sortOrder = 'desc' } = options;
  const { page, limit, skip } = pagination(options, 10);
  const query = { safetyHold: { $exists: false } };
  applyStatus(query, status);
  if (foodType) query.foodType = { $eq: foodType };
  if (isUrgent !== undefined) query.isUrgent = isUrgent === 'true';
  if (search?.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    (query.$and ??= []).push({ $or: ['title', 'description', 'location.address.city'].map(key => ({
      [key]: { $regex: regex }
    })) });
  }
  if (latitude !== undefined) {
    query['location.coordinates'] = { $geoWithin: { $centerSphere: [[Number(longitude), Number(latitude)], (Number(maxDistance) + 5) / 3958.8] } };
    query.$expr = coarseRadius('location.coordinates.coordinates', Number(longitude), Number(latitude), Number(maxDistance));
  }
  if (options.west !== undefined) {
    (query.$and ??= []).push({ $expr: viewport('location.coordinates.coordinates',
      Number(options.west), Number(options.south), Number(options.east), Number(options.north)) });
    query['location.coordinates.coordinates'] = { $ne: [0, 0] };
  }
  if (sortBy === 'distance') {
    const [result] = await Donation.aggregate([
      { $match: query },
      { $set: { distanceMiles: coarseDistance('location.coordinates.coordinates', Number(longitude), Number(latitude)) } },
      { $facet: { rows: [{ $sort: { distanceMiles: sortOrder === 'desc' ? -1 : 1, _id: 1 } },
        { $skip: skip }, { $limit: limit }, { $project: Object.fromEntries(listingFields.split(' ').concat('distanceMiles').map(field => [field, 1])) }],
        total: [{ $count: 'count' }] } }
    ]).option({ maxTimeMS: 3500 });
    const hydrated = result.rows.map(row => Donation.hydrate(row));
    await Donation.populate(hydrated, { path: 'donor', select: donorFields });
    return { donations: hydrated, ...pageInfo(result.total[0]?.count || 0, page, limit) };
  }
  const [donations, total] = await Promise.all([
    Donation.find(query).select(listingFields).sort(donationSort(sortBy, sortOrder))
      .limit(limit).skip(skip).populate('donor', donorFields).maxTimeMS(3500),
    Donation.countDocuments(query).maxTimeMS(3500)
  ]);
  return { donations, ...pageInfo(total, page, limit) };
}

function find(id, session) {
  return Donation.findById(id, null, { session }).select('+safetyHold +organization +delivery');
}

function modify(action, donation, actor, now, values, session) {
  const filter = condition(action, donation, actor, now);
  if (action === 'delete') return Donation.findOneAndDelete(filter, { session });
  return Donation.findOneAndUpdate(filter, { $set: values, $inc: { __v: 1 } },
    { new: true, session, runValidators: true });
}

module.exports = { list, find, modify, donorFields };
