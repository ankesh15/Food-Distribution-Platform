const { createHash } = require('node:crypto');
const { Types } = require('mongoose');
const Incident = require('../../models/Incident');
const Donation = require('../../models/Donation');
const User = require('../../models/User');
const { HttpError } = require('../../utils/httpError');
const { mutateWithInbox } = require('../notifications/delivery');
const { pagination, pageInfo } = require('../../utils/query');
const audit = require('../../services/securityAudit');
const { owns } = require('../donations/lifecycle');
const { text } = require('../organizations/input');
const { types, transitions, dispositions } = require('../../../shared/safety-incidents.json');

function id(value, field) {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) throw new HttpError(400, `Provide a valid ${field}`);
  return new Types.ObjectId(value);
}

async function safetyNotice(donationId, disposition, session) {
  const donation = await Donation.findById(donationId, null, { session }).select('donor claimedBy.recipient');
  if (!donation) return undefined;
  const messages = {
    hold: 'A donation is on hold. Do not hand over or distribute it.',
    release: 'A donation hold was lifted. Review the current collection status in FoodShare.',
    'disposal-required': 'Do not distribute the food. Contact the FoodShare team for disposal instructions.',
    disposed: 'Disposal was recorded. This donation is closed to further collection.'
  };
  return { users: [donation.donor, donation.claimedBy?.recipient], title: 'Donation safety update',
    message: messages[disposition], donationId };
}

async function submit(req, res) {
  const { type, donationId, subjectId } = req.body;
  if (!types.includes(type)) throw new HttpError(400, 'Choose a report type');
  const details = text(req.body.details, 1200, 'report details', true);
  const reporter = req.user._id;
  const donation = donationId == null ? undefined : id(donationId, 'donation');
  const subject = subjectId == null ? undefined : id(subjectId, 'reported account');
  if ((type !== 'abuse' && (!donation || subject)) || (type === 'abuse' && !subject && !donation)) {
    throw new HttpError(400, 'Provide the listing or account required for this report type');
  }
  if (subject && (owns(subject, req.user) || !await User.exists({ _id: subject, isActive: true }))) {
    throw new HttpError(400, 'Choose an eligible reported account');
  }
  const rejection = type === 'donation-rejection';
  const rejectionId = rejection && new Types.ObjectId(createHash('sha256').update(`rejection:${reporter}:${donation}`).digest('hex').slice(0, 24));
  const result = await mutateWithInbox(req.app.get('io'), req.id, async session => {
    if (rejection) {
      const submitted = await Incident.findById(rejectionId, null, { session });
      if (submitted) return { result: { incident: submitted, created: false } };
    }

    if (donation) {
      const target = await Donation.findById(donation, null, { session }).select('donor claimedBy.recipient status +safetyHold +rejectionIncident');
      const claimant = owns(target?.claimedBy?.recipient, req.user);
      const participant = claimant || owns(target?.donor, req.user);
      if (!target || (target.safetyHold && !participant && req.user.role !== 'admin')) throw new HttpError(404, 'Donation not found');
      if (type === 'food-safety' && !participant) throw new HttpError(403, 'Only donation participants can file a food safety complaint');
      if (rejection) {
        if (!claimant || (!target.rejectionIncident && !['claimed', 'picked-up', 'expired'].includes(target.status))) {
          throw new HttpError(409, 'Only the claimant can reject their reserved or collected food');
        }
        const hold = await Donation.updateOne({
          _id: donation, 'claimedBy.recipient': reporter, status: { $in: ['claimed', 'picked-up', 'expired'] },
          safetyHold: { $exists: false }, rejectionIncident: { $exists: false }
        }, {
          $set: { safetyHold: { incident: rejectionId, disposition: 'hold' }, rejectionIncident: rejectionId },
          $inc: { __v: 1, safetyRevision: 1 }
        }, { session });
        if (!hold.matchedCount && !await Donation.exists({ _id: donation, rejectionIncident: rejectionId }).session(session || null)) {
          throw new HttpError(409, 'Donation already has a safety restriction or is no longer rejectable');
        }
      }
    }
    const values = { reporter, donation, subject, type, details };
    if (rejection) {
      const stored = await Incident.updateOne({ _id: rejectionId },
        { $setOnInsert: { ...values, disposition: 'hold', updatedAt: new Date() } },
        { upsert: true, session, timestamps: { createdAt: true, updatedAt: false } });
      const incident = await Incident.findById(rejectionId, null, { session });
      const created = stored.upsertedCount === 1;
      return { result: { incident, created }, notification: created ? await safetyNotice(donation, 'hold', session) : undefined };
    }
    const [incident] = await Incident.create([values], { session });
    return { result: { incident, created: true } };
  });
  if (result.created) audit(req, 'incident_reported', 'success', { target: result.incident._id });
  res.status(result.created ? 201 : 200).json({ incident: result.incident });
}

async function list(req, res, isAdmin) {
  const { page, limit, skip } = pagination(req.query, 20);
  const where = isAdmin ? {} : { reporter: req.user._id };
  if (req.query.status) where.status = req.query.status;
  const finder = Incident.find(where).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit);
  if (isAdmin) finder.select('+pendingAction +investigation');
  const [incidents, count] = await Promise.all([finder, Incident.countDocuments(where)]);
  res.json({ incidents, ...pageInfo(count, page, limit) });
}

