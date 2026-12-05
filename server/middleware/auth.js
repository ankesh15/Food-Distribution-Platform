const { authenticateAccess } = require('../services/sessions');

const authentication = allowGuest => async (req, res, next) => {
  try {
    const header = req.get('Authorization');
    if (allowGuest && !header) return next();
    const match = /^Bearer ([A-Za-z0-9_.-]{1,1024})$/i.exec(header || '');
    if (!match) return res.status(401).json({ message: 'Sign-in required' });
    const auth = await authenticateAccess(match[1]);
    if (!auth) return res.status(401).json({ message: 'Sign-in required' });
    req.auth = auth;
    req.user = auth.user;
    next();
  } catch (error) { next(error); }
};
const requireRole = roles => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Authentication required' });
  if (!roles.includes(req.user.role)) return res.status(403).json({ message: 'Insufficient permissions' });
  next();
};
module.exports = { authenticateToken: authentication(false), optionalAuth: authentication(true), requireRole,
  requireAdmin: requireRole(['admin']), requireDonor: requireRole(['donor', 'admin']), requireRecipient: requireRole(['recipient', 'admin']) };
