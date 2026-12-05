const multer = require('multer');
const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const sharp = require('sharp');
const UploadAsset = require('../models/UploadAsset');
const { HttpError } = require('../utils/httpError');

const uploadDir = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
const maxBytes = 5 * 1024 * 1024;
const allowed = { 'image/jpeg': ['jpeg', 'jpg'], 'image/png': ['png', 'png'], 'image/webp': ['webp', 'webp'], 'image/gif': ['gif', 'gif'] };
const filenamePattern = /^donation-[a-f\d-]{1,90}\.(png|jpg|webp|gif)$/;
const invalid = message => new HttpError(400, message);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes, files: 1, fields: 0, parts: 1 },
  fileFilter: (req, file, callback) => callback(null, Object.hasOwn(allowed, file.mimetype))
});

async function saveImage(file, owner) {
  const format = allowed[file.mimetype];
  if (!format || file.buffer.length > maxBytes) throw invalid('Invalid image type or size');
  let data;
  try {
    const image = sharp(file.buffer, { animated: true, limitInputPixels: 16000000, failOn: 'error' });
    const info = await image.metadata();
    if (info.format !== format[0] || (info.pages || 1) > 24) throw invalid('Invalid image format or frame count');
    data = await image.rotate().toFormat(format[0]).timeout({ seconds: 5 }).toBuffer();
    if (data.length > maxBytes) throw invalid('Processed image exceeds the size limit');
  } catch (error) {
    if (error.status === 400) throw error;
    throw invalid('Image cannot be decoded safely');
  }
  const filename = `donation-${randomUUID()}.${format[1]}`;
  const destination = path.join(uploadDir, filename);
  await fs.mkdir(uploadDir, { recursive: true });
  await fs.writeFile(destination, data, { flag: 'wx', mode: 0o600 });
  try { await UploadAsset.create({ filename, owner }); }
  catch (error) {
    await fs.unlink(destination).catch(() => {});
    throw error;
  }
  return `/uploads/${filename}`;
}

async function validateImages(images, owner, existing = []) {
  const current = new Set(existing.filter(Boolean).map(image => image.url));
  const urls = (images || []).map(image => image?.url);
  let owned = [];
  for (const url of urls) {
    if (typeof url !== 'string' || !url.startsWith('/uploads/') || !filenamePattern.test(url.slice(9))) {
      throw invalid('Attach an image uploaded to FoodShare');
    }
    if (!current.has(url)) owned.push(url.slice(9));
  }
  owned = [...new Set(owned)];
  if (owned.length) {
    // Touch assets before attaching. A cleanup claim and a new attachment cannot both win.
    const result = await UploadAsset.updateMany({
      filename: { $in: owned }, owner, cleanupStartedAt: { $exists: false }
    }, { $set: { lastUsedAt: new Date() } });
    if (result.matchedCount !== owned.length) throw invalid('One or more image uploads are unavailable');
  }
}
module.exports = { upload, uploadDir, filenamePattern, saveImage, validateImages };
