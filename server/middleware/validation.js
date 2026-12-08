const { body, query, validationResult } = require('express-validator');
const mongoose = require('mongoose');
const { statuses } = require('../utils/donationStatus');
const { categories: foodTypes } = require('../../shared/food-safety.json');
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array().map(({ msg, path }) => ({ msg, path })) });
  next();
};
const singleQueryValues = (req, res, next) => Object.values(req.query).some(value => typeof value !== 'string')
  ? res.status(400).json({ message: 'Query parameters must be single values' }) : next();
const listFilters = field => [
  field('page').optional().isInt({ min: 1, max: 10000 }),
  field('limit').optional().isInt({ min: 1, max: 100 }),
  field('search').optional().isString().isLength({ max: 100 }),
  field('status').optional().isIn(statuses), field('foodType').optional().isIn(foodTypes),
  field('sortBy').optional().isIn(['createdAt', 'expiryDate', 'pickupWindow.startTime', 'title', 'isUrgent', 'distance']),
  field('sortOrder').optional().isIn(['asc', 'desc']),
  field('role').optional().isIn(['donor', 'recipient', 'volunteer', 'admin']),
  ...['isUrgent', 'isActive'].map(key => field(key).optional().isIn(['true', 'false'])),
  ...['dateFrom', 'dateTo'].map(key => field(key).optional().isISO8601()),
  ...['donor', 'recipient', 'volunteer'].map(key => field(key).optional().isMongoId()),
  field('latitude').optional().isFloat({ min: -90, max: 90 }),
  field('longitude').optional().isFloat({ min: -180, max: 180 }),
  ...['west', 'east'].map(key => field(key).optional().isFloat({ min: -180, max: 180 })),
  ...['south', 'north'].map(key => field(key).optional().isFloat({ min: -90, max: 90 })),
  field().custom(value => {
    const keys = ['west', 'east', 'south', 'north'];
    const count = keys.filter(key => value[key] !== undefined).length;
    return (!count || (count === 4 && Number(value.west) < Number(value.east) && Number(value.south) < Number(value.north))) &&
      (value.sortBy !== 'distance' || value.latitude !== undefined);
  }).withMessage('Provide an ordered viewport and coordinates for distance sorting'),
  field('maxDistance').optional().isFloat({ min: 0.1, max: 100 }),
  field().custom(value => (value.latitude === undefined) === (value.longitude === undefined)).withMessage('Provide both latitude and longitude')
];
const listValidation = [singleQueryValues, ...listFilters(query), validate];
const rejectLocationQuery = (req, res, next) => ['latitude', 'longitude', 'west', 'east', 'south', 'north']
  .some(key => Object.hasOwn(req.query, key))
  ? res.status(400).json({ message: 'Send location filters in the body of a POST request' }) : next();
const privateListValidation = [rejectLocationQuery, body().custom(value => value && typeof value === 'object' &&
  !Array.isArray(value) && Object.values(value).every(item => typeof item === 'string' || Number.isFinite(item)))
  .withMessage('Send a JSON object with single-value filters'), ...listFilters(body), validate];
const validId = (req, res, next, id) => /^[a-f\d]{24}$/i.test(id) && mongoose.isValidObjectId(id)
  ? next() : res.status(400).json({ message: 'Invalid ID format' });
module.exports = { validate, listValidation, privateListValidation, rejectLocationQuery, validId, singleQueryValues };
