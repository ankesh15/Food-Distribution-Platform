const { randomUUID } = require('node:crypto');
const Delivery = require('../../models/Delivery');
const Location = require('../../models/DeliveryLocation');
const { HttpError } = require('../../utils/httpError');
const { atomicWhenSupported } = require('../../utils/transaction');
const { owns } = require('../donations/lifecycle');
const { find, operational, requireTransaction, notify } = require('./access');
const { locationSample, validPoint } = require('./input');

const freshnessMs = 90_000;
const fields = '+consent +pickup +dropoff';

async function consent(req, res) {
  const { enabled, consentId } = req.body;
  if (typeof enabled !== 'boolean' || (consentId !== undefined && (typeof consentId !== 'string' || !/^[a-f\d-]{36}$/i.test(consentId)))) {
    throw new HttpError(400, 'Provide valid location consent');
  }
  await requireTransaction(Delivery.db);
  const result = await atomicWhenSupported(Delivery.db, async session => {
    const delivery = await find(req.params.id, req.user, { session, fields });
    if (!owns(delivery.volunteer, req.user)) throw new HttpError(403, 'Only the assigned volunteer can share their location');
    if (enabled && !await operational(delivery, session, true)) throw new HttpError(409, 'Delivery tracking is unavailable');
    if (!enabled && consentId && delivery.consent?.id !== consentId) return { delivery, changed: false };
    delivery.consent = enabled ? { session: req.auth.session._id, id: randomUUID() } : undefined;
    await delivery.save({ session });
    await Location.deleteOne({ delivery: delivery._id }, { session });
    return { delivery, changed: true };
  });
  if (result.changed) notify(req.app.get('io'), result.delivery, 'delivery-tracking-changed');
  res.json(enabled ? { sharing: true, consentId: result.delivery.consent.id } : { sharing: false });
}

async function update(req, res) {
  const fix = locationSample(req.body);
  await requireTransaction(Delivery.db);
  const delivery = await atomicWhenSupported(Delivery.db, async session => {
    const record = await find(req.params.id, req.user, { session, fields });
    if (!owns(record.volunteer, req.user) || !record.consent || record.consent.id !== req.body.consentId ||
        String(record.consent.session) !== String(req.auth.session._id)) throw new HttpError(403, 'Location consent is required for this device');
    if (!await operational(record, session)) throw new HttpError(409, 'Delivery tracking is unavailable');
    const last = await Location.findOne({ delivery: record._id }, null, { session }).select('capturedAt');
    if (last && +fix.capturedAt - +last.capturedAt < 4000) throw new HttpError(429, 'Wait before sending another location');
    // Serialize location writes against consent withdrawal and assignment transitions.
    await Delivery.updateOne({ _id: record._id, 'consent.id': record.consent.id },
      { $inc: { __v: 1 } }, { session, timestamps: false });
    await Location.updateOne({ delivery: record._id }, { $set: {
      ...fix, consentId: record.consent.id, volunteer: req.user._id, thread: record.thread,
      expiresAt: new Date(+fix.capturedAt + freshnessMs)
    } }, { upsert: true, session, runValidators: true });
    return record;
  });
  notify(req.app.get('io'), delivery, 'delivery-tracking-changed');
  res.status(204).end();
}

async function current(req, res) {
  const delivery = await find(req.params.id, req.user, { fields });
  const available = await operational(delivery);
  let point;
  if (available && delivery.consent) {
    const record = await Location.findOne({ delivery: delivery._id, volunteer: delivery.volunteer, thread: delivery.thread,
      consentId: delivery.consent.id, expiresAt: { $gt: new Date() } }).select('coordinates accuracy capturedAt -_id').lean();
    // Recheck membership and the current consent after reading the latest fix.
    if (record && await Delivery.exists({ _id: delivery._id, thread: delivery.thread, status: delivery.status,
      'consent.id': delivery.consent.id })) point = record;
  }
  res.json({ available, sharing: available && Boolean(delivery.consent),
    freshness: point ? 'live' : available && delivery.consent ? 'waiting-or-stale' : 'off', location: point || null });
}

const { endpoint: osrmBase, road } = require('../matching/routing');

async function route(req, res) {
  const delivery = await find(req.params.id, req.user, { fields });
  if (!await operational(delivery)) throw new HttpError(409, 'Route is available during an active delivery');
  const endpoint = osrmBase();
  if (!endpoint) return res.json({ route: null, reason: 'routing-not-configured' });
  const [origin, target] = [delivery.pickup.coordinates, delivery.dropoff.coordinates];
  if (!validPoint(origin) || !validPoint(target)) return res.json({ route: null, reason: 'missing-address-coordinates' });
  const preferences = await require('../../models/VolunteerProfile').findOne({ user: delivery.volunteer }).select('transportation');
  if (!['car', 'van'].includes(preferences?.transportation)) return res.json({ route: null, reason: 'routing-mode-unavailable' });
  const selected = await road(origin, target, { geometry: true });
  if (!selected) return res.json({ route: null, reason: 'road-route-unavailable' });
  const current = await find(req.params.id, req.user, { fields });
  if (current.thread !== delivery.thread || !await operational(current)) throw new HttpError(409, 'Route is unavailable for this delivery');
  res.json({ route: { coordinates: selected.coordinates, distanceMeters: selected.distanceMeters, durationSeconds: selected.durationSeconds } });
}

module.exports = { consent, update, current, route, osrmBase };
