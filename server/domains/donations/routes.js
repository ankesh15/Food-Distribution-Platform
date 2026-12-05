const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { authenticateToken, optionalAuth, requireDonor, requireRecipient } = require('../../middleware/auth');
const { validId, listValidation, privateListValidation, rejectLocationQuery } = require('../../middleware/validation');
const { upload } = require('../../middleware/upload');
const { HttpError } = require('../../utils/httpError');
const controller = require('./controller');

const uploadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { message: 'Upload limit reached. Try again later.' } });
const parseImage = upload.single('image');

router.param('id', validId);
router.post('/upload', authenticateToken, requireDonor, uploadLimiter, (req, res, next) =>
  parseImage(req, res, error => next(error && new HttpError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'Invalid image upload')))
, controller.storeImage);
router.get('/', rejectLocationQuery, listValidation, controller.list);
router.post('/search', privateListValidation, controller.search);
router.get('/:id', optionalAuth, controller.detail);
router.post('/', authenticateToken, requireDonor, controller.create);
router.put('/:id', authenticateToken, requireDonor, controller.edit);
router.post('/:id/claim', authenticateToken, requireRecipient, controller.action('claim'));
router.post('/:id/pickup', authenticateToken, requireRecipient, controller.action('pickup'));
router.post('/:id/complete', authenticateToken, requireRecipient, controller.action('complete'));
router.post('/:id/cancel', authenticateToken, requireDonor, controller.action('cancel'));
router.delete('/:id', authenticateToken, requireDonor, controller.remove);

module.exports = router;
