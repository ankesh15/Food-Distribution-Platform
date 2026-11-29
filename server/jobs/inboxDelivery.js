const { activeAccount } = require('../config/accountPolicy');
const { createHash } = require('node:crypto');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { errorName, writeLog } = require('../utils/logger');

function inboxId(key) {
  return createHash('sha256').update(key).digest('hex').slice(0, 24);
}

async function saveAndPush(item, user, io) {
  const written = await Notification.updateOne({ _id: item._id }, { $setOnInsert: { ...item, user } },
    { upsert: true, timestamps: { updatedAt: false }, setDefaultsOnInsert: true, runValidators: true });
  if (!written.upsertedCount) return;
  try { io?.to(`user-${user}`).emit('notification', item); }
  catch (error) { writeLog('error', 'notification_push_failed', { error: errorName(error) }); }
}

async function retryWorkflowInbox(job, clock, io) {
  if (!await User.exists(activeAccount({ _id: job.user }))) return 'skipped';
  await saveAndPush({
    _id: job.noticeId, title: job.noticeTitle,
    message: 'Sign in to FoodShare to review this update.',
    ...(job.delivery && { deliveryId: job.delivery }),
    ...(job.donation && { donationId: job.donation }),
    ...(job.request && { requestId: job.request }),
    read: false, type: 'info', createdAt: job.createdAt || clock()
  }, job.user, io);
}

module.exports = { inboxId, saveAndPush, retryWorkflowInbox };
