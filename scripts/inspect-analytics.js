// Read-only data-quality report. Never emits raw documents, names, addresses or tokens.
async function inspect(db) {
  const output = {};
  for (const collection of ['donations', 'foodrequests', 'deliveries', 'recommendations']) {
    const time = collection === 'recommendations' ? 'generatedAt' : 'createdAt';
    const [row] = await db.collection(collection).aggregate([{ $group: {
      _id: null, records: { $sum: 1 }, first: { $min: `$${time}` }, last: { $max: `$${time}` },
      missingTimestamps: { $sum: { $cond: [{ $ne: [{ $type: `$${time}` }, 'date'] }, 1, 0] } },
      missingQuantity: { $sum: { $cond: [{ $and: [{ $ne: [{ $type: '$quantity.amount' }, 'double'] }, { $ne: [{ $type: '$quantity.amount' }, 'int'] }, { $ne: [{ $type: '$structuredQuantity.amount' }, 'double'] }, { $ne: [{ $type: '$structuredQuantity.amount' }, 'int'] }] }, 1, 0] } }
    } }], { maxTimeMS: 5000 }).toArray();
    output[collection] = row || { records: 0, first: null, last: null, missingTimestamps: 0, missingQuantity: 0 };
    delete output[collection]._id;
  }
  return { readOnly: true, collections: output, note: 'Missing quantities in recommendation receipts are expected. Free-text requests have no inferred unit. Historical imports and deleted source records require provenance review.' };
}
async function main() {
  const mongoose = require('mongoose');
  const uri = process.env.MONGODB_URI;
  if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'development') throw new Error('Set an isolated development/test configuration');
  if (!uri || !/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(uri)) throw new Error('This helper is restricted to a local isolated database');
  try { await mongoose.connect(uri); console.log(JSON.stringify(await inspect(mongoose.connection.db), null, 2)); }
  finally { await mongoose.disconnect(); }
}
if (require.main === module) main().catch(() => { console.error('Read-only analytics inspection failed. Verify the isolated database configuration.'); process.exitCode = 1; });
module.exports = { inspect };
