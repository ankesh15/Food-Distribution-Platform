const { Schema, model } = require('mongoose');
const { transport } = require('../../shared/logistics.json');
const { units, storage } = require('../../shared/food-safety.json');

const schema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  maxRouteMinutes: { type: Number, min: 10, max: 480, default: 120 },
  routeConsent: { type: Boolean, default: false },
  transportation: { type: String, enum: transport, required: true },
  capacity: {
    amount: { type: Number, min: 0.1, max: 100000, required: true },
    unit: { type: String, enum: units, required: true }
  },
  storage: [{ type: String, enum: storage }],
  radiusMiles: { type: Number, min: 1, max: 100, required: true },
  serviceCenter: { type: [Number], required: true },
  serviceCity: { type: String, trim: true, maxlength: 80, required: true },
  availability: { type: [new Schema({ start: { type: Date, required: true }, end: { type: Date, required: true } }, { _id: false })],
    validate: list => list.length <= 24 }
}, { timestamps: true });
module.exports = model('VolunteerProfile', schema);
