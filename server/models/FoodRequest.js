const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 500, default: '' },
  foodType: { type: String, enum: ['prepared', 'fresh', 'canned', 'frozen', 'baked', 'dairy', 'produce', 'meat', 'pantry', 'other'], default: 'other' },
  quantity: { type: String, required: true, trim: true, maxlength: 80 },
  location: { type: String, required: true, trim: true, maxlength: 200 },
  publicArea: { type: String, trim: true, maxlength: 100 },
  urgency: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  status: { type: String, enum: ['open', 'committed', 'filled', 'cancelled'], required: true, default: 'open' },
  requirements: {
    type: new mongoose.Schema({
      vegetarianOnly: { type: Boolean, default: false },
      storage: [{ type: String, enum: require('../../shared/food-safety.json').storage }],
      excludedAllergens: [{ type: String, enum: require('../../shared/food-safety.json').allergens.filter(item => item !== 'none') }],
      earliestAt: Date, latestAt: Date
    }, { _id: false })
  },
  expiresAt: Date,
  fulfilledAt: Date,
  structuredQuantity: {
    type: new mongoose.Schema({
      amount: { type: Number, min: 0.1, max: 100000, required: true },
      unit: { type: String, enum: require('../../shared/food-safety.json').units, required: true },
      peopleServed: { type: Number, min: 1, max: 100000 }
    }, { _id: false })
  },
  committedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });
schema.index({ status: 1, createdAt: -1 });
schema.index({ recipient: 1, createdAt: -1 });
schema.index({ createdAt: -1, _id: -1 });
module.exports = mongoose.model('FoodRequest', schema);
