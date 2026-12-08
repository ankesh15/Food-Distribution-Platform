const actions = require('../../../shared/donation-actions.json');
const { effectiveStatus, openWindow, openWindowExpression } = require('../../utils/donationStatus');
const { HttpError } = require('../../utils/httpError');

const ownershipMessages = {
  edit: 'Not authorized to update this donation',
  claim: 'You cannot claim your own donation',
  pickup: 'Only the claimant can update this pickup',
  complete: 'Only the claimant can update this pickup',
  cancel: 'Not authorized to cancel this donation',
  delete: 'Not authorized to delete this donation'
};
const conflicts = {
  edit: 'Donation changed. Refresh before editing.',
  claim: 'Donation is no longer available for claiming',
  pickup: 'Pickup requires a claimed donation within its pickup window and before expiry',
  complete: 'Donation must be picked up before completion',
  cancel: 'Only available or claimed donations can be cancelled',
  delete: 'Cannot delete a claimed, picked-up or completed donation'
};

function owns(reference, actor) {
  return reference != null && String(reference._id || reference) === String(actor._id);
}

function authorize(action, donation, actor) {
  if (!donation) throw new HttpError(404, 'Donation not found');
  const owner = owns(donation.donor, actor);
  const actorAllowed = action === 'claim' ? !owner : action === 'pickup' || action === 'complete'
    ? owns(donation.claimedBy?.recipient, actor) : owner;
  if (!actorAllowed) throw new HttpError(403, ownershipMessages[action]);
  if (donation.delivery) throw new HttpError(409, 'Manage this donation from its delivery task');
  if (donation.safetyHold) throw new HttpError(409, 'Donation is restricted by a safety incident');
  if (action === 'edit' && effectiveStatus(donation) !== actions.edit.from[0]) {
    throw new HttpError(409, 'Only available donations can be edited');
  }
}

function statusPredicate(action) {
  const { from, claimedFrom, unclaimedFrom } = actions[action];
  const states = { status: from.length === 1 ? from[0] : { $in: from } };
  if (claimedFrom) return { $or: [states, { status: { $in: claimedFrom }, 'claimedBy.recipient': { $ne: null } }] };
  if (unclaimedFrom) return { $or: [states, { status: { $in: unclaimedFrom }, 'claimedBy.recipient': null }] };
  return states;
}

function condition(action, donation, actor, now) {
  const scope = { _id: donation._id, safetyHold: { $exists: false }, delivery: { $exists: false }, ...statusPredicate(action) };
  const version = { __v: donation.__v ?? { $exists: false } };
  const handoverWindow = { ...openWindow(now), $expr: openWindowExpression('$$NOW') };
  switch (action) {
    case 'edit':
      return { ...scope, donor: actor._id, updatedAt: donation.updatedAt, ...version, ...openWindow(now) };
    case 'claim':
      return { ...scope, ...version, donor: { $ne: actor._id }, 'claimedBy.recipient': null, ...handoverWindow };
    case 'pickup':
      return { ...scope, ...version, 'claimedBy.recipient': actor._id, ...handoverWindow, 'pickupWindow.startTime': { $lte: now } };
    case 'complete':
      return { ...scope, 'claimedBy.recipient': actor._id };
    default:
      return { ...scope, donor: actor._id };
  }
}

function transition(action, actor, now) {
  const changes = { status: actions[action].to };
  if (action === 'claim') {
    changes.claimedBy = { recipient: actor._id, claimedAt: now };
    changes['pendingDelivery.claim'] = true;
  }
  if (action === 'cancel') changes.cancelledAt = now;
  if (action === 'pickup') changes['claimedBy.pickupTime'] = now;
  if (action === 'complete') changes['claimedBy.completedAt'] = now;
  return changes;
}

function requireChange(action, result) {
  if (!result) throw new HttpError(409, conflicts[action]);
  return result;
}

module.exports = { owns, authorize, condition, transition, requireChange };
