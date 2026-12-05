const { activeAccount } = require('../../config/accountPolicy');
const { createHash } = require('node:crypto');
const Recommendation = require('../../models/Recommendation');
const Donation = require('../../models/Donation');
const User = require('../../models/User');
const Preferences = require('../../models/MatchingPreferences');
const FoodRequest = require('../../models/FoodRequest');
const { checkHandover, checkFood } = require('../donations/safety');
const { publicLocation } = require('../../utils/locationPrivacy');
const { HttpError } = require('../../utils/httpError');
const { foodSafetyPolicy } = require('../../config/foodSafety');
const { evaluate, sortMatches } = require('./scoring');
const { demandCompatible, demandWindow } = require('./demand');
const routing = require('./routing');

function compatible(donation, requirements) {
  const safety = donation.safety;
  if (!safety || !requirements.storage.includes(safety.storage) ||
      (requirements.vegetarianOnly && safety.dietary !== 'vegetarian') ||
      (requirements.categories.length && !requirements.categories.includes(donation.foodType)) ||
      donation.quantity.unit !== requirements.capacity.unit || donation.quantity.amount > requirements.capacity.amount) return false;
  const allergens = donation.allergens || [];
  return !requirements.excludedAllergens.length ||
    (allergens.length > 0 && !allergens.some(item => requirements.excludedAllergens.includes(item)));
}

async function recommendations(actor, { requestId, donationId } = {}, internal = false) {
  const preferences = await Preferences.findOne({ owner: actor._id }).lean();
  if (!preferences || !preferences.routeConsent) throw new HttpError(409, 'Save collection requirements and approve road travel calculations first');
  if (!routing.endpoint()) return { recommendations: [], unavailable: 'routing-not-configured', truncated: false };
  let demand;
  if (requestId) {
    demand = await FoodRequest.findOne({ _id: { $eq: requestId }, recipient: actor._id, status: 'open',
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }] }).lean();
    if (!demand) throw new HttpError(404, 'Active food request not found');
  }
  preferences.recentAllocations = await Donation.countDocuments({
    'claimedBy.recipient': actor._id, 'claimedBy.claimedAt': { $gte: new Date(Date.now() - 30 * 86_400_000) }
  }).maxTimeMS(3500);
  const now = new Date();
  const candidates = await Donation.find({
    ...(donationId ? { _id: { $eq: donationId } } : {}),
    status: 'available', donor: { $ne: actor._id }, delivery: { $exists: false }, safetyHold: { $exists: false },
    'claimedBy.recipient': null, expiryDate: { $gt: now }, 'pickupWindow.endTime': { $gt: now },
    ...(demand && demand.foodType !== 'other' ? { foodType: demand.foodType } : {})
  }).select('+organization').sort({ expiryDate: 1, _id: 1 }).limit(21).maxTimeMS(3500);
  const matches = [];
  const evaluated = new Map();
  let unavailable = 0;
  const stopAt = Date.now() + 12_000;
  let timeLimited = false;
  for (const donation of candidates.slice(0, 20)) {
    if (Date.now() >= stopAt) { timeLimited = true; break; }
    if (!compatible(donation, preferences) || !demandCompatible(donation, demand)) continue;
    const donor = await User.exists(activeAccount({ _id: donation.donor }));
    if (!donor) continue;
    try { await checkHandover(donation, actor); }
    catch (error) { if (error instanceof HttpError && error.status < 500) continue; throw error; }
    if (demand?.structuredQuantity && (donation.quantity.unit !== demand.structuredQuantity.unit ||
        donation.quantity.amount > demand.structuredQuantity.amount)) continue;
    const point = donation.location?.coordinates?.coordinates;
    if (!point || !point.some(Boolean)) continue;
    let outbound, returning;
    try {
      outbound = await routing.road(preferences.origin, point);
      returning = await routing.road(point, preferences.origin);
    } catch (error) {
      if (error instanceof HttpError && error.status >= 500) { unavailable += 1; continue; }
      throw error;
    }
    if (!outbound || !returning) continue;
    const match = evaluate(donation, { ...preferences, returnSeconds: returning.durationSeconds,
      ...demandWindow(demand) }, outbound.durationSeconds, demand, +now);
    if (!match) continue;
    evaluated.set(String(donation._id), { donation, returnSeconds: returning.durationSeconds, outboundSeconds: outbound.durationSeconds });
    matches.push({
      _id: donation._id, title: donation.title, foodType: donation.foodType, quantity: donation.quantity,
      expiryDate: donation.expiryDate, ...(internal ? { revision: donation.__v, preferences } : {}), location: publicLocation(donation.location), pickupEnd: donation.pickupWindow.endTime, match
    });
  }
  // Provider latency must not turn an elapsed listing into an eligible recommendation.
  const stillAvailable = await Donation.find({
    _id: { $in: matches.map(item => item._id) }, status: 'available', safetyHold: { $exists: false },
    delivery: { $exists: false }, expiryDate: { $gt: new Date() }, 'pickupWindow.endTime': { $gt: new Date() }
  }).select('_id __v');
  const revisions = new Map(stillAvailable.map(item => [String(item._id), item.__v]));
  const finalMatches = [];
  for (const item of matches) {
    const original = evaluated.get(String(item._id));
    if (revisions.get(String(item._id)) !== original.donation.__v) continue;
    const match = evaluate(original.donation, { ...preferences, returnSeconds: original.returnSeconds,
      ...demandWindow(demand) }, original.outboundSeconds, demand, Date.now());
    if (match) finalMatches.push({ ...item, match });
  }
  for (const item of finalMatches) {
    const donation = evaluated.get(String(item._id)).donation;
    const key = createHash('sha256').update([actor._id, item._id, donation.__v, preferences.__v, requestId || ''].join('/')).digest('hex');
    const receipt = await Recommendation.findOneAndUpdate({ key }, { $setOnInsert: {
      recipient: actor._id, donor: donation.donor, donation: item._id, request: requestId, score: item.match.score,
      category: item.foodType, unit: donation.quantity.unit, generatedAt: new Date(), expiresAt: new Date(Date.now() + 90 * 86_400_000)
    } }, { upsert: true, new: true, runValidators: true });
    item.recommendationId = receipt._id;
  }
  return { recommendations: finalMatches.sort(sortMatches).slice(0, 20),
    truncated: timeLimited || candidates.length > 20, unavailableCandidates: unavailable,
    assumptions: 'Car round trip from your saved collection point. Provider travel estimates exclude live traffic. Eligibility is checked again when claiming.' };
}

