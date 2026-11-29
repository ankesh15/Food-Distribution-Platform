const { activeAccount } = require('../config/accountPolicy');
const Donation = require('../models/Donation');
const User = require('../models/User');
const { publicLocation } = require('../utils/locationPrivacy');
const { calculateDistance } = require('../utils/geocoder');
const { effectiveStatus } = require('../utils/donationStatus');
const { writeLog, errorName } = require('../utils/logger');
const { sendDonationNotification, sendClaimNotification, sendPickupReminder } = require('../services/emailService');
const { sendClaimNotificationSMS, sendPickupReminderSMS } = require('../services/smsService');
const { enqueue, ProviderUnavailable } = require('./queue');
const { inboxId, saveAndPush } = require('./inboxDelivery');

const hour = 60 * 60_000;
const point = coordinates => publicLocation({ coordinates: { coordinates } }).coordinates?.coordinates;
const deadlineOf = donation => new Date(Math.min(+donation.expiryDate, +donation.pickupWindow.endTime));
const keyFor = (kind, donation, user, milestone = '') => [kind, donation, user, milestone].filter(Boolean).join(':');

function claimJobs(donation) {
  return ['claim-email', 'claim-sms'].map(kind => ({
    key: keyFor(kind, donation._id), kind, donation: donation._id, user: donation.donor, deadline: deadlineOf(donation)
  }));
}

async function persistDonationDelivery(donation, event, session) {
  try {
    const jobs = event === 'claim' ? claimJobs(donation) : [{
      key: `listing:${donation._id}`, kind: 'listing-fanout', donation: donation._id, deadline: deadlineOf(donation)
    }];
    for (const job of jobs) await enqueue(job, session);
    await Donation.updateOne({ _id: donation._id }, { $unset: { [`pendingDelivery.${event}`]: 1 } },
      { session, timestamps: false });
  } catch (error) {
    if (session) throw error;
    // The intent was persisted with the donation. Reconciliation retries it on standalone MongoDB.
    writeLog('warn', 'donation_delivery_deferred', { eventType: event, error: errorName(error) });
  }
}

function pickupJobs(donation, includeInbox = true) {
  const user = donation.claimedBy?.recipient;
  if (!user) return [];
  const kinds = includeInbox ? ['inbox', 'pickup-email', 'pickup-sms'] : ['pickup-email', 'pickup-sms'];
  const milestone = +donation.pickupWindow.startTime;
  return kinds.map(kind => ({
    key: keyFor(kind === 'inbox' ? 'inbox-pickup' : kind, donation._id, user, milestone),
    kind, event: 'pickup', donation: donation._id, user, deadline: deadlineOf(donation)
  }));
}

function near(donation, recipient) {
  if (recipient.role !== 'recipient' || recipient.preferences?.nearbyDonationAlerts !== true) return false;
  const donationPoint = point(donation.location?.coordinates?.coordinates);
  const recipientPoint = point(recipient.profile?.location?.coordinates);
  if (!donationPoint || !recipientPoint) return false;
  const [fromLong, fromLat] = donationPoint;
  const [toLong, toLat] = recipientPoint;
  return calculateDistance(fromLat, fromLong, toLat, toLong) <= (recipient.preferences?.maxDistance || 50);
}

async function listingFanout(job, clock) {
  const donation = await Donation.findOne({ _id: job.donation, safetyHold: { $exists: false } });
  if (!donation || effectiveStatus(donation, clock()) !== 'available' || !point(donation.location?.coordinates?.coordinates)) return 'skipped';
  const recipients = User.find(activeAccount({ role: 'recipient', 'preferences.nearbyDonationAlerts': true }))
    .select('role email isVerified profile.location preferences').lean().cursor({ batchSize: 100 });
  for await (const recipient of recipients) {
    if (!near(donation, recipient)) continue;
    const options = { donation: donation._id, user: recipient._id, deadline: deadlineOf(donation), event: 'nearby' };
    await enqueue({ ...options, key: keyFor('inbox-nearby', donation._id, recipient._id), kind: 'inbox' });
    if (recipient.email && recipient.isVerified && recipient.preferences?.emailNotifications !== false) {
      await enqueue({ ...options, key: keyFor('nearby-email', donation._id, recipient._id), kind: 'nearby-email' });
    }
  }
}

const texts = {
  nearby: ['Food available nearby', 'A listing matches your saved area. Sign in to view the listing.'],
  expiry: ['Donation deadline approaching', 'Open FoodShare to check the listing deadline and collection details.'],
  pickup: ['Pickup reminder', 'A pickup is coming up. Open FoodShare to confirm the arrangements.'],
  overdue: ['Pickup window closed', 'This donation can no longer be collected. Open FoodShare to review the listing.']
};

function eligible(event, donation, user, now) {
  const state = effectiveStatus(donation, now);
  const same = other => other && String(user._id) === String(other);
  switch (event) {
    case 'nearby': return state === 'available' && near(donation, user);
    case 'expiry': return ['available', 'claimed'].includes(state) && deadlineOf(donation) - now <= 2 * hour && (same(donation.donor) || same(donation.claimedBy?.recipient));
    case 'pickup': return !donation.delivery && state === 'claimed' && same(donation.claimedBy?.recipient) && +donation.pickupWindow.startTime <= +now + 24 * hour;
    case 'overdue': return state === 'expired' && Boolean(donation.claimedBy?.recipient) && (same(donation.donor) || same(donation.claimedBy.recipient));
    case 'claim': return state === 'claimed' && same(donation.donor);
    default: return false;
  }
}

async function context(job, clock, event) {
  const [donation, user] = await Promise.all([
    Donation.findOne({ _id: job.donation, safetyHold: { $exists: false } }).select('+delivery'),
    User.findOne(activeAccount({ _id: job.user })).select('role email isVerified profile.location profile.phone preferences')
  ]);
  if (!donation || !user || !eligible(event, donation, user, clock())) return null;
  return { donation, user };
}

async function sendInbox(job, clock, io) {
  const target = await context(job, clock, job.event);
  if (!target) return 'skipped';
  const [title, message] = texts[job.event];
  return saveAndPush({
    _id: inboxId(job._id), title, message, donationId: job.donation,
    read: false, type: 'info', createdAt: clock()
  }, job.user, io);
}

const providers = {
  'nearby-email': ({ donation, user }, key) => sendDonationNotification([user], donation, key),
  'claim-email': ({ user }, key) => sendClaimNotification(user, key),
  'claim-sms': ({ user }) => sendClaimNotificationSMS(user),
  'pickup-email': ({ donation, user }, key) => sendPickupReminder(donation, user, key),
  'pickup-sms': ({ user }) => sendPickupReminderSMS(user)
};

async function sendProvider(job, clock) {
  const sms = job.kind.endsWith('-sms');
  const event = job.kind === 'nearby-email' ? 'nearby' : job.kind.split('-')[0];
  const target = await context(job, clock, event);
  if (!target) return 'skipped';
  const { user } = target;
  if (sms ? user.preferences?.smsNotifications !== true || !user.profile?.phone : !user.email || !user.isVerified || user.preferences?.emailNotifications === false) return 'skipped';
  if (!await providers[job.kind](target, job._id)) {
    // Optional, unconfigured channels do not produce a retry backlog.
    const configured = sms
      ? process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER
      : process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASS;
    if (!configured) return 'skipped';
    throw new ProviderUnavailable();
  }
}

module.exports = { persistDonationDelivery, pickupJobs, listingFanout, sendInbox, sendProvider, providers, keyFor, deadlineOf };
