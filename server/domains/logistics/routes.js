const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { query } = require('express-validator');
const { authenticateToken, requireRole, requireRecipient } = require('../../middleware/auth');
const { validId, validate, singleQueryValues } = require('../../middleware/validation');
const { pagination, pageInfo } = require('../../utils/query');
const Delivery = require('../../models/Delivery');
const Event = require('../../models/DeliveryEvent');
const Message = require('../../models/DeliveryMessage');
const Donation = require('../../models/Donation');
const { statuses, active } = require('../../../shared/logistics.json');
const { find, participant, operational, present } = require('./access');
const volunteers = require('./volunteers');
const workflow = require('./workflow');
const tracking = require('./tracking');
const messages = require('./messages');

const requireVolunteer = requireRole(['volunteer']);
const listValidation = [singleQueryValues, query('page').optional().isInt({ min: 1, max: 1000 }),
  query('limit').optional().isInt({ min: 1, max: 30 }), query('status').optional().isIn(statuses), validate];
const limited = limit => rateLimit({ windowMs: 60_000, max: limit, keyGenerator: req => String(req.user._id), standardHeaders: true, legacyHeaders: false,
  message: { message: 'Please wait before trying again' } });

router.use(authenticateToken);
router.param('id', validId);

router.get('/volunteer/profile', requireVolunteer, volunteers.myProfile);
router.put('/volunteer/profile', requireVolunteer, volunteers.saveProfile);
router.get('/recommendations', requireVolunteer, ...listValidation, volunteers.recommendations);

router.get('/', ...listValidation, async (req, res) => {
  const actor = req.user;
  const { page, limit, skip } = pagination(req.query, 15);
  const filter = actor.role === 'admin' ? {} : { $or: [{ donor: actor._id }, { recipient: actor._id }, { volunteer: actor._id }] };
  if (req.query.status) filter.status = req.query.status;
  const [records, total] = await Promise.all([
    Delivery.find(filter).sort({ updatedAt: -1, _id: -1 }).limit(limit).skip(skip).maxTimeMS(3500),
    Delivery.countDocuments(filter).maxTimeMS(3500)
  ]);
  const deliveries = await Promise.all(records.map(async record => ({
    ...present(record, actor),
    unread: record.volunteer && participant(record, actor) ?
      await Message.countDocuments({ delivery: record._id, thread: record.thread, unreadFor: actor._id }) : 0
  })));
  res.json({ deliveries, ...pageInfo(total, page, limit) });
});

router.post('/', requireRecipient, limited(12), workflow.create);
router.get('/:id', async (req, res) => {
  const delivery = await find(req.params.id, req.user, { fields: '+pickup +dropoff +consent', admin: true });
  const [events, work, donation] = await Promise.all([
    Event.find({ delivery: delivery._id, ...(req.user.role === 'volunteer' ? { thread: delivery.thread } : {}) }).sort({ at: -1, _id: -1 }).limit(50).select('-__v').lean(),
    participant(delivery, req.user) && operational(delivery),
    Donation.findById(delivery.donation).select('status +safetyHold').lean()
  ]);
  res.json({ delivery: present(delivery, req.user, work), events,
    restricted: Boolean(donation?.safetyHold) || (active.includes(delivery.status) && !work && participant(delivery, req.user)) });
});
router.post('/:id/actions/decline', requireVolunteer, limited(30), workflow.declineTask);
router.post('/:id/actions/:action', limited(60), workflow.action);
router.post('/:id/proof/:kind', limited(30), workflow.makeProof);

router.put('/:id/tracking/consent', requireVolunteer, limited(20), tracking.consent);
router.put('/:id/tracking', requireVolunteer, limited(30), tracking.update);
router.get('/:id/tracking', tracking.current);
router.get('/:id/plan', limited(15), require('../matching/plan').plan);
router.get('/:id/route', limited(15), tracking.route);

router.get('/:id/messages', singleQueryValues, query('before').optional().isInt({ min: 1, max: Number.MAX_SAFE_INTEGER }), validate, messages.list);
router.post('/:id/messages', limited(30), messages.post);
router.post('/:id/messages/read', limited(45), messages.read);
router.post('/:id/messages/:messageId/report', limited(12), messages.report);

module.exports = router;
