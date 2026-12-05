// @ts-check
/** @typedef {import('../../shared/contracts').DonationStatus} DonationStatus */
/** @typedef {import('../../shared/contracts').DonationWindow} DonationWindow */

const statusNames = require('../../shared/donation-statuses.json');
const statuses = Object.keys(statusNames);
const expirable = ['available', 'claimed'];
const deadlines = ['expiryDate', 'pickupWindow.endTime'];

/** @param {Date} now */
const openWindow = now => Object.fromEntries(deadlines.map(field => [field, { $gt: now }]));
/** @param {Date} now */
const closedWindow = now => deadlines.map(field => ({ [field]: { $lte: now } }));
// Aggregations compare BSON types directly, unlike the date filters used by find().
/** @param {Date | '$$NOW'} now */
const openWindowExpression = now => ({
  $and: deadlines.map(field => ({
    $and: [{ $eq: [{ $type: `$${field}` }, 'date'] }, { $gt: [`$${field}`, now] }]
  }))
});
/** @param {DonationWindow} donation */
const effectiveStatus = (donation, now = new Date()) => (
  expirable.includes(donation.status) && [donation.expiryDate, donation.pickupWindow?.endTime].some(date => date && date <= now)
    ? 'expired' : donation.status
);
/** @param {Date} now */
const statusExpression = now => ({ $cond: [
  { $and: [{ $in: ['$status', expirable] }, { $or: deadlines.map(field => ({ $and: [
    { $eq: [{ $type: `$${field}` }, 'date'] }, { $lte: [`$${field}`, now] }
  ] })) }] },
  'expired', '$status'
] });

/** @param {Record<string, unknown> & { $and?: Record<string, unknown>[] }} query
 * @param {DonationStatus | undefined} status
 */
function applyStatus(query, status, now = new Date()) {
  if (status && expirable.includes(status)) Object.assign(query, { status: { $eq: status }, ...openWindow(now) });
  else if (status === 'expired') {
    (query.$and ??= []).push({ $or: [{ status: 'expired' }, { status: { $in: expirable }, $or: closedWindow(now) }] });
  } else if (status) query.status = { $eq: status };
}

module.exports = { statuses, openWindow, closedWindow, openWindowExpression, effectiveStatus, statusExpression, applyStatus };
