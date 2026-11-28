const express = require('express');
const bcrypt = require('bcryptjs');
const { randomBytes } = require('node:crypto');
const { body } = require('express-validator');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Session = require('../models/Session');
const { authenticateToken } = require('../middleware/auth');
const { cookieRequest, readRefreshCookie } = require('../config/httpSecurity');
const { tokenHash } = require('../config/security');
const { validate, validId } = require('../middleware/validation');
const sessions = require('../services/sessions');
const accountTokens = require('../services/accountTokens');
const { verifyTotp } = require('../services/adminMfa');
const audit = require('../services/securityAudit');

const router = express.Router();
const dummyHash = bcrypt.hash(randomBytes(24).toString('hex'), 12);
const emailField = () => body('email').isString().bail().trim().toLowerCase().isLength({ max: 254 }).isEmail().withMessage('Provide a valid email address');
const passwordField = (name = 'password', minimum = 8) => body(name).isString().bail()
  .isLength({ min: minimum, max: 72 }).bail().custom(value => Buffer.byteLength(value, 'utf8') <= 72)
  .withMessage(`Use a password with at least ${minimum} characters and at most 72 UTF-8 bytes`);
const tokenField = () => body('token').isString().bail().matches(/^[A-Za-z0-9_-]{43}$/).withMessage('Invalid or expired link');
const accountLimit = rateLimit({
  windowMs: 15 * 60 * 1000, max: 12, keyGenerator: req => tokenHash(`login:${req.body.email}`),
  skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many sign-in attempts. Try again later.' }
});
const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const verificationMessage = 'If verification is needed, a link will be sent to that address.';
const recoveryMessage = 'If the account can be recovered, a link will be sent to that address.';
router.param('id', validId);
router.use((req, res, next) => req.method === 'POST' || req.method === 'DELETE' ? cookieRequest(req, res, next) : next());

