const bcrypt = require('bcryptjs');
const { randomBytes } = require('node:crypto');
const User = require('../../models/User');
const Session = require('../../models/Session');
const { readRefreshCookie } = require('../../config/httpSecurity');
const sessions = require('../../services/sessions');
const accountTokens = require('../../services/accountTokens');
const { queueAccountLink } = require('../../jobs/accountDelivery');
const { atomicWhenSupported } = require('../../utils/transaction');
const { verifyTotp } = require('../../services/adminMfa');
const audit = require('../../services/securityAudit');
const { canSignIn, emailVerificationRequired } = require('../../config/accountPolicy');
const { identityType } = require('../../services/identifiers');
const { emailConfigured } = require('../../services/emailService');
const { errorName, writeLog } = require('../../utils/logger');

const dummyHash = bcrypt.hash(randomBytes(24).toString('hex'), 12);
const verificationMessage = 'If verification is needed, a link will be sent to that address.';
const recoveryMessage = 'If the account can be recovered, a link will be sent to that address.';

const identifierConflict = res => res.status(409).json({ message: 'That sign-in identifier is unavailable' });
const duplicateIdentifier = error => error.code === 11000 && (error.keyPattern?.email || error.keyPattern?.username);
const canSendLinks = () => emailConfigured() && process.env.BACKGROUND_WORKER_ENABLED !== 'false';

const register = async (req, res) => {
  const { email, username, password, role, firstName, lastName, phone, organization, address } = req.body;
  const requiresEmail = emailVerificationRequired();
  if (requiresEmail && !email) return res.status(400).json({ message: 'An email address is required to verify your account' });

  // Let the unique indexes arbitrate concurrent registrations.
  let result;
  try {
    result = await atomicWhenSupported(User.db, async transaction => {
      const user = new User({ email, username, password, role,
        profile: { firstName: firstName || 'FoodShare member', lastName: lastName || '', phone, organization, address } });
      await user.save({ session: transaction });
      return requiresEmail ? { user } : sessions.createSession(user, req.get('User-Agent'), transaction);
    });
  } catch (error) {
    if (!duplicateIdentifier(error)) throw error;
    return identifierConflict(res);
  }

  audit(req, 'registration', 'success', { actor: result.user._id, session: result.session?._id });
  if (requiresEmail) {
    try {
      if (canSendLinks()) await queueAccountLink(email, 'verify');
    } catch (error) {
      writeLog('warn', 'account_verification_enqueue_failed', { error: errorName(error) });
    }
    return res.status(202).json({ message: 'Account created. Verify your email before signing in. You can request a new link if needed.' });
  }
  const prior = readRefreshCookie(req);
  if (prior) await sessions.revokeCookie(req, prior);
  return sessions.sendSession(res.status(201), result);
};

const loadLoginAccount = async (req, res, next) => {
  const { identifier } = req.body;
  const value = { $eq: identifier };
  const identity = identityType(identifier) === 'email' ? { email: value } : { username: value };
  req.loginAccount = await User.findOne(identity).select('+password +adminTotpStep');
  next();
};

const login = async (req, res) => {
  const { password, code } = req.body;
  const user = req.loginAccount;
  const matches = await bcrypt.compare(password, user ? user.password : await dummyHash);
  const refuse = () => {
    audit(req, 'login', 'rejected');
    return res.status(401).json({ message: 'Invalid credentials or sign-in unavailable.' });
  };
  if (!matches || !canSignIn(user)) return refuse();
  const changes = { lastLogin: new Date() };
  const guards = { _id: user._id, password: user.password, isActive: true, ...sessions.versionFilter(user.tokenVersion || 0) };
  if (user.role === 'admin') {
    const step = verifyTotp(user.email, code);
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
};

const refresh = async (req, res) => {
  const result = await sessions.rotate(req, readRefreshCookie(req));
  if (result.status) return res.status(result.status).json({ message: result.status === 409 ? 'Session refresh in progress' : 'Sign-in required' });
  sessions.sendSession(res, result);
};

const logout = async (req, res) => {
  const claims = await sessions.revokeCookie(req, readRefreshCookie(req), req.get('X-FoodShare-Session'));
  if (claims === false) return res.status(409).json({ message: 'Session has changed' });
  audit(req, 'logout', 'success', { actor: claims?.sub, session: claims?.sid });
  sessions.clearCookie(res);
  res.status(204).end();
};

const logoutAll = async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1, __v: 1 }, $unset: { refreshToken: 1 } });
  sessions.disconnectUser(req, req.user._id);
  sessions.clearCookie(res);
  audit(req, 'logout_all', 'success');
  res.status(204).end();
};

