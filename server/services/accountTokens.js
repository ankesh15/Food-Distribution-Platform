const bcrypt = require('bcryptjs');
const { randomBytes } = require('node:crypto');
const User = require('../models/User');
const { origins } = require('../config/httpSecurity');
const { tokenHash } = require('../config/security');
const { sendAccountLink } = require('./emailService');
const { schedule } = require('./backgroundJobs');
const audit = require('./securityAudit');

const purposes = {
  verify: { field: 'verification', path: '/verify-email', minutes: 24 * 60, isVerified: { $ne: true } },
  reset: { field: 'recovery', path: '/reset-password', minutes: 30, isVerified: true }
};
function scheduleLink(req, email, purpose) {
  const { field, path, minutes, isVerified } = purposes[purpose];
  schedule(async () => {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const user = await User.findOneAndUpdate({
      email, isVerified, isActive: true, role: { $in: ['donor', 'recipient'] },
      $or: [{ [`${field}.issuedAt`]: { $exists: false } }, { [`${field}.issuedAt`]: { $lte: new Date(now - 120000) } }]
    }, { $set: { [field]: { hash: tokenHash(token), issuedAt: new Date(now), expiresAt: new Date(now + minutes * 60000) } } },
    { projection: { email: 1 } });
    if (!user) return;
    const accepted = await sendAccountLink(user.email, purpose, `${origins[0]}${path}#token=${token}`);
    audit(req, `account_${purpose}_message`, accepted ? 'accepted' : 'unavailable', { target: user._id });
  });
}
function match(field, token) {
  return { [`${field}.hash`]: tokenHash(token), [`${field}.expiresAt`]: { $gt: new Date() }, isActive: true, role: { $in: ['donor', 'recipient'] } };
}
async function verifyEmail(token, password) {
  const hash = await bcrypt.hash(password, 12);
  return User.findOneAndUpdate({ ...match('verification', token), isVerified: { $ne: true } }, {
    $set: { isVerified: true, password: hash }, $unset: { verification: 1 }, $inc: { __v: 1 }
  }, { projection: { _id: 1 } });
}
async function resetPassword(token, password) {
  const hash = await bcrypt.hash(password, 12);
  return User.findOneAndUpdate({ ...match('recovery', token), isVerified: true }, {
    $set: { password: hash }, $unset: { recovery: 1, refreshToken: 1 }, $inc: { tokenVersion: 1, __v: 1 }
  }, { projection: { _id: 1 } });
}
module.exports = { scheduleLink, verifyEmail, resetPassword };
