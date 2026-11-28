const { Schema, model } = require('mongoose');

const schema = new Schema({
  delivery: { type: Schema.Types.ObjectId, ref: 'Delivery', unique: true, required: true },
  volunteer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  thread: { type: Number, required: true },
  consentId: { type: String, required: true },
  coordinates: { type: [Number], required: true },
  accuracy: { type: Number, min: 0, max: 10000, required: true },
  capturedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true }
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = model('DeliveryLocation', schema);
