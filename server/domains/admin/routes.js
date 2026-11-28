const router = require('express').Router();
const { authenticateToken, requireAdmin } = require('../../middleware/auth');
const { listValidation, validId } = require('../../middleware/validation');
const controller = require('./controller');

router.use(authenticateToken, requireAdmin);
router.param('id', validId);

router.get('/stats', controller.stats);
router.get('/jobs/health', controller.jobHealth);
router.get('/users', listValidation, controller.users);
router.get('/users/:id', controller.user);
router.patch('/users/:id/status', controller.updateUserStatus);
router.get('/donations', listValidation, controller.donations);
router.get('/donations/:id', controller.donation);
router.delete('/donations/:id', controller.removeDonation);
router.post('/reminders/inactive-users', controller.inactiveReminders);
router.post('/reminders/pickup', controller.pickupReminders);

module.exports = router;
