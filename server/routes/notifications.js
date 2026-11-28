const router = require('express').Router();
const Notification = require('../models/Notification');
const { authenticateToken } = require('../middleware/auth');
const { validId, listValidation } = require('../middleware/validation');
router.use(authenticateToken);
router.param('id', validId);
router.get('/', listValidation, async (req, res, next) => {
  try {
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 100);
    const scope = { user: req.user._id };
    const [notifications, unreadCount, total] = await Promise.all([
      Notification.find(scope).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
      Notification.countDocuments({ ...scope, read: false }),
      Notification.countDocuments(scope)
    ]);
    res.json({ notifications, unreadCount, totalPages: Math.ceil(total / limit), currentPage: page });
  } catch (error) { next(error); }
});
router.patch('/read-all', async (req, res, next) => {
  try { await Notification.updateMany({ user: req.user._id, read: false }, { $set: { read: true } }); res.json({ success: true }); }
  catch (error) { next(error); }
});
router.patch('/:id/read', async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user._id }, { $set: { read: true } }, { new: true });
    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    res.json({ notification });
  } catch (error) { next(error); }
});
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await Notification.deleteOne({ _id: req.params.id, user: req.user._id });
    if (!result.deletedCount) return res.status(404).json({ message: 'Notification not found' });
    res.json({ success: true });
  } catch (error) { next(error); }
});
module.exports = router;