function validateAction(record, req) {
  const { status = record.status, disposition = record.disposition } = req.body;
  if (!Object.hasOwn(transitions, status) || !dispositions.includes(disposition)) {
    throw new HttpError(400, 'Choose a valid incident status and disposition');
  }
  if (record.status === 'resolved' || (status !== record.status && !transitions[record.status].includes(status))) {
    throw new HttpError(409, 'Invalid investigation transition');
  }
  if (status === record.status && disposition === record.disposition) throw new HttpError(400, 'Choose a status or disposition change');
  if (disposition !== record.disposition) {
    const allowed = { none: ['hold', 'disposal-required'], hold: ['release', 'disposal-required'],
      'disposal-required': ['disposed'], release: [], disposed: [] };
    if (!record.donation || !allowed[record.disposition].includes(disposition) ||
        !['investigating', 'escalated', 'resolved'].includes(status)) {
      throw new HttpError(409, 'Invalid donation disposition');
    }
  }
  if (status === 'resolved' && ['hold', 'disposal-required'].includes(disposition)) {
    throw new HttpError(409, 'Record the outcome of the donation restriction before resolving');
  }
  const note = text(req.body.note, 600, 'investigation note', status === 'escalated' || disposition !== record.disposition);
  return { status, disposition, note, actor: req.user._id, at: new Date() };
}

async function applyDisposition(record, action, session) {
  const { disposition, commandId, donationRevision } = action;
  if (disposition === record.disposition) return;
  const scope = { _id: record.donation, safetyRevision: donationRevision || { $exists: false } };
  if (disposition === 'release' || disposition === 'disposed') {
    scope['safetyHold.incident'] = record._id;
    scope['safetyHold.disposition'] = { $in: disposition === 'release' ? ['hold'] : ['disposal-required', 'disposed'] };
  } else {
    scope.$or = [{ safetyHold: { $exists: false } }, { 'safetyHold.incident': record._id }];
  }
  const update = { $set: { lastSafetyAction: commandId }, $inc: { __v: 1, safetyRevision: 1 } };
  if (disposition === 'release') update.$unset = { safetyHold: '' };
  else update.$set.safetyHold = { incident: record._id, disposition };
  const result = await Donation.updateOne(scope, update, { session });
  if (result.matchedCount || await Donation.exists({ _id: record.donation, lastSafetyAction: commandId }).session(session || null)) return;
  // A resumed release may find that its hold was already removed. It must never remove another case's hold.
  if (disposition === 'release' && !await Donation.exists({
    _id: record.donation, 'safetyHold.incident': record._id
  }).session(session || null)) return;
  throw new HttpError(409, 'Donation is unavailable or restricted by another incident');
}

async function investigate(req, res) {
  const incident = await mutateWithInbox(req.app.get('io'), req.id, async session => {
    const record = await Incident.findById(req.params.id, null, { session }).select('+pendingAction');
    if (!record) throw new HttpError(404, 'Incident not found');
    if (owns(record.reporter, req.user) || owns(record.subject, req.user)) throw new HttpError(403, 'Another administrator must review this incident');
    const existing = record.pendingAction;
    const action = existing || validateAction(record, req);
    if (existing && (req.body.status !== action.status || req.body.disposition !== action.disposition)) {
      throw new HttpError(409, 'Resume the pending action before making changes');
    }

    if (!existing && action.disposition !== record.disposition) {
      const donation = await Donation.findById(record.donation, null, { session }).select('+safetyRevision');
      if (!donation) throw new HttpError(409, 'Donation is no longer available for review');
      action.donationRevision = donation.safetyRevision || 0;
      action.commandId = new Types.ObjectId();
    }
    let revision = record.__v;
    if (!session && !existing) {
      const locked = await Incident.updateOne({ _id: record._id, __v: revision, pendingAction: { $exists: false } },
        { $set: { pendingAction: action }, $inc: { __v: 1 } });
      if (!locked.matchedCount) throw new HttpError(409, 'Incident changed. Refresh and try again.');
      revision += 1;
    }
    try { await applyDisposition(record, action, session); }
    catch (error) {
      if (!session && error instanceof HttpError) await Incident.updateOne({ _id: record._id, __v: revision },
        { $unset: { pendingAction: '' }, $inc: { __v: 1 } });
      throw error;
    }

    const updated = await Incident.findOneAndUpdate({ _id: record._id, __v: revision }, {
      $set: { status: action.status, disposition: action.disposition }, $unset: { pendingAction: '' },
      $push: { investigation: { $each: [{ status: action.status, disposition: action.disposition, note: action.note, actor: action.actor, at: action.at }], $slice: -50 } }, $inc: { __v: 1 }
    }, { new: true, session }).select('+investigation');
    if (!updated) throw new HttpError(409, 'Incident changed. Refresh and try again.');
    const notification = action.disposition !== record.disposition
      ? await safetyNotice(record.donation, action.disposition, session) : undefined;
    return { result: updated, notification };
  });
  audit(req, 'incident_review', 'success', { target: incident._id });
  res.json({ incident });
}

const ownReports = (req, res) => list(req, res, false);
const investigationQueue = (req, res) => list(req, res, true);
module.exports = { submit, ownReports, investigationQueue, investigate, statuses: Object.keys(transitions) };
