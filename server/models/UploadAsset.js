const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  filename: { type: String, required: true, unique: true },
  owner: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'User' }
}, { timestamps: true });
schema.index({ owner: 1, createdAt: -1 });
module.exports = mongoose.model('UploadAsset', schema);
