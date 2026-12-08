const router = require('express').Router();
const { authenticateToken, requireAdmin } = require('../../middleware/auth');
const { listValidation, validId, validate, singleQueryValues } = require('../../middleware/validation');
const { query } = require('express-validator');
const organizations = require('../organizations/service');
const incidents = require('../incidents/service');
const { filters: incidentFilters } = require('../incidents/routes');
const controller = require('./controller');

router.use(authenticateToken, requireAdmin);
router.param('id', validId);

const page = [singleQueryValues, query('page').optional().isInt({ min: 1, max: 10000 }),
  query('limit').optional().isInt({ min: 1, max: 50 })];

router.get('/incidents', ...incidentFilters, incidents.investigationQueue);
router.get('/incidents/:id/reported-message', require('../logistics/messages').reportedMessage);
router.patch('/incidents/:id', incidents.investigate);
router.get('/organizations', ...page, query('status').optional().isString().isIn(organizations.statuses), validate, organizations.queue);
router.patch('/organizations/:id', organizations.review);
router.get('/matching-config', (req, res) => res.json({ weights: require('../matching/scoring').weights() }));
router.get('/stats', controller.stats);
router.get('/jobs/health', controller.jobHealth);
router.get('/operations', async (req, res) => res.json({
  runtime: require('../../utils/metrics').snapshot(),
  worker: req.app.get('backgroundWorker').snapshot(),
  queue: await require('../../jobs/queue').health(),
  activeSockets: req.app.get('io').engine.clientsCount || 0,
  accountWork: require('../../middleware/authWork').snapshot()
}));
router.get('/users', listValidation, controller.users);
router.get('/users/:id', controller.user);
router.patch('/users/:id/status', controller.updateUserStatus);
router.get('/donations', listValidation, controller.donations);
router.get('/donations/:id', controller.donation);
router.delete('/donations/:id', controller.removeDonation);
router.post('/reminders/inactive-users', controller.inactiveReminders);
router.post('/reminders/pickup', controller.pickupReminders);

module.exports = router;
