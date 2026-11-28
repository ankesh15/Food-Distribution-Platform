const { Schema, model } = require('mongoose');
const { statuses } = require('../../shared/logistics.json');

const schema = new Schema({
  delivery: { type: Schema.Types.ObjectId, ref: 'Delivery', required: true },
  actor: { type: Schema.Types.ObjectId, ref: 'User' },
  volunteer: { type: Schema.Types.ObjectId, ref: 'User' },
  thread: { type: Number, required: true },
  action: { type: String, required: true },
  from: { type: String, enum: statuses },
  to: { type: String, enum: statuses, required: true },
  reason: { type: String, maxlength: 400 },
  at: { type: Date, required: true }
});
schema.index({ delivery: 1, at: -1, _id: -1 });
module.exports = model('DeliveryEvent', schema);
