const { activeAccount } = require('../../config/accountPolicy');
const Delivery = require('../../models/Delivery');
const Event = require('../../models/DeliveryEvent');
const Location = require('../../models/DeliveryLocation');
const Decline = require('../../models/DeliveryDecline');
const Donation = require('../../models/Donation');
const Incident = require('../../models/Incident');
const User = require('../../models/User');
const { HttpError } = require('../../utils/httpError');
const { owns } = require('../donations/lifecycle');
const { checkHandover } = require('../donations/safety');
const { mutateWithInbox, emitLifecycle } = require('../notifications/delivery');
const { geocodeAddress } = require('../../utils/geocoder');
const { publicLocation } = require('../../utils/locationPrivacy');
const { openWindow, openWindowExpression } = require('../../utils/donationStatus');
const { atomicWhenSupported, supportsTransactions } = require('../../utils/transaction');
const { active, transitions } = require('../../../shared/logistics.json');
const { validId, validPoint, text, areaKey, destination } = require('./input');
const { coordinator, find, requireApproved, operational, requireTransaction, donationWindow, present, notify } = require('./access');
const { canAccept } = require('./volunteers');
const { consume, issue } = require('./proof');

const deliveryFields = '+pickup +dropoff +pickupProof +deliveryProof +consent +activeFor';
const donationFields = '+safetyHold +organization +delivery';
const beforePickup = ['available', 'assigned'];
const booking = { status: 'claimed', safetyHold: { $exists: false } };

function ready(now = new Date()) {
  return { ...booking, ...openWindow(now), $expr: openWindowExpression('$$NOW') };
}

async function handover(donation, recipient, session) {
  const receiver = await User.findOne(activeAccount({ _id: recipient, role: { $in: ['recipient', 'admin'] } }), null, { session }).select('_id');
  const donor = await User.exists(activeAccount({ _id: donation.donor })).session(session);
  if (!receiver || !donor) throw new HttpError(409, 'Both donation participants must have active accounts');
  await checkHandover(donation, receiver, session);
}

function notice(delivery, message, extra) {
  return { users: [delivery.donor, delivery.recipient, delivery.volunteer, extra],
    title: 'Delivery coordination update', message, deliveryId: delivery._id, donationId: delivery.donation };
}

async function recordEvent(delivery, action, actor, from, reason, session, previousVolunteer) {
  const [record] = await Event.create([{
    delivery: delivery._id, actor: actor?._id, volunteer: delivery.volunteer || previousVolunteer,
    action, thread: delivery.thread, from, to: delivery.status, reason, at: new Date()
  }], { session });
  if (['request', 'accept', 'cancel', 'reassign', 'pickup', 'transit', 'deliver', 'fail'].includes(action)) await require('../analytics/events').record(`delivery-${action}`, record._id, record.at, {}, session);
}

async function create(req, res) {
  const { donationId } = req.body;
  if (!validId(donationId)) throw new HttpError(400, 'Choose a claimed donation');
  await requireTransaction(Delivery.db);
  const dropoff = destination(req.body.destination);
  const initial = await Donation.exists({ _id: donationId, 'claimedBy.recipient': req.user._id, ...ready() });
  if (!initial) throw new HttpError(409, 'An eligible claim is required to request delivery');
  if (!dropoff.coordinates && process.env.GOOGLE_MAPS_API_KEY) {
    try {
      const { longitude, latitude } = await geocodeAddress([dropoff.street, dropoff.city, dropoff.state, dropoff.country, dropoff.zipCode].filter(Boolean).join(', '));
      if (validPoint([longitude, latitude])) dropoff.coordinates = [longitude, latitude];
    } catch { /* Addresses remain usable for handover when geocoding is unavailable. */ }
  }

  const io = req.app.get('io');
  try {
    const result = await mutateWithInbox(io, req.id, async session => {
      const donation = await Donation.findOne({ _id: donationId, 'claimedBy.recipient': req.user._id, ...ready() },
        null, { session }).select(donationFields);
      if (!donation || donation.delivery) throw new HttpError(409, 'This donation already has a delivery or is no longer eligible');
      await handover(donation, req.user._id, session);
      const existing = await Delivery.findOne({ donation: donationId }, null, { session }).select(deliveryFields);
      if (existing && existing.status !== 'cancelled') throw new HttpError(409, 'This donation already has a delivery');
      const current = existing || new Delivery({ donation: donation._id });
      const { location, pickupWindow, expiryDate } = donation;
      const address = location.address.toObject();
      const coordinates = location.coordinates?.coordinates;
      current.set({
        donor: donation.donor, recipient: req.user._id, volunteer: undefined, status: 'available',
        title: donation.title, quantity: donation.quantity, storage: donation.safety?.storage,
        pickup: { ...address, instructions: location.instructions, coordinates: validPoint(coordinates) && coordinates.some(Boolean) ? coordinates : undefined },
        dropoff, pickupCity: address.city, destinationCity: dropoff.city, areaKey: areaKey(address.city),
        origin: publicLocation(location).coordinates?.coordinates,
        pickupStart: pickupWindow.startTime, pickupEnd: pickupWindow.endTime, deadline: expiryDate
      });
      if (existing) current.thread += 1;
      const updated = await Donation.updateOne({
        _id: donation._id, delivery: { $exists: false }, 'claimedBy.recipient': req.user._id, ...ready()
      }, { $set: { delivery: current._id }, $inc: { __v: 1 } }, { session });
      if (!updated.matchedCount) throw new HttpError(409, 'This donation is no longer eligible for delivery');
      await current.save({ session });
      await recordEvent(current, 'request', req.user, existing ? 'cancelled' : undefined, undefined, session);
      return { result: current, notification: notice(current, 'The recipient requested volunteer delivery.') };
    });
    notify(io, result, 'delivery-changed');
    res.status(201).json({ delivery: present(result, req.user) });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'This donation already has a delivery');
    throw error;
  }
}

