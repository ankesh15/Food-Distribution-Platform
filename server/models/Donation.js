const mongoose = require('mongoose');
const rules = require('../../shared/food-safety.json');
const { statuses, effectiveStatus } = require('../utils/donationStatus');

const donationSchema = new mongoose.Schema({
  donor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 500
  },
  foodType: {
    type: String,
    required: true,
    enum: rules.categories
  },
  quantity: {
    amount: {
      type: Number,
      required: true,
      min: 0.1,
      validate: { validator: Number.isFinite, message: 'Quantity must be finite' }
    },
    unit: {
      type: String,
      required: true,
      enum: rules.units
    }
  },
  allergens: [{
    type: String,
    enum: rules.allergens
  }],
  matchRecommendation: { type: mongoose.Schema.Types.ObjectId, ref: 'Recommendation', select: false },
  delivery: { type: mongoose.Schema.Types.ObjectId, ref: 'Delivery', select: false },
  organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', select: false },
  safety: new mongoose.Schema({
    dietary: { type: String, enum: rules.dietary, required: true },
    storage: { type: String, enum: rules.storage, required: true },
    packaging: { type: String, enum: rules.packaging, required: true },
    handlingAcknowledged: { type: Boolean, required: true, validate: value => value === true }
  }, { _id: false }),
  safetyRevision: { type: Number, select: false },
  lastSafetyAction: { type: mongoose.Schema.Types.ObjectId, select: false },
  rejectionIncident: { type: mongoose.Schema.Types.ObjectId, select: false },
  safetyHold: {
    type: new mongoose.Schema({
      incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true },
      disposition: { type: String, enum: ['hold', 'disposal-required', 'disposed'], required: true }
    }, { _id: false }), select: false
  },
  preparationDate: {
    type: Date,
    required: true
  },
  expiryDate: {
    type: Date,
    required: true
  },
  pickupWindow: {
    startTime: {
      type: Date,
      required: true
    },
    endTime: {
      type: Date,
      required: true
    }
  },
  location: {
    address: {
      street: {
        type: String,
        required: true
      },
      city: {
        type: String,
        required: true
      },
      state: {
        type: String,
        required: true
      },
      zipCode: {
        type: String,
        required: true
      },
      country: {
        type: String,
        default: 'USA'
      }
    },
    coordinates: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number],
        default: [0, 0]
      }
    },
    instructions: {
      type: String,
      trim: true,
      maxlength: 200
    }
  },
  status: {
    type: String,
    enum: statuses,
    required: true,
    default: 'available'
  },
  expiredAt: Date,
  cancelledAt: Date,
  pendingDelivery: {
    type: new mongoose.Schema({ listing: Boolean, claim: Boolean }, { _id: false }), select: false
  },
  claimedBy: {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    claimedAt: {
      type: Date
    },
    pickupTime: {
      type: Date
    },
    completedAt: {
      type: Date
    }
  },
  images: {
    type: [{ url: String, caption: { type: String, trim: true } }],
    validate: { validator: value => !value || value.length <= 5 }
  },
  tags: {
    type: [{ type: String, trim: true, maxlength: 40 }],
    validate: { validator: value => !value || value.length <= 10 }
  },
  isUrgent: {
    type: Boolean,
    default: false
  },
  specialInstructions: {
    type: String,
    trim: true,
    maxlength: 300
  },
  notifications: {
    emailSent: {
      type: Boolean,
      default: false
    },
    smsSent: {
      type: Boolean,
      default: false
    }
  }
}, {
  timestamps: true,
  optimisticConcurrency: true
});

// Index for geospatial queries
donationSchema.index({ "location.coordinates": "2dsphere" });

// Index for status and date queries
donationSchema.index({ status: 1, "pickupWindow.startTime": 1 });
donationSchema.index({ donor: 1, status: 1 });
donationSchema.index({ "claimedBy.recipient": 1, "claimedBy.claimedAt": -1 });
donationSchema.index({ status: 1, expiryDate: 1, createdAt: -1 });
donationSchema.index({ donor: 1, createdAt: -1 });

// Bounded global analytics cohorts; execution-stat fixture is in analytics.test.js.
donationSchema.index({ createdAt: 1, _id: 1 }, { name: 'analytics_creation' });

// Text index for search by title and description
donationSchema.index({ title: "text", description: "text" });
donationSchema.index({ 'images.url': 1 }, { sparse: true });

// Virtual for distance calculation (will be populated by application logic)
donationSchema.virtual('distance').get(function() {
  return this._distance;
});

// Cross-field rules also protect non-HTTP writes and complete-document validation before atomic edits.
donationSchema.pre('validate', function(next) {
  const start = this.pickupWindow?.startTime;
  const end = this.pickupWindow?.endTime;
  if (this.preparationDate && this.expiryDate && this.preparationDate >= this.expiryDate) this.invalidate('expiryDate', 'Expiry must follow preparation');
  if (start && end && start >= end) this.invalidate('pickupWindow.endTime', 'Pickup end must follow pickup start');
  if (start && this.preparationDate && start < this.preparationDate) this.invalidate('pickupWindow.startTime', 'Pickup cannot precede preparation');
  if (end && this.expiryDate && end > this.expiryDate) this.invalidate('pickupWindow.endTime', 'Pickup must end before expiry');
  const coords = this.location?.coordinates?.coordinates;
  if (coords == null) this.set('location.coordinates.coordinates', [0, 0]);
  else if (coords.length !== 2 || !coords.every(Number.isFinite) || Math.abs(coords[0]) > 180 || Math.abs(coords[1]) > 90) this.invalidate('location.coordinates', 'Invalid coordinates');
  if (['claimed', 'picked-up', 'completed'].includes(this.status) && !this.claimedBy?.recipient) {
    this.invalidate('claimedBy.recipient', 'Reserved and collected donations require a claimant');
  }
  const allergens = this.allergens || [];
  if (allergens.includes('none') && allergens.length > 1) this.invalidate('allergens', 'None cannot be combined with any named allergen');
  else if (new Set(allergens).size !== allergens.length) this.invalidate('allergens', 'List each allergen only once');
  next();
});

// Pre-save middleware to update status based on dates
donationSchema.pre('save', function(next) {
  if (this.status === 'available' && effectiveStatus(this) === 'expired') {
    this.status = 'expired';
  }
  next();
});

// Ensure virtual fields are serialized
donationSchema.set('toJSON', { virtuals: true, transform(doc, value) {
  value.status = effectiveStatus(value);
  delete value.pendingDelivery;
  delete value.organization;
  delete value.delivery;
  delete value.matchRecommendation;
  if (value.safetyHold) value.safetyRestricted = true;
  delete value.safetyHold;
  return value;
} });

module.exports = mongoose.model('Donation', donationSchema);
