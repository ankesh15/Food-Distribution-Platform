const { activeAccount } = require('../../config/accountPolicy');
const { validationResult } = require('express-validator');
const User = require('../../models/User');
const { sendError } = require('../../utils/httpError');
const { clearCookie, disconnectUser } = require('../../services/sessions');
const audit = require('../../services/securityAudit');
const { coarseRadius } = require('../../utils/locationPrivacy');

const history = require('./history');

const profile = async (req, res) => {
  try {
    res.json({
      user: req.user.getPublicProfile()
    });
  } catch (error) {
    sendError(res, error, 'Failed to get profile');
  }
};

const updateProfile = async (req, res) => {
  try {
    for (const key of ['firstName', 'lastName', 'phone', 'organization', 'address']) if (req.body[key] !== undefined) req.user.profile[key] = req.body[key];
    for (const key of ['emailNotifications', 'smsNotifications', 'maxDistance', 'shareNearby', 'nearbyDonationAlerts']) if (req.body.preferences?.[key] !== undefined) req.user.preferences[key] = req.body.preferences[key];
    await req.user.save();
    res.json({ message: 'Profile updated successfully', user: req.user.getPublicProfile() });
  } catch (error) { sendError(res, error, 'Failed to update profile'); }
};

const changePassword = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        message: 'Validation failed',
        errors: errors.array().map(({ msg, path }) => ({ msg, path }))
      });
    }

    const { currentPassword, newPassword } = req.body;

    // Need to re-fetch user WITH password field
    const user = await User.findById(req.user._id).select('+password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify current password
    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch || !user.isActive || (user.tokenVersion || 0) !== req.auth.session.version) {
      audit(req, 'password_change', 'rejected');
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    // Set new password (will be hashed by pre-save hook)
    user.password = newPassword;
    user.refreshToken = undefined;
    // Invalidate a reset link issued before this authenticated change.
    user.set('recovery', undefined);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    disconnectUser(req, user._id);
    clearCookie(res);
    audit(req, 'password_change', 'success');

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    sendError(res, error, 'Failed to change password');
  }
};

const donations = async (req, res) => {
  try { res.json(await history.owned(req.user, req.query)); }
  catch (error) { sendError(res, error, 'Failed to get donations'); }
};

const claimedDonations = async (req, res) => {
  try { res.json(await history.claimed(req.user, req.query)); }
  catch (error) { sendError(res, error, 'Failed to get claimed donations'); }
};

const summary = async (req, res) => res.json(await history.summary(req.user));
const pickups = async (req, res) => res.json(await history.pickups(req.user, req.query));

const updateLocation = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        message: 'Validation failed',
        errors: errors.array().map(({ msg, path }) => ({ msg, path }))
      });
    }

    const { latitude, longitude } = req.body;

    req.user.profile.location.coordinates = [longitude, latitude];
    await req.user.save();

    res.json({
      message: 'Location updated successfully',
      location: req.user.profile.location
    });

  } catch (error) {
    sendError(res, error, 'Failed to update location');
  }
};

const nearbyRecipients = async (req, res) => {
  try {
    const { latitude, longitude, maxDistance = 50 } = req.body;
    res.set('Cache-Control', 'no-store');

    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({ message: 'Latitude and longitude are required' });
    }

    const recipients = await User.find({
      ...activeAccount({ role: 'recipient' }), 'preferences.shareNearby': true,
      $expr: coarseRadius('profile.location.coordinates', Number(longitude), Number(latitude), Number(maxDistance))
    }).select('profile.firstName profile.lastName profile.organization').limit(100).maxTimeMS(3500);

    res.json({ recipients });

  } catch (error) {
    sendError(res, error, 'Failed to get nearby recipients');
  }
};

module.exports = { profile, updateProfile, changePassword, donations, claimedDonations, summary, pickups, updateLocation, nearbyRecipients };
