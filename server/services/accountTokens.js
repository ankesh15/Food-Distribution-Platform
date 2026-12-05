const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { tokenHash } = require('../config/security');

function match(field, token) {
  return { [`${field}.hash`]: tokenHash(token), [`${field}.expiresAt`]: { $gt: new Date() }, isActive: true, role: { $in: ['donor', 'recipient', 'volunteer'] } };
}
async function verifyEmail(token, password) {
  const filter = { ...match('verification', token), isVerified: { $ne: true } };
  const user = await User.findOne(filter).select('+password');
  if (!user?.email || !await user.comparePassword(password)) return null;
  return User.findOneAndUpdate({ ...filter, ...match('verification', token), _id: user._id, email: user.email, password: user.password }, {
    $set: { isVerified: true }, $unset: { verification: 1 }, $inc: { __v: 1 }
  }, { projection: { _id: 1 } });
}
async function resetPassword(token, password) {
  const hash = await bcrypt.hash(password, 12);
  return User.findOneAndUpdate({ ...match('recovery', token), isVerified: true }, {
    $set: { password: hash }, $unset: { recovery: 1, refreshToken: 1 }, $inc: { tokenVersion: 1, __v: 1 }
  }, { projection: { _id: 1 } });
}
module.exports = { verifyEmail, resetPassword };
