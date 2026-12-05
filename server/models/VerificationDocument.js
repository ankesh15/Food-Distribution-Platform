const { Schema, model } = require('mongoose');
const rules = require('../../shared/food-safety.json');

const schema = new Schema({
  organization: { type: Schema.Types.ObjectId, required: true, ref: 'Organization' },
  slot: { type: String, enum: rules.documentSlots, required: true },
  bytes: { type: Buffer, required: true, select: false },
  encrypted: { type: Boolean, default: false, select: false },
  expiresAt: { type: Date, required: true }
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = model('VerificationDocument', schema);
