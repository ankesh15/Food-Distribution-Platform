const { Schema, model } = require('mongoose');
const { statuses } = require('../../shared/logistics.json');
const { storage, units } = require('../../shared/food-safety.json');

const account = () => ({ type: Schema.Types.ObjectId, ref: 'User' });
const address = new Schema({
  street: { type: String, required: true, maxlength: 160 }, city: { type: String, required: true, maxlength: 80 },
  state: { type: String, required: true, maxlength: 80 }, country: { type: String, required: true, maxlength: 80 },
  zipCode: { type: String, maxlength: 24 }, instructions: { type: String, maxlength: 200 },
  coordinates: { type: [Number], default: undefined }
}, { _id: false });
const confirmation = new Schema({
  digest: { type: String, required: true }, expiresAt: { type: Date, required: true },
  issuedAt: { type: Date, required: true }, attempts: { type: Number, required: true }
}, { _id: false });
const schema = new Schema({
  donation: { type: Schema.Types.ObjectId, ref: 'Donation', unique: true, required: true },
  donor: { ...account(), required: true },
  recipient: { ...account(), required: true },
  volunteer: account(),
  activeFor: { ...account(), select: false },
  status: { type: String, enum: statuses, default: 'available', required: true },
  title: { type: String, required: true, maxlength: 100 },
  quantity: {
    amount: { type: Number, min: 0.1, required: true },
    unit: { type: String, enum: units, required: true }
  },
  storage: { type: String, enum: storage },
  pickup: { type: address, required: true, select: false },
  dropoff: { type: address, required: true, select: false },
  pickupCity: { type: String, required: true },
  destinationCity: { type: String, required: true },
  areaKey: { type: String, required: true, select: false },
  origin: { type: [Number], default: undefined, select: false },
  pickupStart: { type: Date, required: true },
  pickupEnd: { type: Date, required: true },
  deadline: { type: Date, required: true },
  pickedUpAt: Date,
  deliveredAt: Date,
  thread: { type: Number, default: 0, required: true },
  messageSequence: { type: Number, default: 0, select: false },
  // Consent is tied to the authenticated device. A replacement invalidates older watches.
  consent: { type: new Schema({ session: Schema.Types.ObjectId, id: String }, { _id: false }), select: false },
  pickupProof: { type: confirmation, select: false },
  deliveryProof: { type: confirmation, select: false }
}, { timestamps: true });
schema.index({ activeFor: 1 }, { unique: true, partialFilterExpression: { activeFor: { $exists: true } } });
schema.index({ status: 1, pickupEnd: 1, _id: 1 });
for (const actor of ['donor', 'recipient', 'volunteer']) schema.index({ [actor]: 1, updatedAt: -1, _id: -1 });
module.exports = model('Delivery', schema);
