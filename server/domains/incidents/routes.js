const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { query } = require('express-validator');
const { authenticateToken } = require('../../middleware/auth');
const { validate, singleQueryValues } = require('../../middleware/validation');
const service = require('./service');

const filters = [singleQueryValues, query('page').optional().isInt({ min: 1, max: 10000 }),
  query('limit').optional().isInt({ min: 1, max: 50 }),
  query('status').optional().isString().isIn(service.statuses), validate];
const reports = rateLimit({ windowMs: 15 * 60_000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { message: 'Too many reports. Try again later.' } });
router.use(authenticateToken);
router.get('/', ...filters, service.ownReports);
router.post('/', reports, service.submit);

module.exports = { router, filters };
