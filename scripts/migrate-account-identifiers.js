// Explicit operator tool. It never loads .env or rewrites accounts.
const { MongoClient } = require('mongoose').mongo;
const { loadSecrets } = require('../server/config/runtime');
const { identifierIndexes, isLegacyEmailIndex, checkAccountIndexes } = require('../server/config/accountIndexes');
const { isUsername, rules } = require('../server/services/identifiers');

async function migrate(collection, { apply = false, replaceLegacy = false } = {}) {
  const indexes = await collection.listIndexes().toArray().catch(error => {
    if (error.code === 26) return [];
    throw error;
  });
  const legacy = indexes.filter(isLegacyEmailIndex);
  const report = { inspected: 0, invalid: 0, duplicateEmails: 0, duplicateUsernames: 0, legacyEmailIndexes: legacy.length };
  const validEmail = value => typeof value === 'string' && value.length <= rules.maxEmailLength &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value === value.toLowerCase();
  const normalized = value => typeof value === 'string' ? value.trim().toLowerCase() : undefined;
  const seen = { email: new Set(), username: new Set() };
  for await (const account of collection.find({}, { projection: { email: 1, username: 1, role: 1 } })) {
    report.inspected++;
    const { email, username, role } = account;
    if ((!email && !username) || (email !== undefined && !validEmail(email)) ||
        (username !== undefined && !isUsername(username)) || (role === 'admin' && !email)) report.invalid++;
    for (const [field, counter] of [['email', 'duplicateEmails'], ['username', 'duplicateUsernames']]) {
      const value = normalized(account[field]);
      if (!value) continue;
      if (seen[field].has(value)) report[counter]++;
      else seen[field].add(value);
    }
  }
  if (!apply) return report;
  if (report.invalid || report.duplicateEmails || report.duplicateUsernames) {
    throw new Error('Unexpected identifier data. Review dry-run counts before migration.');
  }
  if (legacy.length && !replaceLegacy) throw new Error('Explicit legacy index replacement authorization required');
  // Install both uniqueness guarantees before removing the older email index.
  await collection.createIndexes(identifierIndexes);
  for (const index of legacy) await collection.dropIndex(index.name);
  await checkAccountIndexes(collection);
  return { ...report, applied: true };
}

async function main() {
  loadSecrets();
  const args = process.argv.slice(2);
  const database = args.find(arg => arg.startsWith('--database='))?.slice('--database='.length);
  if (!database || !/^[A-Za-z0-9_-]{1,63}$/.test(database) || ['admin', 'config', 'local'].includes(database) ||
      !process.env.MONGODB_URI || args.some(arg => !['--apply', '--replace-legacy-email-index', `--database=${database}`].includes(arg))) {
    throw new Error('Specify an explicit application --database and MONGODB_URI or MONGODB_URI_FILE.');
  }
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  try {
    if (client.db().databaseName !== database) throw new Error('Database name does not match URI');
    await client.connect();
    console.log(JSON.stringify(await migrate(client.db(database).collection('users'), {
      apply: args.includes('--apply'), replaceLegacy: args.includes('--replace-legacy-email-index')
    })));
  } finally { await client.close(); }
}

if (require.main === module) main().catch(() => {
  console.error('Account index migration failed. Check explicit target, authorization, dry-run counts and database access.');
  process.exitCode = 1;
});
module.exports = { migrate };
