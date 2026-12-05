const Event = require('../../models/DomainEvent');
const Cursor = require('../../models/AnalyticsCursor');
const { day } = require('./input');
// Deterministic source keys survive retries. Events contain no address, contact, message or credential.
async function record(kind, source, at, values = {}, session, generation = '') {
  if (!at || !Number.isFinite(+new Date(at)) || +new Date(at) < Date.now() - 400 * day) return false;
  const payload = { kind, source, at: new Date(at), expiresAt: new Date(+new Date(at) + 400 * day) };
  for (const key of ['category', 'unit', 'amount']) if (values[key] !== undefined) payload[key] = values[key];
  try {
    return await Event.updateOne({ _id: `${kind}:${source}:${generation}` }, { $setOnInsert: payload }, { upsert: true, session, runValidators: true });
  } catch (error) { if (error.code !== 11000 || session) throw error; return false; }
}
async function donationFacts(item, session) {
  const values = { category: item.foodType, unit: item.quantity?.unit, amount: item.quantity?.amount };
  await record('donation-created', item._id, item.createdAt, values, session);
  await record('donation-claimed', item._id, item.claimedBy?.claimedAt, values, session);
  await record('food-picked-up', item._id, item.claimedBy?.pickupTime, values, session);
  await record('donation-completed', item._id, item.claimedBy?.completedAt, values, session);
  await record('donation-cancelled', item._id, item.cancelledAt, values, session);
  await record('donation-expired', item._id, item.expiredAt, values, session);
  if (item.matchRecommendation) await record('recommendation-accepted', item._id, item.claimedBy?.claimedAt, values, session, item.matchRecommendation);
}
async function scan(name, Model, select, consume) {
  const cursor = await Cursor.findById(name).lean();
  const rows = await Model.find(cursor?.after ? { _id: { $gt: cursor.after } } : {}).select(select).sort({ _id: 1 }).limit(500).lean().maxTimeMS(5000);
  for (const row of rows) await consume(row);
  // Advance only after a complete batch. A failure leaves the cursor for safe replay.
  await Cursor.updateOne({ _id: name }, { $set: { after: rows.length === 500 ? rows.at(-1)._id : null, updatedAt: new Date() } }, { upsert: true });
  return rows.length;
}
async function reconcile() {
  await scan('donations', require('../../models/Donation'), 'createdAt foodType quantity claimedBy expiredAt cancelledAt +matchRecommendation', item => donationFacts(item));
  await scan('requests', require('../../models/FoodRequest'), 'createdAt fulfilledAt foodType structuredQuantity', async item => {
    const values = { category: item.foodType, unit: item.structuredQuantity?.unit, amount: item.structuredQuantity?.amount };
    await record('request-created', item._id, item.createdAt, values);
    await record('request-filled', item._id, item.fulfilledAt, values);
  });
  await scan('delivery-events', require('../../models/DeliveryEvent'), 'action at', async item => {
    if (['request', 'accept', 'cancel', 'reassign', 'pickup', 'transit', 'deliver', 'fail'].includes(item.action)) await record(`delivery-${item.action}`, item._id, item.at);
  });
  await scan('recommendations', require('../../models/Recommendation'), 'generatedAt category', item => record('match-recommended', item._id, item.generatedAt, { category: item.category }));
  await scan('organizations', require('../../models/Organization'), '+history', async item => {
    for (const entry of item.history || []) if (entry.status === 'verified') await record('organization-verified', item._id, entry.at, {}, undefined, entry._id);
  });
  await scan('notifications', require('../../models/Notification'), 'createdAt', item => record('notification-persisted', item._id, item.createdAt));
  // Job keys are strings, not ObjectIds, and jobs already have 30-day retention. Do not scan account-link payloads.
  const jobs = await require('../../models/BackgroundJob').find({ kind: { $in: ['nearby-email', 'claim-email', 'claim-sms', 'pickup-email', 'pickup-sms'] }, state: { $in: ['failed', 'completed'] } }).sort({ finishedAt: -1 }).limit(500).select('_id state donation finishedAt').lean().maxTimeMS(5000);
  for (const item of jobs) if (item.donation) await record(item.state === 'completed' ? 'provider-accepted' : 'provider-failed', item.donation, item.finishedAt, {}, undefined, require('node:crypto').createHash('sha256').update(item._id).digest('hex').slice(0, 32));
}
module.exports = { record, donationFacts, reconcile, scan };
