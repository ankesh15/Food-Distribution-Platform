const router = require('express').Router();
const { body, query } = require('express-validator');
const rateLimit = require('express-rate-limit');
const { authenticateToken, requireRecipient, requireDonor } = require('../../middleware/auth');
const { validate, validId, singleQueryValues } = require('../../middleware/validation');
const Preferences = require('../../models/MatchingPreferences');
const { validPoint } = require('../logistics/input');
const { HttpError } = require('../../utils/httpError');
const safety = require('../../../shared/food-safety.json');
const service = require('./service');
router.use(authenticateToken);
router.get('/allocations/:id', requireDonor, (req, res, next) => validId(req, res, next, req.params.id),
  rateLimit({ windowMs: 60_000, max: 5, keyGenerator: req => String(req.user._id), standardHeaders: true, legacyHeaders: false }),
  require('./allocation').suggestions);
router.use(requireRecipient);
router.param('id', validId);
router.use(rateLimit({ windowMs: 60_000, max: 12, keyGenerator: req => String(req.user._id),
  standardHeaders: true, legacyHeaders: false }));
router.get('/preferences', async (req, res) => res.json({ preferences: await Preferences.findOne({ owner: req.user._id }) }));
router.put('/preferences', [
  body('allocationConsent').optional().isBoolean({ strict: true }),
  body('origin').custom(validPoint),
  body('radiusMiles').isFloat({ min: 1, max: 100 }),
  body('maxTravelMinutes').isInt({ min: 1, max: 240 }),
  body('handlingMinutes').isInt({ min: 1, max: 60 }),
  body('capacity.amount').isFloat({ min: 0.1, max: 100000 }),
  body('capacity.unit').isIn(safety.units),
  body('vegetarianOnly').isBoolean({ strict: true }), body('routeConsent').isBoolean({ strict: true }), validate
], async (req, res) => {
  const values = Object.fromEntries(['origin', 'radiusMiles', 'maxTravelMinutes', 'handlingMinutes',
    'vegetarianOnly', 'routeConsent', 'allocationConsent'].map(key => [key, req.body[key]]));
  if (values.origin.some(value => typeof value !== 'number') || typeof req.body.capacity.amount !== 'number') {
    throw new HttpError(400, 'Coordinates and quantity must be numeric');
  }
  values.capacity = { amount: req.body.capacity.amount, unit: req.body.capacity.unit };
  for (const [key, choices] of [['storage', safety.storage], ['categories', safety.categories],
    ['excludedAllergens', safety.allergens.filter(value => value !== 'none')]]) {
    const items = req.body[key];
    if (!Array.isArray(items) || items.length > choices.length || items.some(value => !choices.includes(value)) ||
        new Set(items).size !== items.length || (key === 'storage' && !items.length)) throw new HttpError(400, 'Choose valid receiving requirements');
    values[key] = items;
  }
  const preferences = await Preferences.findOneAndUpdate({ owner: req.user._id }, { $set: values, $inc: { __v: 1 } },
    { new: true, upsert: true, runValidators: true });
  res.json({ preferences });
});
router.get('/', singleQueryValues, query('requestId').optional().isMongoId(), validate,
  async (req, res) => res.json(await service.recommendations(req.user, req.query)));
router.post('/:id/claim', body('requestId').optional().isMongoId(), validate, async (req, res) => {
  const donation = await service.claim(req.params.id, req.user, req.app.get('io'), req.id, req.body.requestId);
  res.json({ donation });
});
module.exports = router;
