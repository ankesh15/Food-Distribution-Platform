const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const Session = require('../models/Session');
const User = require('../models/User');
const { accessSecret, refreshSecret, tokenHash } = require('../config/security');
const { refreshCookie, cookieOptions } = require('../config/httpSecurity');
const audit = require('./securityAudit');
const { hasAdminKey } = require('./adminMfa');
const { canSignIn } = require('../config/accountPolicy');

const issuer = 'foodshare';
const lifetime = 7 * 24 * 60 * 60 * 1000;
const duplicateWindow = 10000;
const isId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const versionFilter = version => version ? { tokenVersion: version } : { $or: [{ tokenVersion: 0 }, { tokenVersion: { $exists: false } }] };
const validSession = (user, session) => canSignIn(user) &&
  (user.role !== 'admin' || hasAdminKey(user.email)) && (user.tokenVersion || 0) === session.version;
const active = () => ({ revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } });

function decode(token, secret, audience) {
  if (typeof token !== 'string' || token.length > 1024) return null;
  try {
    const claims = jwt.verify(token, secret, { algorithms: ['HS256'], issuer, audience });
    return isId(claims.sub) && isId(claims.sid) && Number.isInteger(claims.exp) ? claims : null;
  } catch { return null; }
}
function signRefresh(session, generation) {
  return jwt.sign({ sid: String(session._id), generation, exp: Math.floor(session.expiresAt.getTime() / 1000) },
    refreshSecret, { issuer, audience: 'refresh', subject: String(session.user), jwtid: randomUUID(), algorithm: 'HS256' });
}
function accessToken(user, session) {
  const exp = Math.min(Math.floor(Date.now() / 1000) + 600, Math.floor(session.expiresAt.getTime() / 1000));
  return jwt.sign({ sid: String(session._id), exp }, accessSecret,
    { issuer, audience: 'access', subject: String(user._id), algorithm: 'HS256' });
}
function labelFor(userAgent = '') {
  if (userAgent.includes('Edg/')) return 'Edge';
  for (const name of ['Firefox', 'Chrome', 'Safari']) {
    if (userAgent.includes(name + '/')) return name;
  }
  return 'Other browser';
}
async function createSession(user, userAgent, transaction) {
  const session = new Session({ user: user._id, version: user.tokenVersion || 0, expiresAt: new Date(Date.now() + lifetime), label: labelFor(userAgent) });
  const token = signRefresh(session, session.generation);
  session.refreshHash = tokenHash(token);
  await session.save({ session: transaction });
  return { token, session, user };
}
async function authenticateAccess(token) {
  const claims = decode(token, accessSecret, 'access');
  if (!claims) return null;
  const [user, session] = await Promise.all([
    User.findById(claims.sub), Session.findOne({ _id: claims.sid, user: claims.sub, ...active() })
  ]);
  return session && validSession(user, session) ? { user, session, exp: claims.exp } : null;
}
async function rotate(req, token) {
  const claims = decode(token, refreshSecret, 'refresh');
  if (!claims || !Number.isInteger(claims.generation) || claims.generation < 0) return { status: 401 };
  if (req.get('X-FoodShare-Session') && req.get('X-FoodShare-Session') !== claims.sid) return { status: 409 };
  const [session, user] = await Promise.all([
    Session.findOne({ _id: claims.sid, user: claims.sub, ...active() }).select('+refreshHash +retired'),
    User.findById(claims.sub)
  ]);
  if (!session || !validSession(user, session)) return { status: 401 };
  const hash = tokenHash(token);
  const now = new Date();
  if (claims.generation < session.generation) {
    if (session.retired.some(entry => entry.hash === hash && entry.until > now)) {
      // The successful request owns Set-Cookie. A duplicate receives no credential.
      return { status: 409 };
    }
    await revokeDevice(req, user._id, session._id);
    audit(req, 'refresh_reuse', 'revoked', { actor: user._id, session: session._id });
    return { status: 401 };
  }
  if (claims.generation !== session.generation || hash !== session.refreshHash) return { status: 401 };
  const nextToken = signRefresh(session, session.generation + 1);
  const changed = await Session.updateOne({ _id: session._id, ...active(), generation: session.generation, refreshHash: hash }, {
    $inc: { generation: 1 },
    $set: {
      refreshHash: tokenHash(nextToken),
      retired: [{ hash, until: new Date(now.getTime() + duplicateWindow) }, ...session.retired.filter(entry => entry.until > now)].slice(0, 8)
    }
  });
  return changed.modifiedCount ? { token: nextToken, user, session } : { status: 409 };
}
function sendSession(res, { token, user, session }) {
  res.cookie(refreshCookie, token, { ...cookieOptions, expires: session.expiresAt });
  res.json({ user: user.getPublicProfile(), accessToken: accessToken(user, session), sessionId: session.id });
}
function clearCookie(res) { res.clearCookie(refreshCookie, cookieOptions); }
async function revokeDevice(req, user, id) {
  const result = await Session.updateOne({ _id: id, user, ...active() }, { $set: { revokedAt: new Date() } });
  if (result.modifiedCount) req.app.get('io')?.in(`session-${id}`).disconnectSockets(true);
  return result.modifiedCount;
}
async function revokeCookie(req, token, expected) {
  const claims = decode(token, refreshSecret, 'refresh');
  if (!claims) return;
  if (expected && expected !== claims.sid) return false;
  const hash = tokenHash(token);
  const session = await Session.exists({ _id: claims.sid, user: claims.sub, ...active(), $or: [
    { refreshHash: hash }, { retired: { $elemMatch: { hash, until: { $gt: new Date() } } } }
  ] });
  if (!session) return;
  await revokeDevice(req, claims.sub, claims.sid);
  return claims;
}
function disconnectUser(req, id) { req.app.get('io')?.in(`revocation-user-${id}`).disconnectSockets(true); }
module.exports = { createSession, authenticateAccess, rotate, sendSession, clearCookie, revokeDevice, revokeCookie, disconnectUser, versionFilter };
