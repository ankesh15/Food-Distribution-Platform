const express = require('express');
const Donation = require('../models/Donation');
const { uploadDir, filenamePattern } = require('../middleware/upload');

const router = express.Router();
const missing = res => res.status(404).json({ message: 'Image not found' });
router.get('/:filename', async (req, res, next) => {
  const { filename } = req.params;
  if (!filenamePattern.test(filename)) return missing(res);
  try {
    if (!await Donation.exists({ safetyHold: { $exists: false }, 'images.url': `/uploads/${filename}` })) return missing(res);
    res.sendFile(filename, {
      root: uploadDir, dotfiles: 'deny', acceptRanges: false,
      headers: { 'Content-Security-Policy': "default-src 'none'", 'Cache-Control': 'private, no-store' }
    }, error => {
      if (!error || res.headersSent) return;
      if (error.status === 404) missing(res);
      else next(error);
    });
  } catch (error) { next(error); }
});
router.use((req, res) => missing(res));
module.exports = router;
