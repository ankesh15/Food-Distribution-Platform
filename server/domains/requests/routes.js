const router = require('express').Router();
const { body, query } = require('express-validator');
const { authenticateToken, requireDonor, requireRecipient } = require('../../middleware/auth');
const { validId, validate, listValidation } = require('../../middleware/validation');
const controller = require('./controller');

router.use(authenticateToken);
router.param('id', validId);
router.get('/', listValidation, query('request').optional().isMongoId(), validate, controller.list);
router.post('/', requireRecipient, [
  body('title').isString().bail().trim().isLength({ min: 1, max: 100 }),
  body('quantity').isString().bail().trim().isLength({ min: 1, max: 80 }),
  body('location').isString().bail().trim().isLength({ min: 1, max: 200 }),
  body('publicArea').optional().isString().bail().trim().isLength({ max: 100 }),
  body('description').optional().isString().bail().trim().isLength({ max: 500 }),
  body('foodType').optional().isString(), body('urgency').optional().isString(), validate
], controller.create);
router.post('/:id/commit', requireDonor, controller.change('committed'));
router.post('/:id/reopen', controller.change('open'));
router.patch('/:id/status', requireRecipient, body('status').isString().bail().isIn(['filled', 'cancelled']), validate, controller.change());

module.exports = router;
