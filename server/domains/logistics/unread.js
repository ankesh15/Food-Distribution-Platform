const Message = require("../../models/DeliveryMessage");
const { participant } = require("./access");
async function unreadCounts(records, actor) {
  const conversations = records.filter(
    (record) => record.volunteer && participant(record, actor),
  );
  if (!conversations.length) return new Map();
  const rows = await Message.aggregate([
    {
      $match: {
        unreadFor: actor._id,
        $or: conversations.map((record) => ({
          delivery: record._id,
          thread: record.thread,
        })),
      },
    },
    {
      $group: {
        _id: { delivery: "$delivery", thread: "$thread" },
        count: { $sum: 1 },
      },
    },
  ]).option({ maxTimeMS: 3500 });
  return new Map(
    rows.map((row) => [`${row._id.delivery}/${row._id.thread}`, row.count]),
  );
}
module.exports = { unreadCounts };
