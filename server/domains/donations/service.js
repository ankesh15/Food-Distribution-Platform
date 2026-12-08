const Organization = require('../../models/Organization');
const { donorEligibility, checkHandover } = require('./safety');
const Donation = require('../../models/Donation');
const { HttpError } = require('../../utils/httpError');
const { publicLocation } = require('../../utils/locationPrivacy');
const { atomicWhenSupported } = require('../../utils/transaction');
const { persistDonationDelivery } = require('../../jobs/donationDelivery');
const { mutateWithInbox, emitLifecycle } = require('../notifications/delivery');
const repo = require('./repository');
const { owns, authorize, transition, requireChange } = require('./lifecycle');
const { editable, publishedImages, validateCollections, validateInput, resolvePoint } = require('./input');

function serialize(donation, participant = false) {
  const result = donation.toJSON();
  result.images = publishedImages(result.images);
  if (participant) {
    delete result.notifications;
    return result;
  }
  const { _id, title, description, foodType, quantity, preparationDate, expiryDate, pickupWindow,
    allergens, safety, isUrgent, tags, images, donor, status, createdAt, location } = result;
  return { _id, title, description, foodType, quantity, preparationDate, expiryDate, pickupWindow,
    allergens, safety, isUrgent, tags, images, donor, status, createdAt, location: publicLocation(location) };
}

async function list(options) {
  const result = await repo.list(options);
  return { ...result, donations: result.donations.map(donation => serialize(donation)) };
}

async function get(id, actor) {
  const donation = await repo.find(id);
  if (!donation) throw new HttpError(404, 'Donation not found');
  const participant = actor && (owns(donation.donor, actor) || owns(donation.claimedBy?.recipient, actor) || actor.role === 'admin');
  if (donation.safetyHold && !participant) throw new HttpError(404, 'Donation not found');
  const verified = donation.organization && await Organization.findOne({
    _id: donation.organization, owner: donation.donor, status: 'verified'
  }).select('name type -_id');
  await donation.populate('donor', `${repo.donorFields}${participant ? ' profile.phone' : ''}`);
  if (participant) await donation.populate('claimedBy.recipient', `${repo.donorFields} profile.phone`);
  const result = serialize(donation, participant);
  if (participant && donation.delivery) result.deliveryId = donation.delivery;
  if (verified) result.verifiedDonor = verified.type === 'individual-donor'
    ? { type: verified.type } : { name: verified.name, type: verified.type };
  return result;
}

async function create(body, actor) {
  validateCollections(body);
  const donation = new Donation({ ...editable(body), donor: actor._id, pendingDelivery: { listing: true } });
  await validateInput(donation);
  await resolvePoint(donation);
  await atomicWhenSupported(Donation.db, async session => {
    await donorEligibility(donation, session, true);
    await donation.save({ session });
    await require('../analytics/events').donationFacts(donation, session);
    await persistDonationDelivery(donation, 'listing', session);
  });
  donation.$session(null);
  return donation.populate('donor', repo.donorFields);
}

async function edit(id, body, actor) {
  const donation = await repo.find(id);
  authorize('edit', donation, actor);
  const address = JSON.stringify(donation.location.address.toObject());
  const coordinates = JSON.stringify(donation.location.coordinates.coordinates);
  const previousImages = publishedImages(donation.images);
  validateCollections(body);
  Object.assign(donation, editable(body));
  if (body.images === undefined) donation.images = previousImages;
  await validateInput(donation, previousImages);
  if (address !== JSON.stringify(donation.location.address.toObject())) {
    if (coordinates === JSON.stringify(donation.location.coordinates.coordinates)) donation.location.coordinates.coordinates = [0, 0];
    await resolvePoint(donation);
  }
  const updated = await atomicWhenSupported(Donation.db, async session => {
    await donorEligibility(donation, session, true);
    const values = editable(donation.toObject());
    if (donation.organization) values.organization = donation.organization;
    return requireChange('edit', await repo.modify('edit', donation, actor, new Date(), values, session));
  });
  updated.$session(null);
  return updated.populate('donor', repo.donorFields);
}

async function remove(id, actor) {
  const donation = await repo.find(id);
  authorize('delete', donation, actor);
  await atomicWhenSupported(Donation.db, async session => {
    await require('../analytics/events').donationFacts(donation, session);
    await require('../analytics/events').record('donation-deleted', donation._id, new Date(), {}, session);
    requireChange('delete', await repo.modify('delete', donation, actor, new Date(), undefined, session));
  });
}

const actionTitles = { claim: 'Donation claimed', pickup: 'Food picked up', complete: 'Donation completed', cancel: 'Donation cancelled' };
function notice(action, donation) {
  const message = action === 'claim' ? `Pickup reserved for “${donation.title}”. Check the pickup window and arrange collection.`
    : action === 'cancel' ? `“${donation.title}” was cancelled by its donor.` : `“${donation.title}” is now ${donation.status}.`;
  return { users: [donation.donor, donation.claimedBy?.recipient], title: actionTitles[action], message, donationId: donation._id };
}

async function change(action, id, actor, io, requestId, eligibility) {
  const donation = await mutateWithInbox(io, requestId, async session => {
    async function attempt() {
      const existing = await repo.find(id, session);
      authorize(action, existing, actor);
      const matchMetadata = eligibility ? await eligibility(existing, session) : {};
      if (['claim', 'pickup'].includes(action) && existing.status === (action === 'claim' ? 'available' : 'claimed')) {
        await checkHandover(existing, actor, session);
      }
      const now = new Date();
      return repo.modify(action, existing, actor, now, { ...transition(action, actor, now), ...matchMetadata }, session);
    }
    let updated = await attempt();
    if (!updated && action === 'claim' && !session) updated = await attempt();
    requireChange(action, updated);
    await require('../analytics/events').donationFacts(updated, session);
    if (action === 'claim') await persistDonationDelivery(updated, 'claim', session);
    return { result: updated, notification: notice(action, updated) };
  });
  emitLifecycle(io, `donation-${donation.status}`, donation, requestId);
  return action === 'cancel' ? donation : donation.populate('donor', repo.donorFields);
}

module.exports = { list, get, create, edit, remove, change };
