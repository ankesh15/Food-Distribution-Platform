const { authWork } = require('../../middleware/authWork');
const router = require('express').Router();
const { body } = require('express-validator');
const rateLimit = require('express-rate-limit');
const { authenticateToken } = require('../../middleware/auth');
const { cookieRequest } = require('../../config/httpSecurity');
const { tokenHash } = require('../../config/security');
const { validate, validId } = require('../../middleware/validation');
const controller = require('./controller');
const { emailField, usernameField, isUsername, identityType } = require('../../services/identifiers');

const passwordField = (name = 'password', minimum = 8) => body(name).isString().bail()
  .isLength({ min: minimum, max: 72 }).bail().custom(value => Buffer.byteLength(value, 'utf8') <= 72)
  .withMessage(`Use a password with at least ${minimum} characters and at most 72 UTF-8 bytes`);
const tokenField = () => body('token').isString().bail().matches(/^[A-Za-z0-9_-]{43}$/).withMessage('Invalid or expired link');
const accountLimit = rateLimit({
  windowMs: 15 * 60 * 1000, max: 12, keyGenerator: req => tokenHash(req.loginAccount ? `login:account:${req.loginAccount._id}` : `login:identifier:${req.body.identifier}`),
  skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many sign-in attempts. Try again later.' }
});
router.param('id', validId);
router.use((req, res, next) => req.method === 'POST' || req.method === 'DELETE' ? cookieRequest(req, res, next) : next());


router.post('/register', [
  emailField().optional(), usernameField().optional(), passwordField(),
  body().custom(value => Boolean(value.email || value.username)).withMessage('Provide an email address or username'),
  ...['firstName', 'lastName'].map(key => body(key).optional().isString().bail().trim().isLength({ min: 1, max: 100 })),
  body('role').optional().isString().bail().isIn(['donor', 'recipient', 'volunteer']),
  body('address').optional().isString().bail().trim().isLength({ max: 200 }),
  body('phone').optional().isString().bail().matches(/^(|[+]?[1-9][\d]{0,15})$/),
  body('organization').optional().isString().bail().trim().isLength({ max: 100 }),
  validate
], authWork(controller.register));
router.post('/login', (req, res, next) => {
  // Accept the previous email field for existing clients. A request has a single identifier.
  const keys = ['identifier', 'email', 'username'].filter(key => req.body[key] !== undefined);
  if (keys.length !== 1) return res.status(400).json({ message: 'Provide one email address or username' });
  req.body.identifier = req.body[keys[0]];
  next();
}, [
  body('identifier').isString().bail().trim().toLowerCase().isLength({ min: 1, max: 254 }).bail()
    .custom(value => identityType(value) === 'email' ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) : isUsername(value))
    .withMessage('Provide a valid email address or username'),
  passwordField('password', 1),
  body('code').optional().isString().bail().matches(/^\d{6}$/),
  validate, controller.loadLoginAccount, accountLimit
], authWork(controller.login));
router.post('/refresh', controller.refresh);
router.post('/logout', controller.logout);
router.post('/logout-all', authenticateToken, controller.logoutAll);
router.get('/sessions', authenticateToken, controller.sessionsList);
router.delete('/sessions/:id', authenticateToken, controller.revoke);
router.post('/resend-verification', emailField(), validate, controller.resend);
router.post('/forgot-password', emailField(), validate, controller.forgot);
router.post('/email', authenticateToken, emailField(), passwordField('password', 1), validate, authWork(controller.addOrVerifyEmail));
router.post('/verify-email', tokenField(), passwordField('password', 1), validate, authWork(controller.verifyEmail));
router.post('/reset-password', tokenField(), passwordField(), validate, authWork(controller.resetPassword));
router.get('/me', authenticateToken, controller.identity);
router.post('/verify', authenticateToken, controller.identity);

module.exports = router;
