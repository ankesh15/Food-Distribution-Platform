const router = require('express').Router();
const { body } = require('express-validator');
const rateLimit = require('express-rate-limit');
const { authenticateToken } = require('../../middleware/auth');
const { cookieRequest } = require('../../config/httpSecurity');
const { tokenHash } = require('../../config/security');
const { validate, validId } = require('../../middleware/validation');
const controller = require('./controller');

const emailField = () => body('email').isString().bail().trim().toLowerCase().isLength({ max: 254 }).isEmail().withMessage('Provide a valid email address');
const passwordField = (name = 'password', minimum = 8) => body(name).isString().bail()
  .isLength({ min: minimum, max: 72 }).bail().custom(value => Buffer.byteLength(value, 'utf8') <= 72)
  .withMessage(`Use a password with at least ${minimum} characters and at most 72 UTF-8 bytes`);
const tokenField = () => body('token').isString().bail().matches(/^[A-Za-z0-9_-]{43}$/).withMessage('Invalid or expired link');
const accountLimit = rateLimit({
  windowMs: 15 * 60 * 1000, max: 12, keyGenerator: req => tokenHash(`login:${req.body.email}`),
  skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many sign-in attempts. Try again later.' }
});
router.param('id', validId);
router.use((req, res, next) => req.method === 'POST' || req.method === 'DELETE' ? cookieRequest(req, res, next) : next());


router.post('/register', [
  emailField(), passwordField(),
  ...['firstName', 'lastName'].map(key => body(key).isString().bail().trim().isLength({ min: 1, max: 100 })),
  body('role').isString().bail().isIn(['donor', 'recipient', 'volunteer']),
  body('address').optional().isString().bail().trim().isLength({ max: 200 }),
  body('phone').optional().isString().bail().matches(/^(|[+]?[1-9][\d]{0,15})$/),
  body('organization').optional().isString().bail().trim().isLength({ max: 100 }),
  validate
], controller.register);
router.post('/login', [
  emailField(), passwordField('password', 1),
  body('code').optional().isString().bail().matches(/^\d{6}$/),
  validate, accountLimit
], controller.login);
router.post('/refresh', controller.refresh);
router.post('/logout', controller.logout);
router.post('/logout-all', authenticateToken, controller.logoutAll);
router.get('/sessions', authenticateToken, controller.sessionsList);
router.delete('/sessions/:id', authenticateToken, controller.revoke);
router.post('/resend-verification', emailField(), validate, controller.resend);
router.post('/forgot-password', emailField(), validate, controller.forgot);
router.post('/verify-email', tokenField(), passwordField(), validate, controller.verifyEmail);
router.post('/reset-password', tokenField(), passwordField(), validate, controller.resetPassword);
router.get('/me', authenticateToken, controller.identity);
router.post('/verify', authenticateToken, controller.identity);

module.exports = router;
