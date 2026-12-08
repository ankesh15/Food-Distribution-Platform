const { Schema, model } = require('mongoose');
const schema = new Schema({
  key: { type: String, required: true, unique: true },
  recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  donor: { type: Schema.Types.ObjectId, ref: 'User' },
  donation: { type: Schema.Types.ObjectId, ref: 'Donation', required: true },
  request: { type: Schema.Types.ObjectId, ref: 'FoodRequest' },
  unit: { type: String, enum: require('../../shared/food-safety.json').units },
  score: { type: Number, min: 0, max: 100, required: true },
  category: { type: String, required: true },
  generatedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true }
});
schema.index({ recipient: 1, generatedAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = model('Recommendation', schema);
