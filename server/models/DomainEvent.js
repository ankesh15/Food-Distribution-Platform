const { Schema, model } = require('mongoose');
const schema = new Schema({
  _id: { type: String, maxlength: 180 },
  kind: { type: String, required: true, enum: ['donation-created', 'donation-claimed', 'donation-cancelled', 'donation-expired', 'food-picked-up', 'donation-completed', 'donation-deleted', 'request-created', 'request-filled', 'match-recommended', 'recommendation-accepted', 'delivery-request', 'delivery-accept', 'delivery-decline', 'delivery-cancel', 'delivery-reassign', 'delivery-pickup', 'delivery-transit', 'delivery-deliver', 'delivery-fail', 'organization-verified', 'notification-persisted', 'provider-accepted', 'provider-failed'] },
  source: { type: Schema.Types.ObjectId, required: true },
  at: { type: Date, required: true },
  category: { type: String, enum: require('../../shared/food-safety.json').categories },
  unit: { type: String, enum: require('../../shared/food-safety.json').units },
  amount: { type: Number, min: 0 },
  expiresAt: { type: Date, required: true }
}, { versionKey: false });
schema.index({ at: -1, _id: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = model('DomainEvent', schema);
