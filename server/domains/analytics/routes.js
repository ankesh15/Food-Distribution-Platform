const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const { authenticateToken, requireRole } = require('../../middleware/auth');
const { options } = require('./input');
const { summary } = require('./service');
const { forecast } = require('./predictions');
const { csv } = require('./export');
require('./events'); // Register analytics models before startup initializes their indexes.
const router = Router();
router.use(authenticateToken, requireRole(['donor', 'recipient', 'volunteer', 'admin']));
router.use(rateLimit({ windowMs: 60000, max: 12, keyGenerator: req => String(req.user._id), standardHeaders: true, legacyHeaders: false, message: { message: 'Too many reports. Try again shortly.' } }));
router.get('/summary', async (req, res) => res.json(await summary(req.user, options(req.query))));
router.get('/export', async (req, res) => {
  const result = await summary(req.user, options(req.query));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="foodshare-impact.csv"', 'Cache-Control': 'no-store' }).send(csv(result));
});
router.get('/forecast/:kind', async (req, res) => res.json(await forecast(req.user, options(req.query), req.params.kind)));
router.get('/events', requireRole(['admin']), async (req, res) => {
  const { HttpError } = require('../../utils/httpError');
  const { page = '1', ...query } = req.query;
  if (!/^[1-9]\d{0,2}$/.test(page)) throw new HttpError(400, 'Invalid event page');
  const o = options(query);
  const Event = require('../../models/DomainEvent');
  const filter = { at: { $gte: o.from, $lt: o.to } };
  const [events, total] = await Promise.all([
    Event.find(filter).sort({ at: -1, _id: -1 }).skip((Number(page) - 1) * 25).limit(25).select('kind at category unit amount -_id').lean().maxTimeMS(5000),
    Event.countDocuments(filter).maxTimeMS(5000)
  ]);
  res.json({ events, total, totalPages: Math.ceil(total / 25), page: Number(page) });
});
module.exports = router;
