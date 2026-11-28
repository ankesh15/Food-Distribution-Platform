const Donation = require('../../models/Donation');
const User = require('../../models/User');
const { HttpError } = require('../../utils/httpError');
const { calculateDistance } = require('../../utils/geocoder');
const { publicLocation } = require('../../utils/locationPrivacy');
const { emailConfigured, sendDonationNotification, sendClaimNotification } = require('../../services/emailService');
const { sendClaimNotificationSMS } = require('../../services/smsService');
const { schedule } = require('../../services/backgroundJobs');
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
    allergens, isUrgent, tags, images, donor, status, createdAt, location } = result;
  return { _id, title, description, foodType, quantity, preparationDate, expiryDate, pickupWindow,
    allergens, isUrgent, tags, images, donor, status, createdAt, location: publicLocation(location) };
}

async function list(options) {
  const result = await repo.list(options);
  return { ...result, donations: result.donations.map(donation => serialize(donation)) };
}

async function get(id, actor) {
  const donation = await repo.find(id);
  if (!donation) throw new HttpError(404, 'Donation not found');
  const participant = actor && (owns(donation.donor, actor) || owns(donation.claimedBy?.recipient, actor) || actor.role === 'admin');
  await donation.populate('donor', `${repo.donorFields}${participant ? ' profile.phone' : ''}`);
  if (participant) await donation.populate('claimedBy.recipient', `${repo.donorFields} profile.phone`);
  return serialize(donation, participant);
}

async function sendListingEmails(donation) {
  if (!emailConfigured()) return;
  const [longitude, latitude] = donation.location.coordinates.coordinates || [];
  const recipients = User.find({ role: 'recipient', isActive: true, 'preferences.emailNotifications': true })
    .select('email profile.location preferences.maxDistance').lean().cursor({ batchSize: 100 });
  let batch = [];
  for await (const recipient of recipients) {
    const [lng, lat] = recipient.profile?.location?.coordinates || [];
    const distanceKnown = [longitude, latitude, lng, lat].every(Number.isFinite) &&
      (longitude !== 0 || latitude !== 0) && (lng !== 0 || lat !== 0);
    if (distanceKnown && calculateDistance(latitude, longitude, lat, lng) > (recipient.preferences?.maxDistance || 50)) continue;
    batch.push(recipient);
    if (batch.length === 100) {
      await sendDonationNotification(batch, donation);
      batch = [];
    }
  }
  if (batch.length) await sendDonationNotification(batch, donation);
}

async function create(body, actor, io) {
  validateCollections(body);
  const donation = new Donation({ ...editable(body), donor: actor._id });
  await validateInput(donation);
  await resolvePoint(donation);
  await donation.save();
  schedule(() => sendListingEmails(donation));
  io?.to('role-recipient').emit('donation-created', { donationId: donation._id, title: donation.title });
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
  const updated = requireChange('edit', await repo.modify('edit', donation, actor, new Date(), editable(donation.toObject())));
  return updated.populate('donor', repo.donorFields);
}

async function remove(id, actor) {
  const donation = await repo.find(id);
  authorize('delete', donation, actor);
  requireChange('delete', await repo.modify('delete', donation, actor, new Date()));
}

const actionTitles = { claim: 'Donation claimed', pickup: 'Food picked up', complete: 'Donation completed', cancel: 'Donation cancelled' };
function notice(action, donation) {
  const message = action === 'claim' ? `Pickup reserved for “${donation.title}”. Check the pickup window and arrange collection.`
    : action === 'cancel' ? `“${donation.title}” was cancelled by its donor.` : `“${donation.title}” is now ${donation.status}.`;
  return { users: [donation.donor, donation.claimedBy?.recipient], title: actionTitles[action], message, donationId: donation._id };
}

async function change(action, id, actor, io, requestId) {
  const donation = await mutateWithInbox(io, requestId, async session => {
    const existing = await repo.find(id, session);
    authorize(action, existing, actor);
    const now = new Date();
    const updated = requireChange(action, await repo.modify(action, existing, actor, now, transition(action, actor, now), session));
    return { result: updated, notification: notice(action, updated) };
  });
  if (action === 'claim') {
    schedule(async () => {
      const donor = await User.findById(donation.donor);
      if (!donor?.isActive) return;
      if (donor.preferences?.emailNotifications) await sendClaimNotification(donor, donation, actor);
      if (donor.profile?.phone && donor.preferences?.smsNotifications) await sendClaimNotificationSMS(donor, donation, actor);
    });
  }
  emitLifecycle(io, `donation-${donation.status}`, donation, requestId);
  return action === 'cancel' ? donation : donation.populate('donor', repo.donorFields);
}

module.exports = { list, get, create, edit, remove, change };
