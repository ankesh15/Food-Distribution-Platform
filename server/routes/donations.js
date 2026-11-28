const express = require('express');
const Donation = require('../models/Donation');
const User = require('../models/User');
const { authenticateToken, optionalAuth, requireDonor, requireRecipient } = require('../middleware/auth');
const { listValidation, escapeRegex, validId, handleError, applyStatus } = require('../middleware/validation');
const { openWindow, effectiveStatus } = require('../utils/donationStatus');
const { emailConfigured, sendDonationNotification, sendClaimNotification } = require('../services/emailService');
const { sendClaimNotificationSMS } = require('../services/smsService');
const { notify, emitLifecycle } = require('../services/notificationService');
const { geocodeAddress, calculateDistance } = require('../utils/geocoder');
const upload = require('../middleware/upload');
const { schedule } = require('../services/backgroundJobs');
const { publicLocation, coarseRadius } = require('../utils/locationPrivacy');
const router = express.Router();
router.param('id', validId);
const fields = ['title', 'description', 'foodType', 'quantity', 'preparationDate', 'expiryDate', 'pickupWindow', 'location', 'allergens', 'specialInstructions', 'isUrgent', 'tags', 'images'];
const editable = body => Object.fromEntries(fields.filter(key => body[key] !== undefined).map(key => [key, body[key]]));
const owns = (a, b) => String(a?._id || a) === String(b?._id || b);
const donorFields = 'profile.firstName profile.lastName profile.organization';
const publishedImages = images => (images || []).filter(image => image?.url?.startsWith('/uploads/') && upload.filenamePattern.test(image.url.slice(9)));
function serializeDonation(donation, participant = false) {
  const result = donation.toJSON();
  result.images = publishedImages(result.images);
  if (participant) {
    delete result.notifications;
    return result;
  }
  const { _id, title, description, foodType, quantity, preparationDate, expiryDate, pickupWindow, allergens, isUrgent, tags, images, donor, status, createdAt, location } = result;
  return { _id, title, description, foodType, quantity, preparationDate, expiryDate, pickupWindow, allergens, isUrgent, tags, images, donor, status, createdAt, location: publicLocation(location) };
}
function validateCollections(body) {
  for (const field of ['images', 'tags', 'allergens']) {
    if (body[field] !== undefined && !Array.isArray(body[field])) {
      throw Object.assign(new Error(`${field} must be an array`), { status: 400 });
    }
  }
}
async function checkDatesAndValidate(donation) {
  await donation.validate();
  if (donation.expiryDate <= new Date() || donation.pickupWindow.endTime <= new Date()) {
    const error = new Error('Expiry and pickup end must be in the future'); error.status = 400; throw error;
  }
  const { tags = [], images = [] } = donation;
  if ((tags || []).length > 10 || (tags || []).some(tag => typeof tag !== 'string' || tag.length > 40) || (images || []).length > 5) {
    const error = new Error('Use at most 10 short tags and 5 images'); error.status = 400; throw error;
  }
}
async function resolveDonationPoint(donation) {
  const point = donation.location.coordinates.coordinates;
  if (point.some(value => value !== 0) || !process.env.GOOGLE_MAPS_API_KEY) return;
  try {
    const address = donation.location.address.toObject();
    const { longitude, latitude } = await geocodeAddress(Object.values(address).join(', '));
    if ([longitude, latitude].every(Number.isFinite) && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90) {
      donation.location.coordinates.coordinates = [longitude, latitude];
    }
  } catch (error) { console.warn('Address could not be geocoded; coordinates remain unknown'); }
}

