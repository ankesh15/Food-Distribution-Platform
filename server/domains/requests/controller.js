const service = require('./service');
const { sendError } = require('../../utils/httpError');

async function list(req, res) {
  res.json(await service.list(req.query, req.user));
}

async function create(req, res) {
  try { res.status(201).json({ request: await service.create(req.body, req.user) }); }
  catch (error) { sendError(res, error, 'Failed to create request'); }
}

function change(action) {
  return async (req, res) => {
    const request = await service.change(req.params.id, req.user, action || req.body.status, req.app.get('io'), req.id);
    res.json({ request });
  };
}

module.exports = { list, create, change };
