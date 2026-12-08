const { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } = require('node:crypto');
const { refreshSecret, tokenHash } = require('../config/security');
const { origins } = require('../config/httpSecurity');
const User = require('../models/User');
const { sendAccountLink } = require('../services/emailService');
const audit = require('../services/securityAudit');
const { enqueue, ProviderUnavailable } = require('./queue');

const minute = 60_000;
const purposes = {
  verify: { field: 'verification', path: '/verify-email', minutes: 24 * 60, isVerified: { $ne: true } },
  reset: { field: 'recovery', path: '/reset-password', minutes: 30, isVerified: true }
};
const hmac = (context, value) => createHmac('sha256', refreshSecret).update(context).update('\0').update(value);
const encryptionKey = hmac('foodshare-account-delivery-encryption-v1', '').digest();

function seal(email, key) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
  cipher.setAAD(Buffer.from(key));
  const ciphertext = Buffer.concat([cipher.update(email, 'utf8'), cipher.final()]);
  return [nonce, cipher.getAuthTag(), ciphertext].map(bytes => bytes.toString('base64url')).join('.');
}

function unseal(value, key) {
  const [nonce, tag, ciphertext] = value.split('.').map(part => Buffer.from(part, 'base64url'));
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey, nonce);
  cipher.setAAD(Buffer.from(key));
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(ciphertext), cipher.final()]).toString('utf8');
}

async function queueAccountLink(email, purpose, session, now = new Date()) {
  const key = `account:${purpose}:${randomUUID()}`;
  const deadline = new Date(+now + purposes[purpose].minutes * minute);
  // All syntactically valid requests enqueue the same operation irrespective of account existence.
  await enqueue({
    key, kind: 'account-link', purpose, at: now, sealedEmail: seal(email, key),
    deadline, expiresAt: new Date(+deadline + 60 * minute)
  }, session);
}

async function sendQueuedAccountLink(job, clock) {
  const { field, path, isVerified } = purposes[job.purpose];
  const now = clock();
  const email = unseal(job.sealedEmail, job._id);
  const token = hmac('foodshare-account-delivery-link-v1', job._id).digest('base64url');
  const hash = tokenHash(token);
  const watermark = `lastLinkRequest.${job.purpose}`;
  const scope = { email, isVerified, isActive: true, role: { $in: ['donor', 'recipient', 'volunteer'] } };
  let user = await User.findOne({ ...scope, [`${field}.hash`]: hash, [`${field}.expiresAt`]: { $gt: now } }).select('email');
  if (!user) {
    user = await User.findOneAndUpdate({
      ...scope,
      $and: [
        { $or: [{ [watermark]: { $exists: false } }, { [watermark]: { $lt: job.createdAt } }] },
        { $or: [{ [`${field}.issuedAt`]: { $exists: false } }, { [`${field}.issuedAt`]: { $lte: new Date(+now - 2 * minute) } }] }
      ]
    }, { $set: {
      [field]: { hash, issuedAt: now, expiresAt: job.deadline },
      [watermark]: job.createdAt
    } }, { projection: { email: 1 } });
  }
  if (!user) return 'skipped';
  const accepted = await sendAccountLink(user.email, job.purpose, `${origins[0]}${path}#token=${token}`, job._id);
  audit({}, `account_${job.purpose}_message`, accepted ? 'accepted' : 'unavailable', { target: user._id });
  if (!accepted) throw new ProviderUnavailable();
}

module.exports = { queueAccountLink, sendQueuedAccountLink };
