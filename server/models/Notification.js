const mongoose = require('mongoose');
const { retentionMs } = require('./notificationRetention');
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, maxlength: 120 },
  message: { type: String, required: true, maxlength: 500 },
  type: { type: String, default: 'info' },
  deliveryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Delivery' },
  donationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Donation' },
  requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodRequest' },
  read: { type: Boolean, default: false }
}, { timestamps: true });
schema.index({ user: 1, createdAt: -1 });
schema.index({ user: 1, createdAt: -1, _id: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: retentionMs / 1000 });
module.exports = mongoose.model('Notification', schema);
