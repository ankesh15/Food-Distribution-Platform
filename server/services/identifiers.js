const validator = require('express-validator').body;
const rules = require('../../shared/account-identifiers.json');
const usernamePattern = new RegExp(rules.usernamePattern);
const isUsername = value => typeof value === 'string' && usernamePattern.test(value);
const emailField = (name = 'email') => validator(name).isString().bail()
  .trim().toLowerCase().isLength({ max: rules.maxEmailLength }).bail().isEmail()
  .withMessage('Provide a valid email address');
const usernameField = () => validator('username').isString().bail().trim().toLowerCase()
  .matches(usernamePattern).withMessage('Use 3 to 32 letters, numbers, periods, underscores or hyphens for the username');
const identityType = value => value.includes('@') ? 'email' : 'username';
module.exports = { isUsername, emailField, usernameField, identityType, rules };
