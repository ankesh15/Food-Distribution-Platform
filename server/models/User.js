const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { isUsername, rules } = require('../services/identifiers');
const { identifierIndexes } = require('../config/accountIndexes');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    maxlength: rules.maxEmailLength,
    lowercase: true,
    trim: true,
    match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please enter a valid email']
  },
  username: { type: String, lowercase: true, trim: true, validate: isUsername },
  password: {
    type: String,
    required: true,
    minlength: 6,
    select: false
  },
  role: {
    type: String,
    enum: ['donor', 'recipient', 'volunteer', 'admin'],
    default: 'donor'
  },
  profile: {
    firstName: {
      type: String,
      required: true,
      trim: true
    },
    lastName: {
      type: String,
      default: '',
      trim: true
    },
    phone: {
      type: String,
      trim: true
    },
    organization: {
      type: String,
      trim: true
    },
    address: {
      type: String,
      trim: true
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number],
        default: [0, 0]
      }
    }
  },
  preferences: {
    emailNotifications: {
      type: Boolean,
      default: true
    },
    smsNotifications: {
      type: Boolean,
      default: false
    },
    maxDistance: {
      type: Number,
      default: 50 // miles
    },
    shareNearby: { type: Boolean, default: false },
    nearbyDonationAlerts: { type: Boolean, default: false }
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  isActive: {
    type: Boolean,
    default: true
  },
  lastLogin: {
    type: Date
  },
  tokenVersion: { type: Number, default: 0 },
  refreshToken: {
    type: String,
    select: false
  },
  verification: { type: new mongoose.Schema({ hash: String, expiresAt: Date, issuedAt: Date }, { _id: false }), select: false },
  recovery: { type: new mongoose.Schema({ hash: String, expiresAt: Date, issuedAt: Date }, { _id: false }), select: false },
  lastLinkRequest: {
    type: new mongoose.Schema({ verify: Date, reset: Date }, { _id: false }), select: false
  },
  adminTotpStep: { type: Number, select: false }
}, {
  timestamps: true,
  optimisticConcurrency: true
});

userSchema.pre('validate', function () {
  if (!this.email && !this.username) this.invalidate('email', 'Provide an email address or username');
  for (const key of ['email', 'username']) {
    if (this[key] === null || this[key] === '') this.invalidate(key, 'Omit unused identifiers');
  }
  if (this.role === 'admin' && !this.email) this.invalidate('email', 'Administrator email is required');
});
for (const { key, ...options } of identifierIndexes) userSchema.index(key, options);

// Index for geospatial queries
userSchema.index({ "profile.location": "2dsphere" });
userSchema.index({ 'verification.hash': 1 }, { sparse: true });
userSchema.index({ 'recovery.hash': 1 }, { sparse: true });

// Text index for search
userSchema.index({ "profile.firstName": "text", "profile.lastName": "text", "email": "text", "profile.organization": "text" });

// Hash password before saving
userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  
  try {
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Method to compare password
userSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

// Method to get public profile (without sensitive data)
const redactCredentials = (doc, value) => {
  for (const key of ['password', 'refreshToken', 'tokenVersion', 'verification', 'recovery', 'lastLinkRequest', 'adminTotpStep', '__v']) delete value[key];
  return value;
};
userSchema.methods.getPublicProfile = function() { return redactCredentials(this, this.toObject()); };

// Virtual for full name
userSchema.virtual('fullName').get(function() {
  return `${this.profile.firstName} ${this.profile.lastName}`;
});

// Ensure virtual fields are serialized
userSchema.set('toJSON', { virtuals: true, transform: redactCredentials });

module.exports = mongoose.model('User', userSchema);
