const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'User' },
  version: { type: Number, required: true },
  generation: { type: Number, required: true, default: 0 },
  refreshHash: { type: String, required: true, select: false },
  retired: { type: [{ _id: false, hash: String, until: Date }], select: false, default: [] },
  expiresAt: { type: Date, required: true },
  revokedAt: Date,
  label: { type: String, enum: ['Firefox', 'Edge', 'Chrome', 'Safari', 'Other browser'] }
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ user: 1, version: 1, revokedAt: 1, createdAt: -1 });
module.exports = mongoose.model('Session', schema);
