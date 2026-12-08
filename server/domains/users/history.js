const Donation = require('../../models/Donation');
const { applyStatus, openWindow, statusExpression } = require('../../utils/donationStatus');
const { pagination, pageInfo } = require('../../utils/query');
const { donorFields } = require('../donations/repository');

async function page(query, sort, populate, options, defaultLimit) {
  const { page, limit, skip } = pagination(options, defaultLimit);
  const [donations, total] = await Promise.all([
    Donation.find(query).select('+safetyHold').sort(sort).limit(limit).skip(skip).populate(populate, donorFields).maxTimeMS(3500),
    Donation.countDocuments(query).maxTimeMS(3500)
  ]);
  return { donations, ...pageInfo(total, page, limit) };
}

function owned(actor, options) {
  const query = { donor: actor._id };
  applyStatus(query, options.status);
  return page(query, { createdAt: -1, _id: -1 }, 'claimedBy.recipient', options, 10);
}

function claimed(actor, options) {
  const query = { 'claimedBy.recipient': actor._id };
  applyStatus(query, options.status);
  return page(query, { 'claimedBy.claimedAt': -1, _id: -1 }, 'donor', options, 10);
}

function pickups(actor, options) {
  const scope = actor.role === 'admin' ? {} : { $or: [{ donor: actor._id }, { 'claimedBy.recipient': actor._id }] };
  const query = { ...scope, delivery: { $exists: false }, safetyHold: { $exists: false }, $and: [{ $or: [{ status: 'picked-up' }, { status: 'claimed', ...openWindow(new Date()) }] }] };
  return page(query, { 'pickupWindow.startTime': 1, _id: 1 }, 'donor claimedBy.recipient', options, 20);
}

async function summary(actor) {
  const match = actor.role === 'recipient' ? { 'claimedBy.recipient': actor._id } : actor.role === 'admin' ? {} : { donor: actor._id };
  const now = new Date();
  const sixMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const [result] = await Donation.aggregate([{ $match: match }, { $facet: {
    states: [{ $group: { _id: statusExpression(now), count: { $sum: 1 } } }],
    monthly: [
      { $match: { createdAt: { $gte: sixMonthsAgo } } },
      { $group: {
        _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
        count: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }
      } },
      { $sort: { _id: 1 } }
    ],
    quantities: [{ $match: { status: 'completed' } }, { $group: { _id: '$quantity.unit', amount: { $sum: '$quantity.amount' } } }]
  } }]).option({ maxTimeMS: 3500 });
  const { states, monthly, quantities } = result;
  return { states: Object.fromEntries(states.map(row => [row._id, row.count])), monthly, quantities,
    scope: actor.role === 'admin' ? 'platform' : 'your account' };
}

module.exports = { owned, claimed, pickups, summary };
