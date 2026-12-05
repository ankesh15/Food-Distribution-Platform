const { Schema, model } = require('mongoose');
const schema = new Schema({
  delivery: { type: Schema.Types.ObjectId, ref: 'Delivery', required: true },
  volunteer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  thread: { type: Number, required: true }
}, { timestamps: true });
schema.index({ volunteer: 1, delivery: 1, thread: 1 }, { unique: true });
module.exports = model('DeliveryDecline', schema);