async function declineTask(req, res) {
  await requireTransaction(Delivery.db);
  const result = await atomicWhenSupported(Delivery.db, async session => {
    await requireApproved(req.user, session);
    const delivery = await Delivery.findOne({ _id: req.params.id, status: 'available' }, null, { session });
    if (!delivery || !await canAccept(delivery, req.user, session)) throw new HttpError(404, 'Matching delivery not found');
    await Decline.updateOne({ delivery: delivery._id, volunteer: req.user._id, thread: delivery.thread },
      { $setOnInsert: { delivery: delivery._id, volunteer: req.user._id, thread: delivery.thread } }, { upsert: true, session });
    return delivery;
  });
  res.json({ message: 'Task declined', deliveryId: result._id });
}

async function donationUpdate(delivery, action, session) {
  const scope = { _id: delivery.donation, delivery: delivery._id };
  const donation = await Donation.findById(delivery.donation, null, { session }).select(donationFields);
  if (!donation) throw new HttpError(409, 'The related donation is unavailable');

  let filter = scope;
  const update = { $inc: { __v: 1 } };
  if (['accept', 'pickup', 'transit', 'deliver'].includes(action)) {
    filter = donationWindow(delivery);
    await handover(donation, delivery.recipient, session);
  }
  if (action === 'pickup') {
    filter['pickupWindow.startTime'] = { $lte: new Date() };
    update.$set = { status: 'picked-up', 'claimedBy.pickupTime': new Date() };
  } else if (action === 'deliver') {
    update.$set = { status: 'completed', 'claimedBy.completedAt': new Date() };
  } else if (action === 'cancel') {
    if (delivery.pickedUpAt) throw new HttpError(409, 'A collected donation requires incident resolution');
    update.$unset = { delivery: '' };
  } else if (action === 'reassign') {
    if (delivery.pickedUpAt) throw new HttpError(409, 'A collected donation cannot be reassigned');
    filter = { _id: donation._id, ...ready(), delivery: delivery.status === 'cancelled' ? { $exists: false } : delivery._id };
    await handover(donation, delivery.recipient, session);
    update.$set = { delivery: delivery._id };
  }
  const result = await Donation.updateOne(filter, update, { session });
  if (result.matchedCount) await require('../analytics/events').donationFacts(await Donation.findById(delivery.donation, null, { session }).select('+matchRecommendation'), session);
  if (!result.matchedCount) throw new HttpError(409, 'The donation is unavailable or outside its permitted handover window');
  return update.$set?.status ? await Donation.findById(donation._id, null, { session }) : undefined;
}

async function findForAction(id, action, actor, session) {
  if (action === 'accept') {
    await requireApproved(actor, session);
    const record = await Delivery.findById(id, null, { session }).select(deliveryFields);
    if (!record || record.status !== 'available') throw new HttpError(409, 'Delivery task has already changed');
    if (!await canAccept(record, actor, session) ||
        await Decline.exists({ delivery: record._id, volunteer: actor._id, thread: record.thread }).session(session)) {
      throw new HttpError(409, 'This task is outside your availability or delivery capabilities');
    }
    return record;
  }

  const record = await find(id, actor, { session, fields: deliveryFields, admin: true });
  const assigned = owns(record.volunteer, actor);
  if (['cancel', 'reassign'].includes(action) && coordinator(record, actor)) return record;
  if (action === 'fail' && (coordinator(record, actor) || assigned)) return record;
  if (assigned && ['pickup', 'transit', 'deliver'].includes(action)) {
    await requireApproved(actor, session);
    return record;
  }
  throw new HttpError(403, 'You cannot make this delivery change');
}

