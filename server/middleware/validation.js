const { query, validationResult } = require('express-validator');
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
const listValidation = [
  singleQueryValues,
  query('page').optional().isInt({ min: 1, max: 10000 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('search').optional().isString().isLength({ max: 100 }),
  query('status').optional().isIn(statuses), query('foodType').optional().isIn(foodTypes),
  query('sortBy').optional().isIn(['createdAt', 'expiryDate', 'pickupWindow.startTime', 'title', 'isUrgent', 'distance']),
  query('sortOrder').optional().isIn(['asc', 'desc']),
  query('role').optional().isIn(['donor', 'recipient', 'volunteer', 'admin']),
  ...['isUrgent', 'isActive'].map(key => query(key).optional().isIn(['true', 'false'])),
  ...['dateFrom', 'dateTo'].map(key => query(key).optional().isISO8601()),
  ...['donor', 'recipient', 'volunteer'].map(key => query(key).optional().isMongoId()),
  query('latitude').optional().isFloat({ min: -90, max: 90 }),
  query('longitude').optional().isFloat({ min: -180, max: 180 }),
  ...['west', 'east'].map(key => query(key).optional().isFloat({ min: -180, max: 180 })),
  ...['south', 'north'].map(key => query(key).optional().isFloat({ min: -90, max: 90 })),
  query().custom(value => {
    const keys = ['west', 'east', 'south', 'north'];
    const count = keys.filter(key => value[key] !== undefined).length;
    return (!count || (count === 4 && Number(value.west) < Number(value.east) && Number(value.south) < Number(value.north))) &&
      (value.sortBy !== 'distance' || value.latitude !== undefined);
  }).withMessage('Provide an ordered viewport and coordinates for distance sorting'),
  query('maxDistance').optional().isFloat({ min: 0.1, max: 100 }),
  query().custom(value => (value.latitude === undefined) === (value.longitude === undefined)).withMessage('Provide both latitude and longitude'),
  validate
];
const validId = (req, res, next, id) => /^[a-f\d]{24}$/i.test(id) && mongoose.isValidObjectId(id)
  ? next() : res.status(400).json({ message: 'Invalid ID format' });
module.exports = { validate, listValidation, validId, singleQueryValues };
