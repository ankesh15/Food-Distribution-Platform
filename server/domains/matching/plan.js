const routing = require('./routing');
const { find, operational } = require('../logistics/access');
const { validPoint } = require('../logistics/input');
const { HttpError } = require('../../utils/httpError');

async function plan(req, res) {
  const task = await find(req.params.id, req.user, { fields: '+pickup +dropoff' });
  if (!await operational(task)) throw new HttpError(409, 'Route plan requires an active eligible assignment');
  if (!validPoint(task.pickup.coordinates) || !validPoint(task.dropoff.coordinates)) {
    return res.json({ feasible: false, reason: 'missing-address-coordinates', stops: [] });
  }
  const leg = await routing.road(task.pickup.coordinates, task.dropoff.coordinates, { geometry: true });
  if (!leg) return res.json({ feasible: false, reason: 'routing-unavailable', stops: [] });
  const now = Date.now();
  const pendingPickup = task.status === 'assigned';
  const pickupAt = pendingPickup ? Math.max(now, +task.pickupStart) : now;
  const finish = pickupAt + leg.durationSeconds * 1000 + (pendingPickup ? 10 : 5) * 60_000;
  const current = await find(req.params.id, req.user);
  if (current.thread !== task.thread || !await operational(current)) throw new HttpError(409, 'Assignment changed. Refresh the plan.');
  const feasible = finish < +task.deadline && (!pendingPickup || pickupAt + 5 * 60_000 < +task.pickupEnd);
  res.json({ feasible, reason: feasible ? undefined : 'deadline-cannot-be-met',
    estimatedCompletion: new Date(finish), durationSeconds: leg.durationSeconds, distanceMeters: leg.distanceMeters,
    coordinates: leg.coordinates,
    stops: pendingPickup ? [{ kind: 'pickup', estimatedAt: new Date(pickupAt) }, { kind: 'drop-off', estimatedAt: new Date(finish) }] :
      [{ kind: 'drop-off', estimatedAt: new Date(finish) }],
    assumption: 'Starts at the pickup location. Five minutes handling at each remaining handover. Provider estimate excludes live traffic.',
    optimization: 'Only one active task is permitted. Pickup must precede drop-off, so this is the only permitted stop order.' });
}
module.exports = { plan };
