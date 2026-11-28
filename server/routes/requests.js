const router = require('express').Router();
const FoodRequest = require('../models/FoodRequest');
const { authenticateToken, requireDonor, requireRecipient } = require('../middleware/auth');
const { validId, handleError, validate, listValidation } = require('../middleware/validation');
const { body, query } = require('express-validator');
const { notify } = require('../services/notificationService');
router.use(authenticateToken);
router.param('id', validId);
router.get('/', listValidation, query('request').optional().isMongoId(), validate, async (req, res, next) => {
  try {
    const { page = 1, request } = req.query;
    const scope = request ? { _id: request } : {};
    const [requests, total] = await Promise.all([FoodRequest.find(scope).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 20).limit(20).populate('recipient committedBy', 'profile.firstName profile.lastName profile.organization profile.phone'), FoodRequest.countDocuments(scope)]);
    const visible = requests.map(record => {
      const item = record.toObject();
      const participant = req.user.role === 'admin' || String(item.recipient?._id) === String(req.user._id) || String(item.committedBy?._id) === String(req.user._id);
      if (!participant) {
        delete item.location;
        for (const key of ['recipient', 'committedBy']) if (item[key]?.profile) delete item[key].profile.phone;
      }
      return item;
    });
    res.json({ requests: visible, totalPages: Math.ceil(total / 20), total });
  } catch (error) { next(error); }
});
router.post('/', requireRecipient, [
  body('title').isString().bail().trim().isLength({ min: 1, max: 100 }),
  body('quantity').isString().bail().trim().isLength({ min: 1, max: 80 }),
  body('location').isString().bail().trim().isLength({ min: 1, max: 200 }),
  body('publicArea').optional().isString().bail().trim().isLength({ max: 100 }),
  body('description').optional().isString().bail().trim().isLength({ max: 500 }),
  body('foodType').optional().isString(), body('urgency').optional().isString(), validate
], async (req, res) => {
  try {
    const fields = ['title', 'description', 'foodType', 'quantity', 'location', 'publicArea', 'urgency'];
    const request = await FoodRequest.create({ ...Object.fromEntries(fields.filter(key => req.body[key] !== undefined).map(key => [key, req.body[key]])), recipient: req.user._id });
    res.status(201).json({ request });
  } catch (error) { handleError(res, error, 'Failed to create request'); }
});
router.post('/:id/commit', requireDonor, async (req, res, next) => {
  try {
    const request = await FoodRequest.findOneAndUpdate({ _id: req.params.id, status: 'open', recipient: { $ne: req.user._id } }, { $set: { status: 'committed', committedBy: req.user._id } }, { new: true });
    if (!request) return res.status(409).json({ message: 'Request is no longer open or belongs to you' });
    await notify(req, [request.recipient, req.user._id], 'Supplies committed', `A donor has committed supplies for “${request.title}”. Coordinate collection before confirming receipt.`, undefined, request._id);
    res.json({ request });
  } catch (error) { next(error); }
});
router.post('/:id/reopen', async (req, res, next) => {
  try {
    const previous = await FoodRequest.findOneAndUpdate(
      { _id: req.params.id, status: 'committed', $or: [{ recipient: req.user._id }, { committedBy: req.user._id }] },
      { $set: { status: 'open' }, $unset: { committedBy: 1 } }
    );
    if (!previous) return res.status(409).json({ message: 'Only a current participant can reopen a committed request' });
    await notify(req, [previous.recipient, previous.committedBy], 'Request reopened', `“${previous.title}” is open for new commitments.`, undefined, previous._id);
    const { committedBy, ...request } = previous.toObject();
    res.json({ request: { ...request, status: 'open' } });
  } catch (error) { next(error); }
});
router.patch('/:id/status', requireRecipient, body('status').isString().bail().isIn(['filled', 'cancelled']), validate, async (req, res, next) => {
  try {
    const request = await FoodRequest.findOneAndUpdate({ _id: req.params.id, recipient: req.user._id, status: { $in: req.body.status === 'filled' ? ['committed'] : ['open', 'committed'] } }, { $set: { status: req.body.status } }, { new: true });
    if (!request) return res.status(409).json({ message: 'Request cannot make this transition or is not yours' });
    await notify(req, [request.recipient, request.committedBy], 'Request updated', `“${request.title}” is now ${request.status}.`, undefined, request._id);
    res.json({ request });
  } catch (error) { next(error); }
});
module.exports = router;
