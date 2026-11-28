const { Schema, model } = require('mongoose');
const rules = require('../../shared/safety-incidents.json');

const action = new Schema({
  commandId: Schema.Types.ObjectId,
  donationRevision: Number,
  status: { type: String, enum: Object.keys(rules.transitions), required: true },
  disposition: { type: String, enum: rules.dispositions, required: true },
  note: { type: String, maxlength: 600 },
  actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  at: { type: Date, required: true }
}, { _id: false });

const schema = new Schema({
  reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  donation: { type: Schema.Types.ObjectId, ref: 'Donation' },
  deliveryMessage: { type: Schema.Types.ObjectId, ref: 'DeliveryMessage' },
  reportedDelivery: { type: Schema.Types.ObjectId, ref: 'Delivery' },
  subject: { type: Schema.Types.ObjectId, ref: 'User' },
  type: { type: String, enum: rules.types, required: true },
  details: { type: String, maxlength: 1200, required: true },
  status: { type: String, enum: Object.keys(rules.transitions), default: 'open', required: true },
  disposition: { type: String, enum: rules.dispositions, default: 'none', required: true },
  investigation: { type: [action], default: [], select: false },
  pendingAction: { type: action, select: false }
}, { timestamps: true });
schema.index({ reporter: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, createdAt: -1, _id: -1 });
schema.index({ reporter: 1, deliveryMessage: 1 }, { unique: true, partialFilterExpression: { deliveryMessage: { $exists: true } } });
module.exports = model('Incident', schema);
