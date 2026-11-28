const Notification = require('../../models/Notification');
const { pageInfo } = require('../../utils/query');

async function page(user, page, limit) {
  const scope = { user };
  const [notifications, unreadCount, total] = await Promise.all([
    Notification.find(scope).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).maxTimeMS(3500),
    Notification.countDocuments({ ...scope, read: false }).maxTimeMS(3500),
    Notification.countDocuments(scope).maxTimeMS(3500)
  ]);
  const { currentPage, totalPages } = pageInfo(total, page, limit);
  return { notifications, unreadCount, totalPages, currentPage };
}

const markAllRead = user => Notification.updateMany({ user, read: false }, { $set: { read: true } });
const markRead = (user, _id) => Notification.findOneAndUpdate({ user, _id }, { $set: { read: true } }, { new: true });
const remove = (user, _id) => Notification.deleteOne({ user, _id });

module.exports = { page, markAllRead, markRead, remove };
