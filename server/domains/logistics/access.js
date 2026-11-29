const { activeAccount } = require('../../config/accountPolicy');
const Delivery = require('../../models/Delivery');
const Donation = require('../../models/Donation');
const Organization = require('../../models/Organization');
const User = require('../../models/User');
const { owns } = require('../donations/lifecycle');
const { openWindow, openWindowExpression } = require('../../utils/donationStatus');
const { errorName, writeLog } = require('../../utils/logger');
const { HttpError } = require('../../utils/httpError');
const { supportsTransactions } = require('../../utils/transaction');
const { active } = require('../../../shared/logistics.json');

function participant(delivery, actor) {
  return ['donor', 'recipient', 'volunteer'].some(field => owns(delivery[field], actor));
}
const coordinator = (delivery, actor) => actor.role === 'admin' || owns(delivery.donor, actor) || owns(delivery.recipient, actor);

async function find(id, actor, { session, fields = '', admin = false } = {}) {
  const delivery = await Delivery.findById(id, null, { session }).select(fields);
  if (!delivery || (!participant(delivery, actor) && !(admin && actor.role === 'admin'))) throw new HttpError(404, 'Delivery not found');
  return delivery;
}

async function approvedVolunteer(id, session, guard = false) {
  const [profile, owner] = await (session ? (async () => {
    // MongoDB sessions execute their operations sequentially.
    const profile = await Organization.findOne({ owner: id, type: 'individual-volunteer', status: 'verified' }, null, { session }).select('__v');
    const owner = await User.findOne(activeAccount({ _id: id, role: 'volunteer' }), null, { session }).select('__v');
    return [profile, owner];
  })() : Promise.all([
    Organization.exists({ owner: id, type: 'individual-volunteer', status: 'verified' }),
    User.exists(activeAccount({ _id: id, role: 'volunteer' }))
  ]));
  if (!profile || !owner) return false;
  if (guard && session) {
    const reviews = await Organization.updateOne({ _id: profile._id, __v: profile.__v, status: 'verified' },
      { $inc: { __v: 1 } }, { session, timestamps: false });
    const account = await User.updateOne(activeAccount({ _id: id, __v: owner.__v, role: 'volunteer' }),
      { $inc: { __v: 1 } }, { session, timestamps: false });
    return reviews.matchedCount === 1 && account.matchedCount === 1;
  }
  return true;
}

async function requireApproved(actor, session) {
  if (actor.role !== 'volunteer' || !await approvedVolunteer(actor._id, session, true)) {
    throw new HttpError(403, 'A verified and approved volunteer account is required');
  }
}

function requireTransaction(connection) {
  return supportsTransactions(connection.db).then(supported => {
    if (!supported) throw new HttpError(503, 'Delivery coordination requires transaction-capable MongoDB');
  });
}

function donationWindow(delivery, now = new Date()) {
  const pickup = ['available', 'assigned'].includes(delivery.status);
  return { _id: delivery.donation, delivery: delivery._id, safetyHold: { $exists: false },
    ...(pickup ? { status: 'claimed', ...openWindow(now), $expr: openWindowExpression('$$NOW') } :
      { status: 'picked-up', expiryDate: { $gt: now }, $expr: { $gt: ['$expiryDate', '$$NOW'] } }) };
}

async function operational(delivery, session, guard = false) {
  if (!active.includes(delivery.status)) return false;
  const donation = await Donation.exists(donationWindow(delivery)).session(session || null);
  return Boolean(donation) && approvedVolunteer(delivery.volunteer, session, guard);
}

function present(delivery, actor, work = false) {
  const { _id, donation, donor, recipient, volunteer, status, title, quantity, storage, pickupCity, destinationCity,
    pickupStart, pickupEnd, deadline, pickedUpAt, deliveredAt, updatedAt, thread } = delivery;
  const member = participant(delivery, actor);
  return { _id, donation, status, title, quantity, storage, pickupCity, destinationCity, pickupStart, pickupEnd, deadline,
    pickedUpAt, deliveredAt, updatedAt, thread, volunteer, donor, recipient,
    canTrack: member && work, sharing: member && work && Boolean(delivery.consent),
    ...(work && member ? { pickup: delivery.pickup, dropoff: delivery.dropoff } : {}) };
}

function notify(io, delivery, event, participants = [delivery.donor, delivery.recipient, delivery.volunteer]) {
  const rooms = [...new Set(participants.filter(Boolean).map(id => `user-${id}`))];
  if (!rooms.length || !io) return;
  try { io.to(rooms).emit(event, { deliveryId: delivery._id }); }
  catch (error) { writeLog('warn', 'delivery_push_failed', { error: errorName(error) }); }
}

module.exports = { participant, coordinator, find, approvedVolunteer, requireApproved, requireTransaction, donationWindow, operational, present, notify };