async function sendListingEmails(donation) {
  if (!emailConfigured()) return;
  const [longitude, latitude] = donation.location.coordinates.coordinates || [];
  const recipients = User.find({ role: 'recipient', isActive: true, 'preferences.emailNotifications': true })
    .select('email profile.location preferences.maxDistance').lean().cursor({ batchSize: 100 });
  let batch = [];
  for await (const recipient of recipients) {
    const [lng, lat] = recipient.profile?.location?.coordinates || [];
    const distanceKnown = [longitude, latitude, lng, lat].every(Number.isFinite) && (longitude !== 0 || latitude !== 0) && (lng !== 0 || lat !== 0);
    if (distanceKnown && calculateDistance(latitude, longitude, lat, lng) > (recipient.preferences?.maxDistance || 50)) continue;
    batch.push(recipient);
    if (batch.length === 100) {
      await sendDonationNotification(batch, donation);
      batch = [];
    }
  }
  if (batch.length) await sendDonationNotification(batch, donation);
}
function fail(res, error, message) {
  if (error.status === 400) return res.status(400).json({ message: error.message });
  return handleError(res, error, message);
}
const uploadLimiter = require('express-rate-limit')({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { message: 'Upload limit reached. Try again later.' } });
router.post('/upload', authenticateToken, requireDonor, uploadLimiter, (req, res) => {
  upload.upload.single('image')(req, res, async err => {
    if (err) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ message: 'Invalid image upload' });
    if (!req.file) return res.status(400).json({ message: 'Choose a JPEG, PNG, WebP or GIF image' });
    try { res.json({ message: 'Image uploaded successfully', url: await upload.saveImage(req.file, req.user._id) }); }
    catch (error) { fail(res, error, 'Unable to store image'); }
  });
});
router.get('/', listValidation, async (req, res) => {
  try {
    const { page = 1, limit = 10, status, foodType, search, latitude, longitude, maxDistance = 50, isUrgent, sortBy = 'createdAt', sortOrder = 'desc' } = req.query;
    const query = {};
    applyStatus(query, status);
    if (foodType) query.foodType = foodType;
    if (isUrgent !== undefined) query.isUrgent = isUrgent === 'true';
    if (search?.trim()) {
      const regex = escapeRegex(search.trim());
      (query.$and ??= []).push({ $or: ['title', 'description', 'location.address.city'].map(key => ({ [key]: { $regex: regex, $options: 'i' } })) });
    }
    if (latitude !== undefined) {
      query.$expr = coarseRadius('location.coordinates.coordinates', Number(longitude), Number(latitude), Number(maxDistance));
    }
    const [donations, total] = await Promise.all([
      Donation.find(query).select('-claimedBy -notifications').sort({ [sortBy]: sortOrder === 'desc' ? -1 : 1, _id: -1 }).limit(Number(limit)).skip((Number(page) - 1) * Number(limit)).populate('donor', donorFields).maxTimeMS(3500),
      Donation.countDocuments(query).maxTimeMS(3500)
    ]);
    res.json({ donations: donations.map(donation => serializeDonation(donation)), totalPages: Math.ceil(total / limit), currentPage: Number(page), total });
  } catch (error) { fail(res, error, 'Failed to get donations'); }
});
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const donation = await Donation.findById(req.params.id);
    if (!donation) return res.status(404).json({ message: 'Donation not found' });
    const participant = req.user && (owns(donation.donor, req.user) || owns(donation.claimedBy?.recipient, req.user) || req.user.role === 'admin');
    await donation.populate('donor', `${donorFields}${participant ? ' profile.phone' : ''}`);
    if (participant) await donation.populate('claimedBy.recipient', `${donorFields} profile.phone`);
    res.json({ donation: serializeDonation(donation, participant) });
  } catch (error) { fail(res, error, 'Failed to get donation'); }
});
router.post('/', authenticateToken, requireDonor, async (req, res) => {
  try {
    validateCollections(req.body);
    const donation = new Donation({ ...editable(req.body), donor: req.user._id });
    await checkDatesAndValidate(donation);
    await upload.validateImages(donation.images, req.user._id);
    await resolveDonationPoint(donation);
    await donation.save();
    // Optional provider calls never hold the committed create response open.
    schedule(() => sendListingEmails(donation));
    req.app.get('io')?.to('role-recipient').emit('donation-created', { donationId: donation._id, title: donation.title });
    res.status(201).json({ message: 'Donation created successfully', donation: await donation.populate('donor', donorFields) });
  } catch (error) { fail(res, error, 'Failed to create donation'); }
});
router.put('/:id', authenticateToken, requireDonor, async (req, res) => {
  try {
    const donation = await Donation.findById(req.params.id);
    if (!donation) return res.status(404).json({ message: 'Donation not found' });
    if (!owns(donation.donor, req.user)) return res.status(403).json({ message: 'Not authorized to update this donation' });
    if (effectiveStatus(donation) !== 'available') return res.status(409).json({ message: 'Only available donations can be edited' });
    const version = donation.updatedAt;
    const revision = donation.__v;
    const previousAddress = JSON.stringify(donation.location.address.toObject());
    const previousCoordinates = JSON.stringify(donation.location.coordinates.coordinates);
    const previousImages = publishedImages(donation.images);
    validateCollections(req.body);
    Object.assign(donation, editable(req.body));
    if (req.body.images === undefined) donation.images = previousImages;
    await checkDatesAndValidate(donation);
    await upload.validateImages(donation.images, req.user._id, previousImages);
    if (previousAddress !== JSON.stringify(donation.location.address.toObject())) {
      if (previousCoordinates === JSON.stringify(donation.location.coordinates.coordinates)) donation.location.coordinates.coordinates = [0, 0];
      await resolveDonationPoint(donation);
    }
    const values = editable(donation.toObject());
    const updated = await Donation.findOneAndUpdate({ _id: donation._id, donor: req.user._id, status: 'available', updatedAt: version, __v: revision ?? { $exists: false }, ...openWindow(new Date()) }, { $set: values, $inc: { __v: 1 } }, { new: true, runValidators: true });
    if (!updated) return res.status(409).json({ message: 'Donation changed. Refresh before editing.' });
    res.json({ message: 'Donation updated successfully', donation: await updated.populate('donor', donorFields) });
  } catch (error) { fail(res, error, 'Failed to update donation'); }
});
router.post('/:id/claim', authenticateToken, requireRecipient, async (req, res) => {
  try {
    const existing = await Donation.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Donation not found' });
    if (owns(existing.donor, req.user)) return res.status(403).json({ message: 'You cannot claim your own donation' });
    const now = new Date();
    const donation = await Donation.findOneAndUpdate({ _id: req.params.id, status: 'available', donor: { $ne: req.user._id }, ...openWindow(now) },
      { $set: { status: 'claimed', claimedBy: { recipient: req.user._id, claimedAt: now } }, $inc: { __v: 1 } }, { new: true, runValidators: true });
    if (!donation) return res.status(409).json({ message: 'Donation is no longer available for claiming' });
    await notify(req, [donation.donor, req.user._id], 'Donation claimed', `Pickup reserved for “${donation.title}”. Check the pickup window and arrange collection.`, donation._id);
    schedule(async () => {
      const donor = await User.findById(donation.donor);
      if (!donor?.isActive) return;
      if (donor.preferences?.emailNotifications) await sendClaimNotification(donor, donation, req.user);
      if (donor.profile?.phone && donor.preferences?.smsNotifications) await sendClaimNotificationSMS(donor, donation, req.user);
    });
    emitLifecycle(req, 'donation-claimed', donation);
    res.json({ message: 'Donation claimed successfully', donation: await donation.populate('donor', donorFields) });
  } catch (error) { fail(res, error, 'Failed to claim donation'); }
});
// All terminal transitions compare the current state in the database, never a stale document.
for (const [action, from, to, timestamp] of [['pickup', 'claimed', 'picked-up', 'pickupTime'], ['complete', 'picked-up', 'completed', 'completedAt']]) {
  router.post(`/:id/${action}`, authenticateToken, requireRecipient, async (req, res) => {
    try {
      const existing = await Donation.findById(req.params.id);
      if (!existing) return res.status(404).json({ message: 'Donation not found' });
      if (!owns(existing.claimedBy?.recipient, req.user)) return res.status(403).json({ message: 'Only the claimant can update this pickup' });
      const now = new Date();
      const condition = { _id: existing._id, status: from, 'claimedBy.recipient': req.user._id };
      if (action === 'pickup') Object.assign(condition, { ...openWindow(now), 'pickupWindow.startTime': { $lte: now } });
      const donation = await Donation.findOneAndUpdate(condition, { $set: { status: to, [`claimedBy.${timestamp}`]: now }, $inc: { __v: 1 } }, { new: true });
      if (!donation) return res.status(409).json({ message: action === 'pickup' ? 'Pickup requires a claimed donation within its pickup window and before expiry' : 'Donation must be picked up before completion' });
      await notify(req, [donation.donor, req.user._id], action === 'pickup' ? 'Food picked up' : 'Donation completed', `“${donation.title}” is now ${to}.`, donation._id);
      emitLifecycle(req, `donation-${to}`, donation);
      res.json({ message: `Donation ${to} successfully`, donation: await donation.populate('donor', donorFields) });
    } catch (error) { fail(res, error, 'Failed to update pickup'); }
  });
}
router.post('/:id/cancel', authenticateToken, requireDonor, async (req, res) => {
  try {
    const existing = await Donation.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Donation not found' });
    if (!owns(existing.donor, req.user)) return res.status(403).json({ message: 'Not authorized to cancel this donation' });
    const donation = await Donation.findOneAndUpdate({ _id: existing._id, donor: req.user._id, status: { $in: ['available', 'claimed'] } }, { $set: { status: 'cancelled' }, $inc: { __v: 1 } }, { new: true });
    if (!donation) return res.status(409).json({ message: 'Only available or claimed donations can be cancelled' });
    await notify(req, [donation.donor, donation.claimedBy?.recipient], 'Donation cancelled', `“${donation.title}” was cancelled by its donor.`, donation._id);
    emitLifecycle(req, 'donation-cancelled', donation);
    res.json({ message: 'Donation cancelled successfully', donation });
  } catch (error) { fail(res, error, 'Failed to cancel donation'); }
});
router.delete('/:id', authenticateToken, requireDonor, async (req, res) => {
  try {
    const existing = await Donation.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Donation not found' });
    if (!owns(existing.donor, req.user)) return res.status(403).json({ message: 'Not authorized to delete this donation' });
    const deleted = await Donation.findOneAndDelete({ _id: existing._id, donor: req.user._id, status: { $in: ['available', 'expired', 'cancelled'] } });
    if (!deleted) return res.status(409).json({ message: 'Cannot delete a claimed, picked-up or completed donation' });
    res.json({ message: 'Donation deleted successfully' });
  } catch (error) { fail(res, error, 'Failed to delete donation'); }
});
module.exports = router;