async function claim(id, actor, io, requestId, demandId) {
  // Re-evaluate the shortlist immediately before the existing atomic reservation.
  const result = await recommendations(actor, { requestId: demandId, donationId: id }, true);
  const match = result.recommendations.find(item => String(item._id) === String(id));
  if (!match) throw new HttpError(409, 'This recommendation is no longer eligible. Refresh your matches.');
  let demand;
  if (demandId) demand = await FoodRequest.findOne({ _id: { $eq: demandId }, recipient: actor._id, status: 'open' });
  if (demandId && !demand) throw new HttpError(409, 'The food request changed. Refresh your matches.');
  return require('../donations/service').change('claim', id, actor, io, requestId, async (donation, session) => {
    const current = await Preferences.findOne({ owner: actor._id }, null, { session });
    if (!current || current.__v !== match.preferences.__v || donation.__v !== match.revision) {
      throw new HttpError(409, 'Requirements or listing changed. Refresh your matches.');
    }
    if (demandId) {
      const currentDemand = await FoodRequest.findOne({ _id: { $eq: demandId }, recipient: actor._id, status: 'open',
        updatedAt: demand.updatedAt, $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }]
      }, null, { session });
      if (!currentDemand || !demandCompatible(donation, currentDemand) || (currentDemand.foodType !== 'other' && currentDemand.foodType !== donation.foodType) ||
          (currentDemand.structuredQuantity && (donation.quantity.unit !== currentDemand.structuredQuantity.unit ||
            donation.quantity.amount > currentDemand.structuredQuantity.amount))) {
        throw new HttpError(409, 'The request is no longer compatible');
      }
      if (session) await FoodRequest.updateOne({ _id: currentDemand._id, updatedAt: currentDemand.updatedAt },
        { $inc: { __v: 1 } }, { session, timestamps: false });
    }
    checkFood(donation, foodSafetyPolicy(), false);
    if (!compatible(donation, current) || !evaluate(donation, {
      ...current.toObject(), returnSeconds: match.match.returnSeconds, ...demandWindow(demand)
    }, match.match.outboundSeconds)) throw new HttpError(409, 'Collection is no longer feasible');
    if (session) await Preferences.updateOne({ _id: current._id, updatedAt: current.updatedAt },
      { $inc: { __v: 1 } }, { session, timestamps: false });
    return { matchRecommendation: match.recommendationId };
  });
}

module.exports = { recommendations, claim, compatible };
