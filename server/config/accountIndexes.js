const identifierIndexes = ['email', 'username'].map(field => ({
  key: { [field]: 1 },
  name: `unique_account_${field}`,
  unique: true,
  partialFilterExpression: { [field]: { $type: 'string' } }
}));

const isLegacyEmailIndex = index =>
  index.unique && index.key.email === 1 && Object.keys(index.key).length === 1 &&
  !index.partialFilterExpression && !index.sparse;

async function checkAccountIndexes(collection) {
  const indexes = await collection.listIndexes().toArray();
  if (indexes.some(isLegacyEmailIndex)) {
    throw new Error('Legacy email index found. Review and run scripts/migrate-account-identifiers.js before startup.');
  }
  for (const spec of identifierIndexes) {
    if (!indexes.some(index => index.name === spec.name && index.unique &&
      JSON.stringify(index.key) === JSON.stringify(spec.key) &&
      JSON.stringify(index.partialFilterExpression) === JSON.stringify(spec.partialFilterExpression))) {
      throw new Error('Required account identifier indexes are missing or incompatible');
    }
  }
}

module.exports = { identifierIndexes, isLegacyEmailIndex, checkAccountIndexes };
