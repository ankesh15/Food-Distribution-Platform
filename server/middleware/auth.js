const { authenticateAccess } = require('../services/sessions');

const authenticateToken = async (req, res, next) => {
  try {
    const match = /^Bearer ([A-Za-z0-9_.-]{1,1024})$/i.exec(req.headers.authorization || '');
    req.auth = match && await authenticateAccess(match[1]);
    if (!req.auth) return res.status(401).json({ message: 'Sign-in required' });
    req.user = req.auth.user;
    next();
  } catch (error) { next(error); }
};
const requireRole = roles => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Authentication required' });
  if (!roles.includes(req.user.role)) return res.status(403).json({ message: 'Insufficient permissions' });
  next();
};
const optionalAuth = (req, res, next) => req.headers.authorization ? authenticateToken(req, res, next) : next();
module.exports = { authenticateToken, optionalAuth, requireRole,
  requireAdmin: requireRole(['admin']), requireDonor: requireRole(['donor', 'admin']), requireRecipient: requireRole(['recipient', 'admin']) };
