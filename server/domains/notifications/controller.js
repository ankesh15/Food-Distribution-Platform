const repository = require('./repository');
const { HttpError } = require('../../utils/httpError');

async function list(req, res) {
  const { page = 1, limit = 100 } = req.query;
  res.json(await repository.page(req.user._id, Number(page), Number(limit)));
}
async function markAllRead(req, res) {
  await repository.markAllRead(req.user._id);
  res.json({ success: true });
}
async function markRead(req, res) {
  const notification = await repository.markRead(req.user._id, req.params.id);
  if (!notification) throw new HttpError(404, 'Notification not found');
  res.json({ notification });
}
async function remove(req, res) {
  const result = await repository.remove(req.user._id, req.params.id);
  if (!result.deletedCount) throw new HttpError(404, 'Notification not found');
  res.json({ success: true });
}

module.exports = { list, markAllRead, markRead, remove };
