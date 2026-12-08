const Delivery = require('../../models/Delivery');
const Profile = require('../../models/VolunteerProfile');
const Donation = require('../../models/Donation');
const routing = require('./routing');
const { validPoint } = require('../logistics/input');
const { checkHandover } = require('../donations/safety');
const { HttpError } = require('../../utils/httpError');

// Returns only genuine estimates. A missing route never becomes a fabricated ETA.
async function feasibility(delivery, profile, now = Date.now()) {
  if (!routing.endpoint() || !profile.routeConsent || !['car', 'van'].includes(profile.transportation)) return null;
  if (![profile.serviceCenter, delivery.pickup?.coordinates, delivery.dropoff?.coordinates].every(validPoint)) return null;
  const arrival = await routing.road(profile.serviceCenter, delivery.pickup.coordinates);
  const carrying = await routing.road(delivery.pickup.coordinates, delivery.dropoff.coordinates);
  if (!arrival || !carrying || arrival.durationSeconds + carrying.durationSeconds + 600 > (profile.maxRouteMinutes || 120) * 60) return null;
  const handling = 5 * 60_000;
  const windows = profile.availability.map(window => {
    const pickupAt = Math.max(now, +window.start) + arrival.durationSeconds * 1000;
    const start = Math.max(pickupAt, +delivery.pickupStart);
    const finish = start + handling + carrying.durationSeconds * 1000 + handling;
    return { start, finish, windowEnd: +window.end };
  });
  const window = windows.find(item => item.start + handling < +delivery.pickupEnd && item.finish < +delivery.deadline && item.finish <= item.windowEnd);
  if (!window) return null;
  return { arrivalSeconds: arrival.durationSeconds, carryingSeconds: carrying.durationSeconds,
    roadMeters: arrival.distanceMeters + carrying.distanceMeters, estimatedCompletion: new Date(window.finish),
    score: Math.round(Math.max(0, 100 * (1 - arrival.durationSeconds / Math.max(1, (+delivery.pickupEnd - now) / 1000)))),
    reasons: ['Availability covers pickup and drop-off', 'Declared transport storage and capacity match', 'Estimated road journey fits the food deadline'] };
}

async function rankTasks(tasks, actor) {
  const profile = await Profile.findOne({ user: actor._id });
  const busy = await Delivery.exists({ activeFor: actor._id });
  if (busy) return { tasks: [], busy: true };
  const result = [];
  const until = Date.now() + 10_000;
  for (const task of tasks) {
    if (Date.now() > until) break;
    const delivery = await Delivery.findOne({ _id: task._id, status: 'available' }).select('+pickup +dropoff');
    if (!delivery) continue;
    const donation = await Donation.findById(delivery.donation).select('+organization +safetyHold');
    if (!donation || donation.safetyHold) continue;
    try { await checkHandover(donation, { _id: delivery.recipient }); }
    catch (error) { if (error instanceof HttpError && error.status < 500) continue; throw error; }
    try {
      const canRoute = Boolean(routing.endpoint() && profile.routeConsent && ['car', 'van'].includes(profile.transportation) &&
        validPoint(delivery.pickup?.coordinates) && validPoint(delivery.dropoff?.coordinates));
      const route = await feasibility(delivery, profile);
      if (canRoute && !route) continue;
      // Manual city/radius suggestions remain usable when no road service is configured.
      result.push({ ...task, route, feasibility: route ? 'road-estimate' : 'needs-travel-check' });
    } catch (error) {
      if (!(error instanceof HttpError) || error.status < 500) throw error;
      result.push({ ...task, route: null, feasibility: 'routing-unavailable' });
    }
  }
  return { tasks: result.sort((a, b) => (b.route?.score ?? -1) - (a.route?.score ?? -1) || +a.pickupEnd - +b.pickupEnd),
    busy: false, routeChecked: Boolean(routing.endpoint() && profile?.routeConsent), truncatedByTime: Date.now() > until };
}
module.exports = { feasibility, rankTasks };
