const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const Donation = require('../models/Donation');
const Notification = require('../models/Notification');
const UploadAsset = require('../models/UploadAsset');
const { uploadDir } = require('../middleware/upload');
const { retentionMs } = require('../models/notificationRetention');

const day = 24 * 60 * 60_000;
const assetGrace = 7 * day;
const batchSize = 200;
const managedFilename = /^donation-[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}\.(png|jpg|webp|gif)$/;

async function purgeNotifications(now) {
  const createdAt = { $lt: new Date(+now - retentionMs) };
  const ids = await Notification.find({ createdAt }).limit(batchSize).select('_id').lean();
  if (ids.length) await Notification.deleteMany({ createdAt, _id: { $in: ids.map(item => item._id) } });
}

async function removeFile(filename, cutoff) {
  const target = path.join(uploadDir, filename);
  try {
    const stat = await fs.lstat(target);
    if (!stat.isFile() || stat.mtime >= cutoff) return false;
    await fs.unlink(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return true;
}

async function cleanupAssets(now) {
  const cutoff = new Date(+now - assetGrace);
  const lockExpired = new Date(+now - 15 * 60_000);
  const eligible = {
    filename: managedFilename, createdAt: { $lt: cutoff },
    $and: [
      { $or: [{ lastUsedAt: { $exists: false } }, { lastUsedAt: { $lt: cutoff } }] },
      { $or: [{ cleanupStartedAt: { $exists: false } }, { cleanupStartedAt: { $lte: lockExpired } }] }
    ]
  };
  const candidates = await UploadAsset.find(eligible).sort({ createdAt: 1 }).limit(batchSize).select('_id').lean();
  for (const candidate of candidates) {
    const token = randomUUID();
    const claim = await UploadAsset.findOneAndUpdate({ ...eligible, _id: candidate._id },
      { $set: { cleanupStartedAt: now, cleanupToken: token } }, { new: true }).lean();
    if (!claim) continue;
    const owned = { _id: claim._id, cleanupToken: token };
    const referenced = await Donation.exists({ 'images.url': `/uploads/${claim.filename}` });
    if (!referenced && await removeFile(claim.filename, cutoff)) {
      await UploadAsset.deleteOne(owned);
    } else {
      await UploadAsset.updateOne(owned, {
        $set: { lastUsedAt: now }, $unset: { cleanupStartedAt: 1, cleanupToken: 1 }
      });
    }
  }
  // Handle crashes after writing a generated file and before inserting its metadata.
  let directory;
  try { directory = await fs.opendir(uploadDir); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  let removed = 0;
  for await (const entry of directory) {
    if (removed >= batchSize) break;
    if (!entry.isFile() || !managedFilename.test(entry.name)) continue;
    const stat = await fs.lstat(path.join(uploadDir, entry.name)).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!stat?.isFile() || stat.mtime >= cutoff) continue;
    if (await UploadAsset.exists({ filename: entry.name })) continue;
    if (await Donation.exists({ 'images.url': `/uploads/${entry.name}` })) continue;
    if (await removeFile(entry.name, cutoff)) removed += 1;
  }
}

module.exports = { purgeNotifications, cleanupAssets };
