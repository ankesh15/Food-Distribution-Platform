const { HttpError } = require('../../utils/httpError');
const { geocodeAddress } = require('../../utils/geocoder');
const { writeLog } = require('../../utils/logger');
const upload = require('../../middleware/upload');

const fields = ['title', 'description', 'foodType', 'quantity', 'preparationDate', 'expiryDate', 'pickupWindow', 'location', 'allergens', 'specialInstructions', 'isUrgent', 'tags', 'images'];
const editable = body => Object.fromEntries(fields.filter(key => body[key] !== undefined).map(key => [key, body[key]]));
const publishedImages = images => (images || []).filter(image => image?.url?.startsWith('/uploads/') && upload.filenamePattern.test(image.url.slice(9)));

function validateCollections(body) {
  for (const field of ['images', 'tags', 'allergens']) {
    if (body[field] !== undefined && !Array.isArray(body[field])) throw new HttpError(400, `${field} must be an array`);
  }
}

async function validateInput(donation, previousImages) {
  await donation.validate();
  const now = new Date();
  if (donation.expiryDate <= now || donation.pickupWindow.endTime <= now) {
    throw new HttpError(400, 'Expiry and pickup end must be in the future');
  }
  await upload.validateImages(donation.images, donation.donor, previousImages);
}

async function resolvePoint(donation) {
  if (donation.location.coordinates.coordinates.some(value => value !== 0) || !process.env.GOOGLE_MAPS_API_KEY) return;
  try {
    const address = donation.location.address.toObject();
    const { longitude, latitude } = await geocodeAddress(Object.values(address).join(', '));
    if ([longitude, latitude].every(Number.isFinite) && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90) {
      donation.location.coordinates.coordinates = [longitude, latitude];
    }
  } catch {
    writeLog('warn', 'donation_geocoding_failed');
  }
}

module.exports = { editable, publishedImages, validateCollections, validateInput, resolvePoint };
