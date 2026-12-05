function booleanOption(name) {
  const value = process.env[name] ?? 'false';
  if (!['true', 'false'].includes(value)) throw new Error(`${name} must be true or false`);
  return value === 'true';
}

function integerOption(name, fallback, min, max) {
  const raw = process.env[name] ?? String(fallback);
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} is outside its permitted range`);
  }
  return value;
}

function foodSafetyPolicy() {
  return {
    requireDeclarations: booleanOption('FOODSHARE_REQUIRE_SAFETY_DECLARATIONS'),
    requireVerifiedDonors: booleanOption('FOODSHARE_REQUIRE_VERIFIED_DONORS'),
    maxPreparedHours: integerOption('FOODSHARE_MAX_PREPARED_HOURS', 0, 0, 168),
    documentRetentionDays: integerOption('FOODSHARE_VERIFICATION_RETENTION_DAYS', 90, 7, 365)
  };
}

function verificationDocumentKey() {
  const raw = process.env.FOODSHARE_VERIFICATION_DOCUMENT_KEY;
  if (!raw && process.env.NODE_ENV !== 'production') return null;
  if (!raw || !/^[a-f0-9]{64}$/i.test(raw) || /^(.)\1{63}$/i.test(raw)) {
    throw new Error('FOODSHARE_VERIFICATION_DOCUMENT_KEY must be a random 32-byte key encoded as hex');
  }
  return Buffer.from(raw, 'hex');
}

module.exports = { foodSafetyPolicy, verificationDocumentKey };