function applyTransition(delivery, action, actor) {
  const rule = transitions[action];
  const from = delivery.status;
  if (!rule.from.includes(from)) throw new HttpError(409, 'Invalid delivery transition');
  const previousVolunteer = delivery.volunteer;
  delivery.status = rule.to;
  if (action === 'accept') {
    delivery.volunteer = actor._id;
    delivery.activeFor = actor._id;
  }
  if (action === 'pickup') delivery.pickedUpAt = new Date();
  if (action === 'deliver') delivery.deliveredAt = new Date();
  if (!active.includes(rule.to)) {
    delivery.activeFor = undefined;
    delivery.consent = undefined;
    delivery.pickupProof = undefined;
    delivery.deliveryProof = undefined;
  }
  if (action === 'reassign' || action === 'cancel') {
    delivery.volunteer = undefined;
    delivery.thread += 1;
  }
  return { from, previousVolunteer };
}

async function action(req, res) {
  const { id, action: change } = req.params;
  if (!Object.hasOwn(transitions, change)) throw new HttpError(400, 'Choose a known delivery action');
  await requireTransaction(Delivery.db);
  const reason = text(req.body.reason, 400, 'reason', ['fail', 'cancel', 'reassign'].includes(change));
  const io = req.app.get('io');
  let result;
  try {
    result = await mutateWithInbox(io, req.id, async session => {
      const delivery = await findForAction(id, change, req.user, session);
      if (!transitions[change].from.includes(delivery.status)) throw new HttpError(409, 'Invalid delivery transition');
      if (change === 'pickup' || change === 'deliver') {
        const valid = await consume(delivery, change, req.body.code, session);
        if (!valid) return { result: { invalidProof: true } };
      }
      const donation = await donationUpdate(delivery, change, session);
      const { from, previousVolunteer } = applyTransition(delivery, change, req.user);
      if (!active.includes(delivery.status)) await Location.deleteOne({ delivery: id }, { session });
      await delivery.save({ session });
      await recordEvent(delivery, change, req.user, from, reason, session, previousVolunteer);
      if (change === 'fail' && delivery.pickedUpAt) {
        await Incident.create([{
          reporter: req.user._id, donation: delivery.donation, type: 'food-safety',
          reportedDelivery: delivery._id, details: reason
        }], { session });
      }
      return { result: { delivery, donation, previousVolunteer },
        notification: notice(delivery, `Delivery status changed to ${delivery.status.replaceAll('-', ' ')}.`, previousVolunteer) };
    });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'You already have an active delivery assignment');
    throw error;
  }
  if (result.invalidProof) throw new HttpError(400, 'The confirmation code is invalid, expired or locked');
  const { delivery, donation, previousVolunteer } = result;
  notify(io, delivery, 'delivery-changed', [delivery.recipient, delivery.donor, delivery.volunteer, previousVolunteer]);
  if (donation) emitLifecycle(io, `donation-${donation.status}`, donation, req.id);
  const work = await operational(delivery);
  res.json({ delivery: present(delivery, req.user, work) });
}

async function expireUnavailable(io, now = new Date()) {
  if (!await supportsTransactions(Delivery.db.db)) return;
  // Clear capacity and tracking once the food or pickup deadline elapses.
  const due = await Delivery.find({
    $or: [
      { status: { $in: beforePickup }, $or: [{ pickupEnd: { $lte: now } }, { deadline: { $lte: now } }] },
      { status: { $in: ['picked-up', 'in-transit'] }, deadline: { $lte: now } }
    ]
  }).select('_id').limit(100).lean();
  for (const { _id } of due) {
    const result = await atomicWhenSupported(Delivery.db, async session => {
      const delivery = await Delivery.findById(_id, null, { session }).select(deliveryFields);
      if (!delivery || !['available', ...active].includes(delivery.status) ||
          (delivery.deadline > now && (!beforePickup.includes(delivery.status) || delivery.pickupEnd > now))) return null;
      const from = delivery.status;
      delivery.status = 'failed';
      delivery.activeFor = undefined;
      delivery.consent = undefined;
      delivery.pickupProof = undefined;
      delivery.deliveryProof = undefined;
      await delivery.save({ session });
      await Location.deleteOne({ delivery: _id }, { session });
      await recordEvent(delivery, 'expire', undefined, from, 'A pickup or consumption deadline elapsed', session);
      return delivery;
    });
    if (result) notify(io, result, 'delivery-changed');
  }
}

async function makeProof(req, res) {
  await requireTransaction(Delivery.db);
  const { id, kind } = req.params;
  const result = await atomicWhenSupported(Delivery.db, async session => {
    const delivery = await find(id, req.user, { session, fields: deliveryFields });
    return issue(delivery, kind, req.user, session);
  });
  res.status(201).json(result);
}

module.exports = { create, action, declineTask, makeProof, expireUnavailable };
