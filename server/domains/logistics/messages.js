const Delivery = require('../../models/Delivery');
const Message = require('../../models/DeliveryMessage');
const Incident = require('../../models/Incident');
const { HttpError } = require('../../utils/httpError');
const { atomicWhenSupported } = require('../../utils/transaction');
const audit = require('../../services/securityAudit');
const { owns } = require('../donations/lifecycle');
const { active } = require('../../../shared/logistics.json');
const { validId, text } = require('./input');
const { find, operational, requireTransaction, notify } = require('./access');

function scope(delivery) {
  if (!delivery.volunteer) throw new HttpError(409, 'The conversation starts after volunteer assignment');
  return { delivery: delivery._id, thread: delivery.thread };
}

function safe(message) {
  const { _id, sequence, sender, body, createdAt } = message;
  return { _id, sequence, sender, body, createdAt };
}

async function list(req, res) {
  const delivery = await find(req.params.id, req.user);
  const where = scope(delivery);
  const filter = req.query.before ? { ...where, sequence: { $lt: Number(req.query.before) } } : where;
  const [messages, unread] = await Promise.all([
    Message.find(filter).sort({ sequence: -1 }).limit(31),
    Message.countDocuments({ ...where, unreadFor: req.user._id })
  ]);
  await checkThread(delivery, req.user);
  res.json({ messages: messages.slice(0, 30).reverse().map(safe), unread,
    nextBefore: messages.length > 30 ? messages[29].sequence : null });
}

async function checkThread(delivery, actor) {
  const current = await find(delivery._id, actor);
  if (current.thread !== delivery.thread) throw new HttpError(409, 'The conversation changed with reassignment');
}

async function post(req, res) {
  const body = text(req.body.body, 1200, 'message', true);
  await requireTransaction(Delivery.db);
  const { delivery, message } = await atomicWhenSupported(Delivery.db, async session => {
    const delivery = await find(req.params.id, req.user, { session });
    const where = scope(delivery);
    if (!active.includes(delivery.status) || !await operational(delivery, session)) {
      throw new HttpError(409, 'This delivery conversation is read-only');
    }
    const updated = await Delivery.findOneAndUpdate({ _id: delivery._id, thread: delivery.thread },
      { $inc: { messageSequence: 1 } }, { session, new: true, timestamps: false }).select('+messageSequence');
    const unreadFor = [delivery.donor, delivery.recipient, delivery.volunteer].filter(id => !owns(id, req.user));
    const [message] = await Message.create([{ ...where, body, sender: req.user._id, sequence: updated.messageSequence, unreadFor }], { session });
    return { delivery, message };
  });
  notify(req.app.get('io'), delivery, 'delivery-message-changed');
  res.status(201).json({ message: safe(message) });
}

async function read(req, res) {
  const { through } = req.body;
  if (!Number.isSafeInteger(through) || through < 1) throw new HttpError(400, 'Choose the latest message you read');
  await requireTransaction(Delivery.db);
  const delivery = await atomicWhenSupported(Delivery.db, async session => {
    const delivery = await find(req.params.id, req.user, { session, fields: '+messageSequence' });
    const where = scope(delivery);
    if (through > delivery.messageSequence) throw new HttpError(400, 'This message position does not exist');
    await Delivery.updateOne({ _id: delivery._id, thread: delivery.thread }, { $inc: { __v: 1 } }, { session, timestamps: false });
    await Message.updateMany({ ...where, unreadFor: req.user._id, sequence: { $lte: through } },
      { $pull: { unreadFor: req.user._id } }, { session });
    return delivery;
  });
  notify(req.app.get('io'), delivery, 'delivery-message-changed', [req.user._id]);
  res.status(204).end();
}

async function report(req, res) {
  const { messageId } = req.params;
  if (!validId(messageId)) throw new HttpError(400, 'Choose a valid message');
  const details = text(req.body.details, 1200, 'report details', true);
  await requireTransaction(Delivery.db);
  const result = await atomicWhenSupported(Delivery.db, async session => {
    const delivery = await find(req.params.id, req.user, { session });
    const where = scope(delivery);
    const message = await Message.findOne({ _id: messageId, ...where }, null, { session });
    if (!message || owns(message.sender, req.user)) throw new HttpError(404, 'Reportable message not found');
    await Delivery.updateOne({ _id: delivery._id, thread: delivery.thread }, { $inc: { __v: 1 } }, { session, timestamps: false });
    const filter = { reporter: req.user._id, deliveryMessage: message._id };
    return Incident.findOneAndUpdate(filter, { $setOnInsert: {
      ...filter, type: 'abuse', reportedDelivery: delivery._id, subject: message.sender, details
    } }, { session, new: true, upsert: true, runValidators: true });
  });
  audit(req, 'delivery_message_reported', 'success', { target: result._id });
  res.json({ incidentId: result._id });
}

async function reportedMessage(req, res) {
  const incident = await Incident.findById(req.params.id).select('deliveryMessage reportedDelivery subject reporter');
  if (!incident?.deliveryMessage || owns(incident.reporter, req.user) || owns(incident.subject, req.user)) {
    throw new HttpError(404, 'Reported message not found');
  }
  const message = await Message.findOne({ _id: incident.deliveryMessage, delivery: incident.reportedDelivery });
  if (!message) throw new HttpError(404, 'Reported message not found');
  audit(req, 'reported_delivery_message_read', 'success', { target: incident._id });
  res.json({ message: safe(message) });
}

module.exports = { list, post, read, report, reportedMessage };
