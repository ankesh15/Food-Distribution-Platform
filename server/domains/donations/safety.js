const { activeAccount } = require('../../config/accountPolicy');
const Organization = require('../../models/Organization');
const User = require('../../models/User');
const { HttpError } = require('../../utils/httpError');
const { foodSafetyPolicy } = require('../../config/foodSafety');
const rules = require('../../../shared/food-safety.json');

function validateDeclaration(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !['dietary', 'storage', 'packaging', 'handlingAcknowledged'].includes(key)) ||
      !rules.dietary.includes(value.dietary) || !rules.storage.includes(value.storage) ||
      !['sealed', 'covered'].includes(value.packaging) || value.handlingAcknowledged !== true) {
    throw new HttpError(400, 'Provide a complete handling declaration and intact packaging');
  }
}

function checkFood(donation, policy, publishing) {
  const status = publishing ? 400 : 409;
  const required = policy.requireDeclarations || donation.foodType === 'prepared';
  const safety = donation.safety;
  if ((!safety && required) || (safety && (!rules.dietary.includes(safety.dietary) ||
      !rules.storage.includes(safety.storage) || !['sealed', 'covered'].includes(safety.packaging) ||
      safety.handlingAcknowledged !== true))) {
    throw new HttpError(status, 'Food requires a complete handling declaration and intact packaging');
  }
  const times = [donation.preparationDate, donation.pickupWindow?.startTime, donation.pickupWindow?.endTime, donation.expiryDate];
  const [prepared, start, end, deadline] = times.map(value => +value);
  if (times.some(value => !(value instanceof Date) || !Number.isFinite(+value)) ||
      prepared > start || start >= end || end > deadline) {
    throw new HttpError(status, 'Preparation, pickup and consumption times are inconsistent');
  }
  if (donation.foodType === 'prepared' && policy.maxPreparedHours &&
      donation.expiryDate - donation.preparationDate > policy.maxPreparedHours * 3_600_000) {
    throw new HttpError(status, 'Declared deadline exceeds the configured limit for prepared food');
  }
}

// A no-op revision write within a transaction makes concurrent profile reviews or edits
// conflict with a handover based on an older eligibility snapshot.
async function profileFor(owner, session) {
  const profile = await Organization.findOne({ owner }, null, { session });
  if (profile && session) {
    const guard = await Organization.updateOne({ _id: profile._id, __v: profile.__v },
      { $inc: { __v: 1 } }, { session, timestamps: false });
    if (guard.matchedCount !== 1) throw new HttpError(409, 'Verification changed. Try again.');
  }
  return profile;
}

async function donorEligibility(donation, session, publishing, policy = foodSafetyPolicy()) {
  const account = await User.findOne(activeAccount({ _id: donation.donor }), null, { session }).select('__v');
  if (!account) throw new HttpError(409, 'The donor account is unavailable for food handover');
  if (session) {
    const guarded = await User.updateOne(activeAccount({ _id: account._id, __v: account.__v ?? { $exists: false } }),
      { $inc: { __v: 1 } }, { session, timestamps: false });
    if (guarded.matchedCount !== 1) throw new HttpError(409, 'The donor account changed. Try again.');
  }
  const donor = await profileFor(donation.donor, session);
  if ((policy.requireVerifiedDonors || donation.organization || (donor && donor.type !== 'individual-donor')) &&
      (donor?.status !== 'verified' || (donation.organization && String(donor._id) !== String(donation.organization)))) {
    throw new HttpError(409, 'The donor requires current verification for this donation');
  }
  if (publishing && donor?.status === 'verified') donation.organization = donor._id;
}

async function checkHandover(donation, actor, session) {
  const policy = foodSafetyPolicy();
  checkFood(donation, policy, false);
  await donorEligibility(donation, session, false, policy);
  const recipient = await profileFor(actor._id, session);
  if (!recipient) return;
  if (recipient.status !== 'verified' || !rules.organizationTypes.recipient.includes(recipient.type)) {
    throw new HttpError(409, 'Your organization requires current verification');
  }
  const requirements = recipient.receiving;
  const declaration = donation.safety;
  const allergens = donation.allergens || [];
  if (!declaration || !requirements.storage.includes(declaration.storage) ||
      (requirements.vegetarianOnly && declaration.dietary !== 'vegetarian') ||
      (requirements.categories.length && !requirements.categories.includes(donation.foodType)) ||
      (requirements.maxQuantity != null &&
        (requirements.unit !== donation.quantity.unit || donation.quantity.amount > requirements.maxQuantity)) ||
      (requirements.excludedAllergens.length &&
        (!allergens.length || allergens.some(item => requirements.excludedAllergens.includes(item))))) {
    throw new HttpError(409, 'This donation does not meet your organization’s receiving requirements');
  }
}

module.exports = { validateDeclaration, checkFood, donorEligibility, checkHandover };
