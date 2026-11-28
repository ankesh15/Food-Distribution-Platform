const Notification = require('../../models/Notification');
const { errorName, writeLog } = require('../../utils/logger');

const transactionSupport = new WeakMap();

function supportsTransactions(db) {
  if (!transactionSupport.has(db)) {
    transactionSupport.set(db, db.admin().command({ hello: 1 })
      .then(result => Boolean(result.setName || result.msg === 'isdbgrid'))
      .catch(error => {
        transactionSupport.delete(db);
        throw error;
      }));
  }
  return transactionSupport.get(db);
}

function recordInbox({ users, title, message, donationId, requestId }, session) {
  const ids = [...new Set(users.filter(Boolean).map(String))];
  return Notification.insertMany(ids.map(user => ({ user, title, message, donationId, requestId })), { session });
}

function publish(io, records, requestId) {
  try {
    for (const record of records) io?.to(`user-${record.user}`).emit('notification', record);
  } catch (error) {
    writeLog('error', 'notification_push_failed', { requestId, error: errorName(error) });
  }
}

async function deliver(io, notification, requestId) {
  try {
    publish(io, await recordInbox(notification), requestId);
  } catch (error) {
    writeLog('error', 'notification_failed', { requestId, error: errorName(error) });
  }
}

// The mutation closure performs database work only. The driver can invoke it again on retry.
async function mutateWithInbox(io, requestId, mutate) {
  const connection = Notification.db;
  if (await supportsTransactions(connection.db)) {
    let committed;
    await connection.transaction(async session => {
      const { result, notification } = await mutate(session);
      const records = await recordInbox(notification, session);
      committed = { result, records };
    });
    // Mongoose 7 uses a driver that does not return the callback result.
    committed.result.$session?.(null);
    publish(io, committed.records, requestId);
    return committed.result;
  }
  const { result, notification } = await mutate();
  await deliver(io, notification, requestId);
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
