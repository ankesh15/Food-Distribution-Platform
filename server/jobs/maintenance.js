const Donation = require('../models/Donation');
const { closedWindow, openWindow } = require('../utils/donationStatus');
const { enqueue } = require('./queue');
const { keyFor, deadlineOf, pickupJobs, persistDonationDelivery } = require('./donationDelivery');
const { purgeNotifications, cleanupAssets } = require('./retention');

const hour = 60 * 60_000;

async function inboxFor(donation, event, deadline, milestone) {
  const users = new Set([donation.donor, donation.claimedBy?.recipient].filter(Boolean).map(String));
  for (const user of users) {
    await enqueue({
      key: keyFor(`inbox-${event}`, donation._id, user, milestone),
      kind: 'inbox', event, donation: donation._id, user, deadline
    });
  }
}

async function maintainDonations(job, clock) {
  const now = clock();
  const expirable = { status: { $in: ['available', 'claimed'] }, $or: closedWindow(now) };
  // Process bounded writes and recheck the predicate so a concurrent pickup or edit wins correctly.
  const due = await Donation.find(expirable).limit(500).select('_id').lean();
  if (due.length) await Donation.updateMany({ ...expirable, _id: { $in: due.map(item => item._id) } },
    { $set: { status: 'expired', expiredAt: now }, $inc: { __v: 1 } });

  for (const event of ['listing', 'claim']) {
    const pending = Donation.find({ safetyHold: { $exists: false }, [`pendingDelivery.${event}`]: true })
      .select('donor expiryDate pickupWindow.endTime').lean().limit(500).cursor({ batchSize: 100 });
    for await (const donation of pending) await persistDonationDelivery(donation, event);
  }

  const horizon = new Date(+now + 2 * hour);
  const untilPickup = new Date(+now + 24 * hour);
  const recentlyClosed = new Date(+now - 7 * 24 * hour);
  const expiryReminders = Donation.find({
    safetyHold: { $exists: false },
    status: { $in: ['available', 'claimed'] }, ...openWindow(now), $or: closedWindow(horizon)
  }).select('donor claimedBy.recipient expiryDate pickupWindow.endTime').lean().cursor({ batchSize: 100 });
  for await (const donation of expiryReminders) {
    const deadline = deadlineOf(donation);
    await inboxFor(donation, 'expiry', deadline, +deadline);
  }
  const upcoming = Donation.find({
    safetyHold: { $exists: false },
    status: 'claimed', delivery: { $exists: false }, ...openWindow(now), 'pickupWindow.startTime': { $gte: now, $lte: untilPickup }
  }).select('claimedBy.recipient expiryDate pickupWindow').lean().cursor({ batchSize: 100 });
  for await (const donation of upcoming) {
    for (const reminder of pickupJobs(donation)) await enqueue(reminder);
  }
  const missed = Donation.find({
    safetyHold: { $exists: false },
    status: 'expired', expiredAt: { $gte: recentlyClosed }, 'claimedBy.recipient': { $ne: null },
    expiryDate: { $gte: recentlyClosed }, 'pickupWindow.endTime': { $gte: recentlyClosed }
  }).select('donor claimedBy.recipient').lean().cursor({ batchSize: 100 });
  for await (const donation of missed) await inboxFor(donation, 'overdue');
}

async function maintainRetention(job, clock) {
  const now = clock();
  await purgeNotifications(now);
  await cleanupAssets(now);
}

module.exports = { maintainDonations, maintainRetention };
