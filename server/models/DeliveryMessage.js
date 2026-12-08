const { Schema, model } = require('mongoose');
const schema = new Schema({
  delivery: { type: Schema.Types.ObjectId, ref: 'Delivery', required: true },
  thread: { type: Number, required: true },
  sequence: { type: Number, required: true },
  sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, required: true, maxlength: 1200 },
  unreadFor: [{ type: Schema.Types.ObjectId, ref: 'User', select: false }]
}, { timestamps: true });
schema.path('unreadFor').select(false);
schema.index({ delivery: 1, thread: 1, sequence: -1 }, { unique: true });
schema.index({ unreadFor: 1, delivery: 1, thread: 1, sequence: 1 });
module.exports = model('DeliveryMessage', schema);
