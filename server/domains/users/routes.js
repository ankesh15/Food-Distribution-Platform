const router = require('express').Router();
const { body } = require('express-validator');
const { authenticateToken, requireDonor } = require('../../middleware/auth');
const { listValidation, privateListValidation, validate } = require('../../middleware/validation');
const controller = require('./controller');
const { authWork } = require('../../middleware/authWork');

router.get('/profile', authenticateToken, controller.profile);
router.put('/profile', authenticateToken, (req, res, next) => {
  const profile = req.body.profile;
  if (profile !== undefined && (!profile || typeof profile !== 'object' || Array.isArray(profile))) return res.status(400).json({ message: 'Invalid profile' });
  for (const key of ['firstName', 'lastName', 'phone', 'organization', 'address']) {
    if (req.body[key] === undefined && profile?.[key] !== undefined) req.body[key] = profile[key];
  }
  next();
}, [
  body('firstName').optional().isString().trim().isLength({ min: 1, max: 100 }),
  body('lastName').optional().isString().trim().isLength({ max: 100 }),
  ...['organization', 'address'].map(key => body(key).optional().isString().trim().isLength({ max: 200 })),
  body('phone').optional().isString().matches(/^(|[+]?[1-9][\d]{0,15})$/),
  body('preferences').optional().isObject(),
  body('preferences.emailNotifications').optional().isBoolean({ strict: true }),
  body('preferences.smsNotifications').optional().isBoolean({ strict: true }),
  body('preferences.shareNearby').optional().isBoolean({ strict: true }),
  body('preferences.nearbyDonationAlerts').optional().isBoolean({ strict: true }),
  body('preferences.maxDistance').optional().isFloat({ min: 1, max: 100 }), validate
], controller.updateProfile);
router.put('/password', [
  authenticateToken,
  body('currentPassword')
    .isString().bail().isLength({ min: 1, max: 72 }).bail().custom(value => Buffer.byteLength(value, 'utf8') <= 72)
    .withMessage('Current password is required'),
  body('newPassword')
    .isString().bail().isLength({ min: 8, max: 72 }).bail().custom(value => Buffer.byteLength(value, 'utf8') <= 72)
    .withMessage('New password must be 8 to 72 characters')
], authWork(controller.changePassword));
router.get('/donations', authenticateToken, listValidation, controller.donations);
router.get('/claimed-donations', authenticateToken, listValidation, controller.claimedDonations);
router.get('/summary', authenticateToken, controller.summary);
router.get('/pickups', authenticateToken, listValidation, controller.pickups);
router.put('/location', [
  authenticateToken,
  body('latitude')
    .isFloat({ min: -90, max: 90 })
    .withMessage('Invalid latitude'),
  body('longitude')
    .isFloat({ min: -180, max: 180 })
    .withMessage('Invalid longitude')
], controller.updateLocation);
router.get('/nearby-recipients', authenticateToken, requireDonor, (req, res) =>
  res.set('Allow', 'POST').status(405).json({ message: 'Submit nearby recipient searches as a POST request' }));
router.post('/nearby-recipients', authenticateToken, requireDonor, privateListValidation, controller.nearbyRecipients);

module.exports = router;
