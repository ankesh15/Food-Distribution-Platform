const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const multer = require('multer');
const sharp = require('sharp');
const Organization = require('../../models/Organization');
const Document = require('../../models/VerificationDocument');
const { documentSlots } = require('../../../shared/food-safety.json');
const { HttpError } = require('../../utils/httpError');
const { foodSafetyPolicy, verificationDocumentKey } = require('../../config/foodSafety');
const audit = require('../../services/securityAudit');
const { present } = require('./service');

const maxBytes = 2 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1, parts: 2 } }).single('document');
const mimeTypes = { jpeg: 'image/jpeg', png: 'image/png' };

const documentContext = document => Buffer.from(`${document.organization}/${document._id}/${document.slot}`);
function seal(document, bytes, key) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(documentContext(document));
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
}

function open(document) {
  const stored = Buffer.from(document.bytes);
  if (!document.encrypted) return stored;
  const key = verificationDocumentKey();
  if (!key) throw new Error('Verification decryption key unavailable');
  const decipher = createDecipheriv('aes-256-gcm', key, stored.subarray(0, 12));
  decipher.setAAD(documentContext(document));
  decipher.setAuthTag(stored.subarray(12, 28));
  return Buffer.concat([decipher.update(stored.subarray(28)), decipher.final()]);
}

function decode(req, res, next) {
  if (!documentSlots.includes(req.params.slot)) return next(new HttpError(400, 'Invalid document slot'));
  upload(req, res, error => next(error && new HttpError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'Invalid document upload')));
}

async function save(req, res) {
  const record = await Organization.findOne({ owner: req.user._id });
  if (!record) throw new HttpError(404, 'Create a verification profile before uploading');
  if (record.status !== 'pending') throw new HttpError(409, 'Documents can only be changed on pending profiles');
  const { slot } = req.params;
  if ((['individual-donor', 'individual-volunteer'].includes(record.type)) !== (slot === 'identity')) throw new HttpError(400, 'Document does not match this profile type');

  let bytes;
  const file = req.file;
  if (!file || !Object.values(mimeTypes).includes(file.mimetype)) throw new HttpError(400, 'Choose a JPEG or PNG document');
  try {
    const image = sharp(file.buffer, { limitInputPixels: 9_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    if (mimeTypes[metadata.format] !== file.mimetype || (metadata.pages ?? 1) > 1) throw new Error('Invalid image format');
    bytes = await image.rotate().jpeg({ quality: 85 }).toBuffer();
  } catch { throw new HttpError(400, 'Choose a valid JPEG or PNG document'); }
  if (bytes.length > maxBytes) throw new HttpError(413, 'Document is too large after processing');

  const expiresAt = new Date(Date.now() + foodSafetyPolicy().documentRetentionDays * 86_400_000);
  const key = verificationDocumentKey();
  const document = new Document({ organization: record._id, slot, expiresAt, encrypted: Boolean(key) });
  document.bytes = key ? seal(document, bytes, key) : bytes;
  await document.save();
  const documents = record.documents.filter(item => item.slot !== slot && item.expiresAt > new Date());
  documents.push({ documentId: document._id, slot, expiresAt });
  const updated = await Organization.findOneAndUpdate({
    _id: record._id, owner: req.user._id, status: 'pending', __v: record.__v
  }, { $set: { documents }, $inc: { __v: 1 } }, { new: true });
  if (!updated) throw new HttpError(409, 'Profile changed. Refresh and upload again.');
  audit(req, 'verification_document_uploaded', 'success', { target: updated._id });
  res.status(201).json({ organization: present(updated) });
}

async function download(req, res) {
  const organization = await Organization.findOne({
    _id: req.params.id,
    ...(req.user.role === 'admin' ? {} : { owner: req.user._id }),
    documents: { $elemMatch: { documentId: req.params.documentId, expiresAt: { $gt: new Date() } } }
  }).select('_id');
  const document = organization && await Document.findOne({
    _id: req.params.documentId, organization: organization._id, expiresAt: { $gt: new Date() }
  }).select('+bytes +encrypted');
  if (!document) throw new HttpError(404, 'Verification document not found');
  const bytes = open(document);
  audit(req, 'verification_document_downloaded', 'success', { target: organization._id });
  res.set({ 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff' });
  res.attachment('verification-document.jpg').send(bytes);
}

module.exports = { decode, save, download };
