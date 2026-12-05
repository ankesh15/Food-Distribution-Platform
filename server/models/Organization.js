const { Schema, model } = require('mongoose');
const rules = require('../../shared/food-safety.json');

const documentRef = new Schema({
  documentId: { type: Schema.Types.ObjectId, required: true },
  slot: { type: String, enum: rules.documentSlots, required: true },
  expiresAt: { type: Date, required: true }
}, { _id: false });

const schema = new Schema({
  owner: { type: Schema.Types.ObjectId, required: true, unique: true, ref: 'User' },
  type: { type: String, required: true, enum: Object.values(rules.organizationTypes).flat() },
  name: { type: String, trim: true, required: true, maxlength: 120 },
  registration: {
    number: { type: String, trim: true, maxlength: 100 },
    authority: { type: String, trim: true, maxlength: 120 }
  },
  representatives: [new Schema({
    name: { type: String, trim: true, required: true, maxlength: 100 },
    role: { type: String, trim: true, required: true, maxlength: 100 }
  }, { _id: false })],
  serviceArea: { type: String, trim: true, maxlength: 180 },
  contact: {
    email: { type: String, trim: true, lowercase: true, maxlength: 254, required: true },
    phone: { type: String, trim: true, maxlength: 24 }
  },
  receiving: {
    maxQuantity: { type: Number, min: 0.1, max: 100000 },
    unit: { type: String, enum: rules.units },
    storage: [{ type: String, enum: rules.storage }],
    categories: [{ type: String, enum: rules.categories }],
    vegetarianOnly: Boolean,
    excludedAllergens: [{ type: String, enum: rules.allergens.filter(value => value !== 'none') }]
  },
  documents: { type: [documentRef], default: [] },
  status: { type: String, required: true, enum: ['pending', 'under-review', 'verified', 'rejected'], default: 'pending' },
  review: {
    reviewer: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    reason: { type: String, maxlength: 500 }
  },
  history: { type: [{
    status: { type: String, enum: ['pending', 'under-review', 'verified', 'rejected'] },
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    at: Date, reason: { type: String, maxlength: 500 }
  }], select: false }
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ status: 1, updatedAt: -1, _id: -1 });
module.exports = model('Organization', schema);
