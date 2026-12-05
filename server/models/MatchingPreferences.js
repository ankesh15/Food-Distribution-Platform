const { Schema, model } = require('mongoose');
const safety = require('../../shared/food-safety.json');
const schema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', unique: true, required: true },
  origin: { type: [Number], required: true },
  radiusMiles: { type: Number, min: 1, max: 100, required: true },
  maxTravelMinutes: { type: Number, min: 1, max: 240, required: true },
  handlingMinutes: { type: Number, min: 1, max: 60, required: true },
  storage: [{ type: String, enum: safety.storage }],
  categories: [{ type: String, enum: safety.categories }],
  excludedAllergens: [{ type: String, enum: safety.allergens.filter(item => item !== 'none') }],
  vegetarianOnly: { type: Boolean, required: true },
  capacity: {
    amount: { type: Number, min: 0.1, max: 100000, required: true },
    unit: { type: String, enum: safety.units, required: true }
  },
  allocationConsent: { type: Boolean, default: false },
  routeConsent: { type: Boolean, required: true }
}, { timestamps: true });
module.exports = model('MatchingPreferences', schema);
