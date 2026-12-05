const { randomUUID, createHash } = require('node:crypto');
const BackgroundJob = require('../models/BackgroundJob');
const { writeLog, errorName } = require('../utils/logger');

const maxAttempts = 5;
const leaseMs = 90_000;
const retentionMs = 30 * 24 * 60 * 60_000;
const priority = { 'account-link': 20, 'donation-maintenance': 20, retention: 10, inbox: 5, 'workflow-inbox': 5 };
const retryDelay = attempt => 30_000 * 2 ** (attempt - 1);
const terminal = (state, now, failure) => ({
  state, finishedAt: now, expiresAt: new Date(+now + retentionMs), ...(failure && { failure })
});
const clearPrivateFields = { leaseToken: 1, sealedEmail: 1 };

async function enqueue({ key, at = new Date(), ...job }, session) {
  try {
    const result = await BackgroundJob.updateOne({ _id: key }, { $setOnInsert: { ...job, priority: priority[job.kind] ?? 0, availableAt: at } },
      { upsert: true, setDefaultsOnInsert: true, session, runValidators: true, timestamps: { updatedAt: false } });
    return Boolean(result.upsertedCount);
  } catch (error) {
    if (error.code !== 11000 || session) throw error;
    // Concurrent nontransactional producers may race an upsert of the same job.
    return false;
  }
}

async function claim(now, key) {
  const filter = { state: { $in: ['pending', 'running'] }, availableAt: { $lte: now } };
  if (key) filter._id = key;
  const exhausted = await BackgroundJob.updateMany({ ...filter, attempts: { $gte: maxAttempts } }, {
    $set: terminal('failed', now, 'lease_exhausted'), $unset: clearPrivateFields
  });
  if (exhausted.modifiedCount) writeLog('warn', 'background_leases_exhausted', { count: exhausted.modifiedCount });
  return BackgroundJob.findOneAndUpdate({ ...filter, attempts: { $lt: maxAttempts } }, {
    $set: { state: 'running', availableAt: new Date(+now + leaseMs), leaseToken: randomUUID() }, $inc: { attempts: 1 }
  }, { sort: { priority: -1, availableAt: 1, _id: 1 }, new: true })
    .select('+leaseToken +sealedEmail').lean().maxTimeMS(4000);
}

class ProviderUnavailable extends Error {}

async function processOne(handlers, { key, clock = () => new Date() } = {}) {
  const job = await claim(clock(), key);
  if (!job) return null;
  const ownership = { _id: job._id, state: 'running', leaseToken: job.leaseToken };
  let heartbeat;
  let renewing;
  const renew = () => {
    if (renewing) return;
    renewing = BackgroundJob.updateOne(ownership, { $set: { availableAt: new Date(+clock() + leaseMs) } })
      .catch(error => writeLog('error', 'background_heartbeat_failed', { kind: job.kind, error: errorName(error) }))
      .finally(() => { renewing = undefined; });
  };
  let outcome;
  let failure;
  try {
    heartbeat = setInterval(renew, leaseMs / 3);
    heartbeat.unref();
    outcome = job.deadline && job.deadline <= clock() ? 'skipped' : await handlers[job.kind](job, clock);
    if (outcome !== 'skipped') outcome = 'completed';
  } catch (error) {
    failure = error instanceof ProviderUnavailable ? 'provider_unavailable' : 'processing_failed';
    outcome = job.attempts >= maxAttempts ? 'failed' : 'pending';
  } finally {
    clearInterval(heartbeat);
    await renewing;
  }
  const now = clock();
  const nextAt = new Date(+now + retryDelay(job.attempts));
  if (outcome === 'pending' && job.deadline && nextAt >= job.deadline) outcome = 'failed';
  const update = outcome === 'pending' ? {
    $set: { state: outcome, availableAt: nextAt, failure }, $unset: { leaseToken: 1 }
  } : {
    $set: terminal(outcome, now, failure),
    $unset: { ...clearPrivateFields, ...(!failure && { failure: 1 }) }
  };
  const result = await BackgroundJob.updateOne(ownership, update);
  if (!result.modifiedCount) return { outcome: 'lease_lost' };
  if (failure) writeLog(outcome === 'failed' ? 'error' : 'warn', 'background_job_failed', {
    jobId: createHash('sha256').update(job._id).digest('hex').slice(0, 16), kind: job.kind, attempt: job.attempts, outcome, failure
  });
  return { outcome, kind: job.kind };
}

async function health(now = new Date()) {
  const [pending, running, failed, overdue, expiredLeases, oldest] = await Promise.all([
    BackgroundJob.countDocuments({ state: 'pending' }).maxTimeMS(3000),
    BackgroundJob.countDocuments({ state: 'running' }).maxTimeMS(3000),
    BackgroundJob.countDocuments({ state: 'failed' }).maxTimeMS(3000),
    BackgroundJob.countDocuments({ state: 'pending', availableAt: { $lt: new Date(+now - 120_000) } }).maxTimeMS(3000),
    BackgroundJob.countDocuments({ state: 'running', availableAt: { $lte: now } }).maxTimeMS(3000),
    BackgroundJob.findOne({ state: 'pending', availableAt: { $lte: now } }).sort({ availableAt: 1 })
      .select('availableAt -_id').lean().maxTimeMS(3000)
  ]);
  return { pending, running, failed, overdue, expiredLeases,
    oldestReadyAgeSeconds: oldest ? Math.floor((now - oldest.availableAt) / 1000) : null };
}

module.exports = { enqueue, processOne, health, ProviderUnavailable, maxAttempts, leaseMs };
