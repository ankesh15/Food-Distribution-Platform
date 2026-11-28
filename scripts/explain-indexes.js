const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Notification = require('../server/models/Notification');
const FoodRequest = require('../server/models/FoodRequest');
const { coarseRadius } = require('../server/utils/locationPrivacy');
const { openWindow } = require('../server/utils/donationStatus');

function summarize(plan) {
  const { nReturned, totalKeysExamined, totalDocsExamined } = plan.executionStats;
  const stages = new Set();
  const indexes = new Set();
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.stage) stages.add(node.stage);
    if (node.indexName) indexes.add(node.indexName);
    Object.values(node).forEach(visit);
  }
  visit(plan.queryPlanner.winningPlan);
  return { nReturned, totalKeysExamined, totalDocsExamined, stages: [...stages], indexes: [...indexes] };
}

async function compare(label, collection, index, query, baselineIndexes) {
  // Both planner runs use a disposable collection. Retain every previously declared index.
  const baseline = mongoose.connection.db.collection(label + '_baseline');
  await baseline.insertMany(await collection.find().toArray());
  await baseline.createIndexes(baselineIndexes);
  const before = summarize(await query(baseline).explain('executionStats'));
  await collection.createIndexes(baselineIndexes);
  await collection.createIndex(index);
  const after = summarize(await query(collection).explain('executionStats'));
  console.log(JSON.stringify({ label, before, after }));
}

async function main() {
  const mongo = await MongoMemoryServer.create({
    binary: { version: '8.2.6', downloadDir: '/tmp/food-mongo-binaries' },
    instance: { dbName: 'foodshare_explain' }
  });
  try {
    await mongoose.connect(mongo.getUri(), { autoIndex: false, autoCreate: false });
    const inbox = mongoose.connection.db.collection(Notification.collection.name);
    const requests = mongoose.connection.db.collection(FoodRequest.collection.name);
    const owners = Array.from({ length: 30 }, () => new mongoose.Types.ObjectId());
    const now = Date.now();
    await inbox.insertMany(Array.from({ length: 15000 }, (_, i) => ({
      user: owners[i % owners.length], createdAt: new Date(now - Math.floor(i / 120) * 1000), read: i % 7 !== 0
    })));
    await requests.insertMany(Array.from({ length: 12000 }, (_, i) => ({
      recipient: owners[i % owners.length], createdAt: new Date(now - Math.floor(i / 4) * 1000),
      status: ['open', 'committed', 'cancelled'][i % 3]
    })));
    await compare('inbox', inbox, { user: 1, createdAt: -1, _id: -1 },
      c => c.find({ user: owners[0] }).sort({ createdAt: -1, _id: -1 }).skip(20).limit(20),
      [{ key: { user: 1 }, name: 'user_1' }, { key: { user: 1, createdAt: -1 }, name: 'user_1_createdAt_-1' },
        { key: { createdAt: 1 }, name: 'createdAt_1', expireAfterSeconds: 7776000 }]);
    await compare('requests', requests, { createdAt: -1, _id: -1 },
      c => c.find({}).sort({ createdAt: -1, _id: -1 }).skip(20).limit(20),
      [{ key: { status: 1, createdAt: -1 }, name: 'status_1_createdAt_-1' },
        { key: { recipient: 1, createdAt: -1 }, name: 'recipient_1_createdAt_-1' }]);
    const geo = mongoose.connection.db.collection('discovery_explain');
    const instant = new Date(now);
    const deadline = new Date(now + 3600000);
    await geo.insertMany(Array.from({ length: 3000 }, (_, i) => ({
      status: i % 3 ? 'available' : 'completed', expiryDate: deadline, pickupWindow: { endTime: deadline },
      createdAt: new Date(now - i * 1000),
      location: { coordinates: { type: 'Point', coordinates: i % 2 ? [73.85, 18.52] : [77.58, 12.97] } }
    })));
    await geo.createIndex({ 'location.coordinates': '2dsphere' });
    await geo.createIndex({ status: 1, expiryDate: 1, createdAt: -1 });
    const coarsePlan = await geo.find({ status: 'available', ...openWindow(instant),
      $expr: coarseRadius('location.coordinates.coordinates', 73.9, 18.5, 10)
    }).sort({ createdAt: -1, _id: -1 }).limit(20).explain('executionStats');
    console.log(JSON.stringify({ label: 'coarseRadius', ...summarize(coarsePlan) }));
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
}

main().catch(error => { console.error(error.name); process.exitCode = 1; });
