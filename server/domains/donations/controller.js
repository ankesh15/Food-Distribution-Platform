const upload = require('../../middleware/upload');
const { HttpError, sendError } = require('../../utils/httpError');
const service = require('./service');

async function storeImage(req, res) {
  if (!req.file) throw new HttpError(400, 'Choose a JPEG, PNG, WebP or GIF image');
  try {
    res.json({ message: 'Image uploaded successfully', url: await upload.saveImage(req.file, req.user._id) });
  } catch (error) { sendError(res, error, 'Unable to store image'); }
}

async function list(req, res) {
  const { page, limit, status, foodType, search, isUrgent, sortBy, sortOrder } = req.query;
  try { res.json(await service.list({ page, limit, status, foodType, search, isUrgent, sortBy, sortOrder })); }
  catch (error) { sendError(res, error, 'Failed to get donations'); }
}
async function search(req, res) {
  res.set('Cache-Control', 'no-store');
  try { res.json(await service.list(req.body)); }
  catch (error) { sendError(res, error, 'Failed to get donations'); }
}
async function detail(req, res) {
  try { res.json({ donation: await service.get(req.params.id, req.user) }); }
  catch (error) { sendError(res, error, 'Failed to get donation'); }
}
async function create(req, res) {
  try {
    const donation = await service.create(req.body, req.user);
    res.status(201).json({ message: 'Donation created successfully', donation });
  } catch (error) { sendError(res, error, 'Failed to create donation'); }
}
async function edit(req, res) {
  try {
    const donation = await service.edit(req.params.id, req.body, req.user);
    res.json({ message: 'Donation updated successfully', donation });
  } catch (error) { sendError(res, error, 'Failed to update donation'); }
}
async function remove(req, res) {
  try {
    await service.remove(req.params.id, req.user);
    res.json({ message: 'Donation deleted successfully' });
  } catch (error) { sendError(res, error, 'Failed to delete donation'); }
}

function action(name) {
  return async (req, res) => {
    try {
      const donation = await service.change(name, req.params.id, req.user, req.app.get('io'), req.id);
      res.json({ message: `Donation ${donation.status} successfully`, donation });
    } catch (error) {
      sendError(res, error, name === 'claim' || name === 'cancel' ? `Failed to ${name} donation` : 'Failed to update pickup');
    }
  };
}

module.exports = { storeImage, list, search, detail, create, edit, remove, action };
