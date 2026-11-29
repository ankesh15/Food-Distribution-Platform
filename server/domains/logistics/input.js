const { HttpError } = require('../../utils/httpError');
const { text } = require('../organizations/input');
const { transport } = require('../../../shared/logistics.json');
const { storage, units } = require('../../../shared/food-safety.json');

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const validPoint = point => Array.isArray(point) && point.length === 2 && inRange(point[0], -180, 180) && inRange(point[1], -90, 90);
const validId = id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
const areaKey = city => city.trim().normalize('NFKC').toLowerCase();

function numericDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return NaN;
  const timestamp = new Date(value);
  return Number.isFinite(+timestamp) && timestamp.toISOString() === value ? +timestamp : NaN;
}

function volunteerSettings(body) {
  const { transportation, capacity, radiusMiles, serviceCenter, serviceCity, availability, storage: capabilities } = body;
  if (!transport.includes(transportation) || !object(capacity) ||
      !inRange(capacity.amount, 0.1, 100000) || !units.includes(capacity.unit) || !inRange(radiusMiles, 1, 100) ||
      !validPoint(serviceCenter) || !Array.isArray(capabilities) || !capabilities.length ||
      capabilities.some(item => !storage.includes(item)) || new Set(capabilities).size !== capabilities.length) {
    throw new HttpError(400, 'Provide valid transport, capacity, storage, service center and radius');
  }
  if (!Array.isArray(availability) || availability.length > 24 || availability.some(window => !object(window))) {
    throw new HttpError(400, 'Provide up to 24 availability windows');
  }
  const now = Date.now();
  const windows = availability.map(({ start, end }) => {
    const from = numericDate(start);
    const to = numericDate(end);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= now || from >= to || to > now + 90 * 86_400_000) {
      throw new HttpError(400, 'Enter ordered availability times ending within the next 90 days');
    }
    return { start: new Date(from), end: new Date(to) };
  }).sort((left, right) => left.start - right.start);
  if (windows.some((window, index) => index > 0 && windows[index - 1].end > window.start)) {
    throw new HttpError(400, 'Availability windows cannot overlap');
  }
  if (body.maxRouteMinutes !== undefined && !inRange(body.maxRouteMinutes, 10, 480)) throw new HttpError(400, 'Choose a route limit from 10 to 480 minutes');
  if (body.routeConsent !== undefined && typeof body.routeConsent !== 'boolean') throw new HttpError(400, 'Choose valid routing consent');
  return { maxRouteMinutes: body.maxRouteMinutes ?? 120, routeConsent: body.routeConsent === true, transportation, capacity: { amount: capacity.amount, unit: capacity.unit }, radiusMiles,
    serviceCenter: serviceCenter.map(value => Math.round(value * 100) / 100), serviceCity: text(serviceCity, 80, 'service city', true),
    storage: capabilities, availability: windows };
}

function destination(value) {
  if (!object(value) || (value.coordinates !== undefined && !validPoint(value.coordinates))) {
    throw new HttpError(400, 'Provide a valid delivery destination');
  }
  return {
    street: text(value.street, 160, 'street address', true), city: text(value.city, 80, 'city', true),
    state: text(value.state, 80, 'state or region', true), country: text(value.country, 80, 'country', true),
    zipCode: text(value.zipCode, 24, 'postal code'), instructions: text(value.instructions, 200, 'delivery instructions'),
    coordinates: value.coordinates
  };
}

function locationSample(body) {
  const capturedAt = numericDate(body.capturedAt);
  const now = Date.now();
  if (!validPoint(body.coordinates) || !inRange(body.accuracy, 0, 10000) ||
      !inRange(capturedAt, now - 90_000, now + 5000)) {
    throw new HttpError(400, 'Send a recent, valid device location');
  }
  return { coordinates: body.coordinates, accuracy: body.accuracy, capturedAt: new Date(Math.min(capturedAt, now)) };
}

module.exports = { validId, validPoint, areaKey, volunteerSettings, destination, locationSample, text };
