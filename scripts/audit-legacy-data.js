const { MongoClient } = require('mongoose').mongo;
const statuses = Object.keys(require('../shared/donation-statuses.json'));

async function countOrphans(db, collection, field, target) {
  const [result] = await db.collection(collection).aggregate([
    { $match: { [field]: { $type: 'objectId' } } },
    { $lookup: { from: target, localField: field, foreignField: '_id', as: 'matched' } },
    { $match: { 'matched.0': { $exists: false } } },
    { $count: 'total' }
  ], { maxTimeMS: 15000 }).toArray();
  return result?.total ?? 0;
}

async function inspectLegacy(db) {
  const counts = {};
  const rules = [
    ['unknownDonationStatuses', 'donations', { status: { $nin: statuses } }],
    ['legacyExpiredClaims', 'donations', { status: 'expired', 'claimedBy.recipient': { $type: 'objectId' } }],
    ['activeOrCompletedDonationsWithoutClaimant', 'donations', {
      status: { $in: ['claimed', 'picked-up', 'completed'] }, 'claimedBy.recipient': { $not: { $type: 'objectId' } }
    }],
    ['invalidDonationDates', 'donations', { $or: [
      { preparationDate: { $not: { $type: 'date' } } },
      { expiryDate: { $not: { $type: 'date' } } },
      { 'pickupWindow.startTime': { $not: { $type: 'date' } } },
      { 'pickupWindow.endTime': { $not: { $type: 'date' } } },
      { $expr: { $or: [
        { $gte: ['$preparationDate', '$expiryDate'] },
        { $gte: ['$pickupWindow.startTime', '$pickupWindow.endTime'] },
        { $lt: ['$pickupWindow.startTime', '$preparationDate'] },
        { $gt: ['$pickupWindow.endTime', '$expiryDate'] }
      ] } }
    ] }],
    ['contradictoryAllergens', 'donations', { allergens: 'none', 'allergens.1': { $exists: true } }],
    ['unsupportedImageUrls', 'donations', { images: { $elemMatch: { url: { $not: /^\/uploads\/donation-[a-f\d-]{1,90}\.(png|jpg|webp|gif)$/ } } } }],
    ['committedRequestsWithoutDonor', 'foodrequests', { status: { $in: ['committed', 'filled'] }, committedBy: { $not: { $type: 'objectId' } } }]
  ];
  for (const [label, collection, filter] of rules) {
    counts[label] = await db.collection(collection).countDocuments(filter, { maxTimeMS: 15000 });
  }
  for (const [label, collection, field] of [
    ['donationsWithMissingDonor', 'donations', 'donor'],
    ['donationsWithMissingClaimant', 'donations', 'claimedBy.recipient'],
    ['requestsWithMissingRecipient', 'foodrequests', 'recipient'],
    ['requestsWithMissingCommitter', 'foodrequests', 'committedBy'],
    ['sessionsWithMissingUser', 'sessions', 'user'],
    ['uploadsWithMissingOwner', 'uploadassets', 'owner']
  ]) {
    counts[label] = await countOrphans(db, collection, field, 'users');
  }
  return counts;
}

async function main() {
  const { FOODSHARE_AUDIT_URI: uri, FOODSHARE_AUDIT_DB: database } = process.env;
  if (process.argv.length !== 3 || process.argv[2] !== '--dry-run' || !uri || !database) {
    console.error('Use --dry-run and set FOODSHARE_AUDIT_URI and FOODSHARE_AUDIT_DB for an authorized read-only database.');
    process.exitCode = 1;
    return;
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    console.log(JSON.stringify({ mode: 'dry-run', counts: await inspectLegacy(client.db(database)) }, null, 2));
  } finally {
    await client.close();
  }
}

if (require.main === module) main().catch(() => { console.error('Legacy data inventory failed.'); process.exitCode = 1; });
module.exports = { inspectLegacy };
