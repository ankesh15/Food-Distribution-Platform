const { Schema, model } = require('mongoose');

const schema = new Schema({
  _id: { type: String, maxlength: 180 },
  kind: { type: String, required: true, enum: [
    'account-link', 'listing-fanout', 'nearby-email', 'claim-email', 'claim-sms', 'pickup-email',
    'pickup-sms', 'inbox', 'workflow-inbox', 'donation-maintenance', 'retention', 'analytics-maintenance'
  ] },
  state: { type: String, enum: ['pending', 'running', 'completed', 'skipped', 'failed'], default: 'pending' },
  availableAt: { type: Date, required: true },
  priority: { type: Number, default: 0 },
  deadline: Date,
  attempts: { type: Number, default: 0 },
  leaseToken: { type: String, select: false },
  delivery: { type: Schema.Types.ObjectId, ref: 'Delivery' },
  donation: { type: Schema.Types.ObjectId, ref: 'Donation' },
  request: { type: Schema.Types.ObjectId, ref: 'FoodRequest' },
  noticeId: { type: Schema.Types.ObjectId },
  noticeTitle: { type: String, enum: [
    'Donation claimed', 'Food picked up', 'Donation completed', 'Donation cancelled',
    'Supplies committed', 'Request reopened', 'Request updated', 'Listing removed', 'Donation safety update', 'Delivery coordination update'
  ] },
  user: { type: Schema.Types.ObjectId, ref: 'User' },
  event: { type: String, enum: ['nearby', 'expiry', 'pickup', 'overdue'] },
  purpose: { type: String, enum: ['verify', 'reset'] },
  sealedEmail: { type: String, select: false, maxlength: 450 },
  finishedAt: Date,
  expiresAt: Date,
  failure: { type: String, enum: ['provider_unavailable', 'lease_exhausted', 'processing_failed'] }
}, { timestamps: true, versionKey: false });

schema.index({ state: 1, priority: -1, availableAt: 1, _id: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = model('BackgroundJob', schema);
