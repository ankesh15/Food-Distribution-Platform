const { HttpError } = require('../../utils/httpError');
const { geocodeAddress } = require('../../utils/geocoder');
const { writeLog } = require('../../utils/logger');
const { validateDeclaration, checkFood } = require('./safety');
const { foodSafetyPolicy } = require('../../config/foodSafety');
const upload = require('../../middleware/upload');

const fields = ['title', 'description', 'foodType', 'quantity', 'preparationDate', 'expiryDate', 'pickupWindow', 'location', 'allergens', 'specialInstructions', 'isUrgent', 'tags', 'images', 'safety'];
const editable = body => Object.fromEntries(fields.filter(key => body[key] !== undefined).map(key => [key, body[key]]));
const publishedImages = images => (images || []).filter(image => image?.url?.startsWith('/uploads/') && upload.filenamePattern.test(image.url.slice(9)));

function validateCollections(body) {
  if (body.quantity !== undefined &&
      (!body.quantity || !Number.isFinite(body.quantity.amount) || typeof body.quantity.unit !== 'string')) {
    throw new HttpError(400, 'Provide a numeric quantity and a measurement unit');
  }
  if (body.safety !== undefined) validateDeclaration(body.safety);
  for (const value of [body.preparationDate, body.expiryDate, body.pickupWindow?.startTime, body.pickupWindow?.endTime]) {
    if (value === undefined) continue;
    const match = typeof value === 'string' && /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
    const calendar = match && new Date(match[1] + 'T00:00:00Z');
    if (!calendar || !Number.isFinite(+calendar) || !Number.isFinite(Date.parse(value)) ||
        calendar.toISOString().slice(0, 10) !== match[1]) throw new HttpError(400, 'Provide valid dates and times with a time zone');
  }
  for (const field of ['images', 'tags', 'allergens']) {
    if (body[field] !== undefined && !Array.isArray(body[field])) throw new HttpError(400, `${field} must be an array`);
  }
}

async function validateInput(donation, previousImages) {
  await donation.validate();
  checkFood(donation, foodSafetyPolicy(), true);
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
