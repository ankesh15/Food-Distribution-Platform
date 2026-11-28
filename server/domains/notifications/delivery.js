const { randomUUID } = require('node:crypto');
const Notification = require('../../models/Notification');
const { enqueue } = require('../../jobs/queue');
const { inboxId } = require('../../jobs/inboxDelivery');
const { errorName, writeLog } = require('../../utils/logger');

const { atomicWhenSupported } = require('../../utils/transaction');

function inboxRows({ users, title, message, donationId, requestId, deliveryId }, correlation = randomUUID()) {
  const ids = [...new Set(users.filter(Boolean).map(String))];
  return ids.map(user => ({
    _id: inboxId(`workflow:${correlation}:${deliveryId || donationId || requestId || ''}:${title}:${user}`),
    user, title, message, donationId, requestId, deliveryId
  }));
}

function publish(io, records, requestId) {
  try {
    for (const record of records) io?.to(`user-${record.user}`).emit('notification', record);
  } catch (error) {
    writeLog('error', 'notification_push_failed', { requestId, error: errorName(error) });
  }
}

async function deliver(io, notification, requestId) {
  const rows = inboxRows(notification, requestId);
  try {
    publish(io, await Notification.insertMany(rows), requestId);
  } catch (error) {
    writeLog('error', 'notification_failed', { requestId, error: errorName(error) });
    try {
      for (const row of rows) await enqueue({
        key: `workflow-inbox:${row._id}`, kind: 'workflow-inbox', noticeId: row._id, noticeTitle: row.title,
        user: row.user, donation: row.donationId, request: row.requestId, delivery: row.deliveryId
      });
    } catch (failure) {
      writeLog('error', 'notification_retry_enqueue_failed', { requestId, error: errorName(failure) });
    }
  }
}

// The mutation closure performs database work only. The driver can invoke it again on retry.
async function mutateWithInbox(io, requestId, mutate) {
  const { result, records, notification, alreadyPersisted } = await atomicWhenSupported(Notification.db, async session => {
    const { result, notification } = await mutate(session);
    const records = notification && session ? await Notification.insertMany(inboxRows(notification, requestId), { session }) : [];
    return { result, records, notification, alreadyPersisted: Boolean(session) };
  });
  result.$session?.(null);
  if (alreadyPersisted) publish(io, records, requestId);
  else if (notification) await deliver(io, notification, requestId);
  return result;
}

function emitLifecycle(io, event, donation, requestId) {
  if (!io) return;
  const rooms = [`user-${donation.donor?._id || donation.donor}`];
  if (donation.claimedBy?.recipient) rooms.push(`user-${donation.claimedBy.recipient._id || donation.claimedBy.recipient}`);
  try {
    io.to(rooms).emit(event, { donationId: donation._id });
  } catch (error) {
    writeLog('error', 'lifecycle_push_failed', { requestId, error: errorName(error) });
  }
}

module.exports = { mutateWithInbox, emitLifecycle };
