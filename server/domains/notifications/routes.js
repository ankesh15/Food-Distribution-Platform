const router = require('express').Router();
const { authenticateToken } = require('../../middleware/auth');
const { validId, listValidation } = require('../../middleware/validation');
const controller = require('./controller');

router.use(authenticateToken);
router.param('id', validId);
router.get('/', listValidation, controller.list);
router.patch('/read-all', controller.markAllRead);
router.patch('/:id/read', controller.markRead);
router.delete('/:id', controller.remove);

module.exports = router;
