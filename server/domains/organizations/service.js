const Document = require('../../models/VerificationDocument');
const audit = require('../../services/securityAudit');
const Organization = require('../../models/Organization');
const { HttpError } = require('../../utils/httpError');
const { pagination, pageInfo } = require('../../utils/query');
const { profile, text } = require('./input');

const transitions = {
  pending: ['under-review'], 'under-review': ['verified', 'rejected'],
  verified: ['under-review'], rejected: ['under-review']
};

function present(organization, admin = false) {
  if (!organization) return null;
  const result = organization.toObject();
  delete result.__v;
  if (!admin && result.review) delete result.review.reviewer;
  result.documents = result.documents.filter(document => document.expiresAt > new Date());
  return result;
}

async function updateProfile(req, res) {
  const owner = req.user._id;
  const values = profile(req.body, req.user.role);
  const existing = await Organization.findOne({ owner });
  let updated;
  if (!existing) {
    try { updated = await Organization.create({ ...values, owner }); }
    catch (error) {
      if (error.code === 11000) throw new HttpError(409, 'Profile was already created. Refresh and try again.');
      throw error;
    }
  } else {
    if (existing.status === 'under-review') throw new HttpError(409, 'Profile is currently under review');
    existing.set({ registration: undefined, serviceArea: undefined, representatives: [], receiving: undefined, ...values });
    // Evidence needs to be resubmitted when the identity or registration it supports changes.
    if (['type', 'name', 'registration', 'representatives'].some(field => existing.isModified(field))) existing.documents = [];
    existing.status = 'pending';
    existing.review = undefined;
    updated = await existing.save();
  }
  res.json({ organization: present(updated) });
}

async function myProfile(req, res) {
  res.json({ organization: present(await Organization.findOne({ owner: req.user._id })) });
}

async function queue(req, res) {
  const { page, limit, skip } = pagination(req.query, 20);
  const filter = req.query.status ? { status: req.query.status } : {};
  const [organizations, count] = await Promise.all([
    Organization.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit),
    Organization.countDocuments(filter)
  ]);
  res.json({ organizations: organizations.map(record => present(record, true)), ...pageInfo(count, page, limit) });
}

async function review(req, res) {
  const { id } = req.params;
  const { status } = req.body;
  const record = await Organization.findById(id).select('+history');
  if (!record) throw new HttpError(404, 'Verification profile not found');
  if (String(record.owner) === String(req.user._id)) throw new HttpError(403, 'You cannot review your own profile');
  if (!transitions[record.status].includes(status)) throw new HttpError(409, 'Invalid verification transition');
  const reason = text(req.body.reason, 500, 'review note', status === 'rejected' || record.status === 'verified');
  const now = new Date();
  if (status === 'verified' || (record.status === 'pending' && status === 'under-review')) {
    const required = ['individual-donor', 'individual-volunteer'].includes(record.type) ? ['identity'] : ['registration', 'authorization'];
    const references = record.documents.filter(doc => required.includes(doc.slot) && doc.expiresAt > now);
    const liveDocuments = await Document.find({
      _id: { $in: references.map(doc => doc.documentId) },
      organization: record._id, expiresAt: { $gt: now }
    }).select('slot');
    if (!required.every(slot => liveDocuments.some(doc => doc.slot === slot))) {
      throw new HttpError(409, 'Current evidence is required for verification');
    }
  }
  const updated = await Organization.findOneAndUpdate({
    _id: id, owner: { $ne: req.user._id }, status: record.status, __v: record.__v
  }, {
    $set: { status, review: { reviewer: req.user._id, reviewedAt: now, reason } },
    $inc: { __v: 1 }, $push: { history: { $each: [{ status, actor: req.user._id, at: now, reason }], $slice: -50 } }
  }, { new: true, runValidators: true });
  if (!updated) throw new HttpError(409, 'Profile changed. Refresh and try again.');
  audit(req, 'verification_review', 'success', { target: id });
  res.json({ organization: present(updated, true) });
}

module.exports = { present, myProfile, updateProfile, queue, review, statuses: Object.keys(transitions) };
