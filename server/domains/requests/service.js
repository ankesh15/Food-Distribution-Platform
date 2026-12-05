const FoodRequest = require('../../models/FoodRequest');
const { HttpError } = require('../../utils/httpError');
const { mutateWithInbox } = require('../notifications/delivery');

const fields = ['title', 'description', 'foodType', 'quantity', 'location', 'publicArea', 'urgency', 'expiresAt', 'structuredQuantity', 'requirements'];
const names = 'profile.firstName profile.lastName profile.organization';
const pageSize = 20;

async function list({ page = 1, request }, actor) {
  const scope = request ? { _id: { $eq: request } } : {};
  const [documents, total] = await Promise.all([
    FoodRequest.find(scope).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).maxTimeMS(3500),
    FoodRequest.countDocuments(scope).maxTimeMS(3500)
  ]);
  const records = documents.map(record => record.toObject());
  const privateRecords = [];
  const publicRecords = [];
  for (const item of records) {
    if (actor.role === 'admin' || [item.recipient, item.committedBy].some(id => String(id) === String(actor._id))) {
      privateRecords.push(item);
    } else {
      delete item.location;
      publicRecords.push(item);
    }
  }
  await Promise.all([
    FoodRequest.populate(privateRecords, { path: 'recipient committedBy', select: `${names} profile.phone` }),
    FoodRequest.populate(publicRecords, { path: 'recipient committedBy', select: names })
  ]);
  return { requests: records, totalPages: Math.ceil(total / pageSize), total };
}

async function create(body, actor) {
  if (body.requirements !== undefined) body = { ...body, requirements: require('../matching/demand').validateDemand(body.requirements) };
  return require('../../utils/transaction').atomicWhenSupported(FoodRequest.db, async session => {
    const [record] = await FoodRequest.create([{ ...Object.fromEntries(fields.filter(key => body[key] !== undefined).map(key => [key, body[key]])), recipient: actor._id }], { session });
    await require('../analytics/events').record('request-created', record._id, record.createdAt, { category: record.foodType }, session);
    record.$session(null); return record;
  });
}

function change(id, actor, action, io, requestId) {
  const recipient = actor._id;
  return mutateWithInbox(io, requestId, async session => {
    const scope = { _id: id };
    if (action === 'committed') scope.$or = [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }];
    let updates;
    switch (action) {
      case 'committed':
        Object.assign(scope, { status: 'open', recipient: { $ne: recipient } });
        updates = { $set: { status: action, committedBy: recipient } };
        break;
      case 'open':
        Object.assign(scope, { status: 'committed', $or: [{ recipient }, { committedBy: recipient }] });
        updates = { $set: { status: action }, $unset: { committedBy: 1 } };
        break;
      default:
        Object.assign(scope, { recipient, status: { $in: action === 'filled' ? ['committed'] : ['open', 'committed'] } });
        updates = { $set: { status: action, ...(action === 'filled' ? { fulfilledAt: new Date() } : {}) } };
    }
    // Reopening needs the previous participant so that both people can be notified.
    updates.$inc = { __v: 1 };
    const record = await FoodRequest.findOneAndUpdate(scope, updates, { new: action !== 'open', runValidators: true, session });
    if (!record) throw new HttpError(409, conflicts[action]);
    if (action === 'filled') await require('../analytics/events').record('request-filled', record._id, record.fulfilledAt, { category: record.foodType }, session);
    const { title, message } = notice(action, record.title);
    let result = record;
    if (action === 'open') {
      result = record.toObject();
      delete result.committedBy;
      result.status = 'open';
    }
    return {
      result,
      notification: { users: [record.recipient, record.committedBy], title, message, requestId: record._id }
    };
  });
}

const conflicts = {
  committed: 'Request is no longer open or belongs to you',
  open: 'Only a current participant can reopen a committed request',
  filled: 'Request cannot make this transition or is not yours',
  cancelled: 'Request cannot make this transition or is not yours'
};
function notice(action, title) {
  if (action === 'committed') return {
    title: 'Supplies committed', message: `A donor has committed supplies for “${title}”. Coordinate collection before confirming receipt.`
  };
  if (action === 'open') return { title: 'Request reopened', message: `“${title}” is open for new commitments.` };
  return { title: 'Request updated', message: `“${title}” is now ${action}.` };
}

module.exports = { list, create, change };