const sessionsList = async (req, res) => {
  const records = await Session.find({ user: req.user._id, version: req.auth.session.version, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } })
    .select('createdAt expiresAt label').sort({ createdAt: -1, _id: -1 }).limit(50);
  res.json({ sessions: records.map(record => ({ id: record.id, label: record.label, createdAt: record.createdAt, expiresAt: record.expiresAt, current: record.id === req.auth.session.id })) });
};

const revoke = async (req, res) => {
  if (!await sessions.revokeDevice(req, req.user._id, req.params.id)) return res.status(404).json({ message: 'Session not found' });
  if (req.params.id === req.auth.session.id) sessions.clearCookie(res);
  audit(req, 'device_revocation', 'success', { session: req.params.id });
  res.status(204).end();
};

const resend = async (req, res) => {
  if (canSendLinks()) await queueAccountLink(req.body.email, 'verify');
  res.status(202).json({ message: verificationMessage });
};

const forgot = async (req, res) => {
  if (canSendLinks()) await queueAccountLink(req.body.email, 'reset');
  res.status(202).json({ message: recoveryMessage });
};

const addOrVerifyEmail = async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ _id: req.user._id, role: { $ne: 'admin' }, isActive: true }).select('+password');
  if (!user || user.isVerified || !await user.comparePassword(password)) {
    return res.status(400).json({ message: 'Unable to update recovery email. Check your current password and email settings.' });
  }
  if (user.email && user.email !== email) {
    return res.status(409).json({ message: 'Use the address already associated with this account' });
  }
  if (!user.email) {
    try {
      const updated = await User.updateOne({
        _id: user._id, role: { $ne: 'admin' }, isActive: true, password: user.password, email: { $exists: false }
      }, { $set: { email, isVerified: false }, $unset: { verification: 1, recovery: 1, lastLinkRequest: 1 }, $inc: { __v: 1 } }, { runValidators: true });
      if (!updated.modifiedCount) return res.status(409).json({ message: 'Account changed. Refresh and try again.' });
    } catch (error) {
      if (duplicateIdentifier(error)) return identifierConflict(res);
      throw error;
    }
    audit(req, 'recovery_email_added', 'success');
  }
  let verificationRequested = false;
  if (canSendLinks()) {
    try {
      await queueAccountLink(email, 'verify');
      verificationRequested = true;
    } catch (error) {
      writeLog('warn', 'account_verification_enqueue_failed', { error: errorName(error) });
    }
  }
  res.json({ email, verificationRequested });
};

const verifyEmail = async (req, res) => {
  const user = await accountTokens.verifyEmail(req.body.token, req.body.password);
  if (!user) return res.status(400).json({ message: 'Invalid or expired link' });
  audit(req, 'email_verification', 'success', { actor: user._id });
  res.json({ message: 'Email address verified.' });
};

const resetPassword = async (req, res) => {
  const user = await accountTokens.resetPassword(req.body.token, req.body.password);
  if (!user) return res.status(400).json({ message: 'Invalid or expired link' });
  sessions.disconnectUser(req, user._id);
  audit(req, 'password_reset', 'success', { actor: user._id });
  res.json({ message: 'Password reset. Sign in using your new password.' });
};

const identity = (req, res) => res.json({ valid: true, user: req.user.getPublicProfile() });

module.exports = { register, loadLoginAccount, login, addOrVerifyEmail, refresh, logout, logoutAll, sessionsList, revoke, resend, forgot, verifyEmail, resetPassword, identity };
