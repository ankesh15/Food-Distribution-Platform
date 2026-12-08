const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { authenticateToken } = require('../../middleware/auth');
const { validId } = require('../../middleware/validation');
const service = require('./service');
const documents = require('./documents');

const uploadLimit = rateLimit({ windowMs: 15 * 60_000, max: 12, standardHeaders: true, legacyHeaders: false,
  message: { message: 'Too many verification uploads. Try again later.' } });

router.use(authenticateToken);
router.param('id', validId);
router.param('documentId', validId);
router.get('/me', service.myProfile);
router.put('/me', service.updateProfile);
router.post('/me/documents/:slot', uploadLimit, documents.decode, documents.save);
router.get('/:id/documents/:documentId', documents.download);

module.exports = router;
