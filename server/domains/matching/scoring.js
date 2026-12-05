const { calculateDistance } = require('../../utils/geocoder');
const clamp = value => Math.max(0, Math.min(1, value));
const defaults = { distance: 25, travel: 25, expiry: 20, demand: 20, fairness: 10 };

function weights() {
  const result = { ...defaults };
  if (process.env.FOODSHARE_MATCH_WEIGHTS) {
    const input = JSON.parse(process.env.FOODSHARE_MATCH_WEIGHTS);
    if (!input || Array.isArray(input) || Object.keys(input).some(key => !Object.hasOwn(result, key))) throw new Error('Invalid matching weights');
    Object.assign(result, input);
  }
  if (Object.values(result).some(value => !Number.isFinite(value) || value < 0) ||
      Object.values(result).reduce((sum, value) => sum + value, 0) <= 0) throw new Error('Matching weights must be nonnegative with positive sum');
  return result;
}

function evaluate(donation, preferences, journeySeconds, demand, now = Date.now(), config = weights()) {
  const { origin, radiusMiles, maxTravelMinutes, handlingMinutes } = preferences;
  const point = donation.location?.coordinates?.coordinates;
  if (!point || !point.some(Boolean) || !Number.isFinite(journeySeconds) || journeySeconds < 0) return null;
  const distance = calculateDistance(origin[1], origin[0], point[1], point[0]);
  if (distance > radiusMiles || journeySeconds > maxTravelMinutes * 60) return null;
  const arrival = Math.max(now + journeySeconds * 1000, +(preferences.earliestAt || 0));
  const pickupAt = Math.max(arrival, +donation.pickupWindow.startTime);
  // Round trip returns food to the recipient. The two directions must be requested separately.
  const completedAt = pickupAt + handlingMinutes * 60_000 + preferences.returnSeconds * 1000;
  if (pickupAt + handlingMinutes * 60_000 >= +donation.pickupWindow.endTime ||
      completedAt >= +donation.expiryDate || (preferences.latestAt && completedAt > +preferences.latestAt)) return null;
  const factors = {
    distance: clamp(1 - distance / radiusMiles),
    travel: clamp(1 - journeySeconds / (maxTravelMinutes * 60)),
    expiry: clamp(1 - (donation.expiryDate - now) / 86_400_000),
    fairness: 1 / (1 + (preferences.recentAllocations || 0)),
    demand: demand ? (demand.urgency === 'high' ? 1 : demand.urgency === 'medium' ? 0.65 : 0.3) : 0
  };
  const sum = Object.values(config).reduce((total, value) => total + value, 0);
  const score = Math.round(Object.entries(config).reduce((total, [key, value]) => total + factors[key] * value, 0) / sum * 10000) / 100;
  const reasons = ['Fits declared storage and receiving requirements', 'Estimated round trip fits the handover deadlines'];
  if (distance <= radiusMiles / 3) reasons.push('Close to your collection area');
  if ((preferences.recentAllocations || 0) === 0) reasons.push('No recorded allocations to your account in the last 30 days');
  if (demand) reasons.push('Matches your active food request');
  if (donation.isUrgent || factors.expiry > 0.75) reasons.push('Requires prompt collection');
  return { score, reasons, straightLineMiles: Math.round(distance * 10) / 10,
    outboundSeconds: journeySeconds, returnSeconds: preferences.returnSeconds,
    estimatedCompletion: new Date(completedAt), factors };
}

function sortMatches(left, right) {
  return right.match.score - left.match.score || +left.expiryDate - +right.expiryDate || String(left._id).localeCompare(String(right._id));
}
module.exports = { evaluate, weights, sortMatches };