router.post('/register', [
  emailField(), passwordField(),
  ...['firstName', 'lastName'].map(key => body(key).isString().bail().trim().isLength({ min: 1, max: 100 })),
  body('role').isString().bail().isIn(['donor', 'recipient']),
  body('address').optional().isString().bail().trim().isLength({ max: 200 }),
  body('phone').optional().isString().bail().matches(/^(|[+]?[1-9][\d]{0,15})$/),
  body('organization').optional().isString().bail().trim().isLength({ max: 100 }),
  validate
], asyncRoute(async (req, res) => {
  const { email, password, role, firstName, lastName, phone, organization, address } = req.body;
  try {
    // Hash even for duplicate addresses. The unique index arbitrates concurrent submissions.
    await User.create({ email, password, role, profile: { firstName, lastName, phone, organization, address } });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  accountTokens.scheduleLink(req, email, 'verify');
  res.status(202).json({ message: verificationMessage });
}));

router.post('/login', [
  emailField(), passwordField('password', 1),
  body('code').optional().isString().bail().matches(/^\d{6}$/),
  validate, accountLimit
], asyncRoute(async (req, res) => {
  const { email, password, code } = req.body;
  const user = await User.findOne({ email }).select('+password +adminTotpStep');
  const matches = await bcrypt.compare(password, user ? user.password : await dummyHash);
  const refuse = () => {
    audit(req, 'login', 'rejected');
    return res.status(401).json({ message: 'Invalid credentials or sign-in unavailable. Check your details and verify your email.' });
  };
  if (!matches || !user?.isActive || !user.isVerified) return refuse();
  const changes = { lastLogin: new Date() };
  const guards = { _id: user._id, password: user.password, isActive: true, ...sessions.versionFilter(user.tokenVersion || 0) };
  if (user.role === 'admin') {
    const step = verifyTotp(email, code);
    if (step === undefined || step <= (user.adminTotpStep ?? -1)) return refuse();
    (guards.$and ??= []).push({ $or: [{ adminTotpStep: { $exists: false } }, { adminTotpStep: { $lt: step } }] });
    changes.adminTotpStep = step;
  }
  const written = await User.updateOne(guards, { $set: changes, $inc: { __v: 1 } });
  if (!written.matchedCount) return refuse();
  user.lastLogin = changes.lastLogin;
  const prior = readRefreshCookie(req);
  if (prior) await sessions.revokeCookie(req, prior);
  const result = await sessions.createSession(user, req.get('User-Agent'));
  audit(req, 'login', 'success', { actor: user._id, session: result.session._id });
  sessions.sendSession(res, result);
}));

router.post('/refresh', asyncRoute(async (req, res) => {
  const result = await sessions.rotate(req, readRefreshCookie(req));
  if (result.status) return res.status(result.status).json({ message: result.status === 409 ? 'Session refresh in progress' : 'Sign-in required' });
  sessions.sendSession(res, result);
}));
router.post('/logout', asyncRoute(async (req, res) => {
  const claims = await sessions.revokeCookie(req, readRefreshCookie(req), req.get('X-FoodShare-Session'));
  if (claims === false) return res.status(409).json({ message: 'Session has changed' });
  audit(req, 'logout', 'success', { actor: claims?.sub, session: claims?.sid });
  sessions.clearCookie(res);
  res.status(204).end();
}));
router.post('/logout-all', authenticateToken, asyncRoute(async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1, __v: 1 }, $unset: { refreshToken: 1 } });
  sessions.disconnectUser(req, req.user._id);
  sessions.clearCookie(res);
  audit(req, 'logout_all', 'success');
  res.status(204).end();
}));
router.get('/sessions', authenticateToken, asyncRoute(async (req, res) => {
  const records = await Session.find({ user: req.user._id, version: req.auth.session.version, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } })
    .select('createdAt expiresAt label').sort({ createdAt: -1, _id: -1 }).limit(50);
  res.json({ sessions: records.map(record => ({ id: record.id, label: record.label, createdAt: record.createdAt, expiresAt: record.expiresAt, current: record.id === req.auth.session.id })) });
}));
router.delete('/sessions/:id', authenticateToken, asyncRoute(async (req, res) => {
  if (!await sessions.revokeDevice(req, req.user._id, req.params.id)) return res.status(404).json({ message: 'Session not found' });
  if (req.params.id === req.auth.session.id) sessions.clearCookie(res);
  audit(req, 'device_revocation', 'success', { session: req.params.id });
  res.status(204).end();
}));
router.post('/resend-verification', emailField(), validate, (req, res) => {
  accountTokens.scheduleLink(req, req.body.email, 'verify');
  res.status(202).json({ message: verificationMessage });
});
router.post('/forgot-password', emailField(), validate, (req, res) => {
  accountTokens.scheduleLink(req, req.body.email, 'reset');
  res.status(202).json({ message: recoveryMessage });
});
router.post('/verify-email', tokenField(), passwordField(), validate, asyncRoute(async (req, res) => {
  const user = await accountTokens.verifyEmail(req.body.token, req.body.password);
  if (!user) return res.status(400).json({ message: 'Invalid or expired link' });
  audit(req, 'email_verification', 'success', { actor: user._id });
  res.json({ message: 'Email verified. You can now sign in.' });
}));
router.post('/reset-password', tokenField(), passwordField(), validate, asyncRoute(async (req, res) => {
  const user = await accountTokens.resetPassword(req.body.token, req.body.password);
  if (!user) return res.status(400).json({ message: 'Invalid or expired link' });
  sessions.disconnectUser(req, user._id);
  audit(req, 'password_reset', 'success', { actor: user._id });
  res.json({ message: 'Password reset. Sign in using your new password.' });
}));
const identity = (req, res) => res.json({ valid: true, user: req.user.getPublicProfile() });
router.get('/me', authenticateToken, identity);
router.post('/verify', authenticateToken, identity);
module.exports = router;
