const Donation = require('../../models/Donation');
const { applyStatus } = require('../../utils/donationStatus');
const { coarseRadius } = require('../../utils/locationPrivacy');
const { condition } = require('./lifecycle');
const { pagination, pageInfo, escapeRegex } = require('../../utils/query');

const donorFields = 'profile.firstName profile.lastName profile.organization';
const listingFields = 'title description foodType quantity preparationDate expiryDate pickupWindow allergens isUrgent tags images donor safety status createdAt location';

async function list(options) {
  const { status, foodType, search, latitude, longitude, maxDistance = 50,
    isUrgent, sortBy = 'createdAt', sortOrder = 'desc' } = options;
  const { page, limit, skip } = pagination(options, 10);
  const query = { safetyHold: { $exists: false } };
  applyStatus(query, status);
  if (foodType) query.foodType = foodType;
  if (isUrgent !== undefined) query.isUrgent = isUrgent === 'true';
  if (search?.trim()) {
    const regex = escapeRegex(search.trim());
    (query.$and ??= []).push({ $or: ['title', 'description', 'location.address.city'].map(key => ({
      [key]: { $regex: regex, $options: 'i' }
    })) });
  }
  if (latitude !== undefined) {
    query.$expr = coarseRadius('location.coordinates.coordinates', Number(longitude), Number(latitude), Number(maxDistance));
  }
  const [donations, total] = await Promise.all([
    Donation.find(query).select(listingFields).sort({ [sortBy]: sortOrder === 'desc' ? -1 : 1, _id: -1 })
      .limit(limit).skip(skip).populate('donor', donorFields).maxTimeMS(3500),
    Donation.countDocuments(query).maxTimeMS(3500)
  ]);
  return { donations, ...pageInfo(total, page, limit) };
}

function find(id, session) {
  return Donation.findById(id, null, { session }).select('+safetyHold +organization +delivery');
}

function modify(action, donation, actor, now, values, session) {
  const filter = condition(action, donation, actor, now);
  if (action === 'delete') return Donation.findOneAndDelete(filter, { session });
  return Donation.findOneAndUpdate(filter, { $set: values, $inc: { __v: 1 } },
    { new: true, session, runValidators: true });
}

module.exports = { list, find, modify, donorFields };
