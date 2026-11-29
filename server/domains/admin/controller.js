const User = require('../../models/User');
const Donation = require('../../models/Donation');
const { mutateWithInbox, emitLifecycle } = require('../notifications/delivery');
const audit = require('../../services/securityAudit');
const { disconnectUser } = require('../../services/sessions');
const { openWindow } = require('../../utils/donationStatus');
const { pickupJobs } = require('../../jobs/donationDelivery');
const { enqueue, processOne, health } = require('../../jobs/queue');

const { applyStatus } = require('../../utils/donationStatus');
const { escapeRegex } = require('../../utils/query');
const { HttpError, sendError } = require('../../utils/httpError');
const { platformStats } = require('./stats');

const stats = async (req, res) => {
  try { res.json(await platformStats()); }
  catch (error) { sendError(res, error, 'Failed to get statistics'); }
};

const users = async (req, res) => {
  try {
    const { page = 1, limit = 20, role, isActive, search } = req.query;

    const query = {};

    if (role) query.role = role;
    if (isActive !== undefined) query.isActive = isActive === 'true';

    if (search) {
      query.$or = [
        { 'profile.firstName': { $regex: escapeRegex(search), $options: 'i' } },
        { 'profile.lastName': { $regex: escapeRegex(search), $options: 'i' } },
        { email: { $regex: escapeRegex(search), $options: 'i' } },
        { username: { $regex: escapeRegex(search), $options: 'i' } },
        { 'profile.organization': { $regex: escapeRegex(search), $options: 'i' } }
      ];
    }

    const users = await User.find(query)
      .select('-password -refreshToken')
      .sort({ createdAt: -1, _id: -1 })
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const total = await User.countDocuments(query);

    res.json({
      users,
      totalPages: Math.ceil(total / parseInt(limit)),
      currentPage: parseInt(page),
      total
    });

  } catch (error) {
    sendError(res, error, 'Failed to get users');
  }
};

const user = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('-password -refreshToken');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Get user's donations
    const donations = await Donation.find({ donor: user._id })
      .sort({ createdAt: -1 })
      .limit(10);

    // Get user's claimed donations
    const claimedDonations = await Donation.find({ 'claimedBy.recipient': user._id })
      .sort({ 'claimedBy.claimedAt': -1 })
      .limit(10);

    res.json({
      user,
      donations,
      claimedDonations
    });

  } catch (error) {
    sendError(res, error, 'Failed to get user details');
  }
};

const updateUserStatus = async (req, res) => {
  try {
    const { isActive } = req.body;

    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ message: 'isActive must be a boolean' });
    }

    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ message: 'User not found' });
    if (target.role === 'admin') return res.status(403).json({ message: 'Administrator accounts require operator management' });
    const user = await User.findOneAndUpdate(
      { _id: req.params.id, role: { $ne: 'admin' } },
      { $set: { isActive }, $unset: { refreshToken: 1, recovery: 1, verification: 1 }, $inc: { tokenVersion: 1, __v: 1 } },
      { new: true }
    ).select('-password -refreshToken');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    disconnectUser(req, user._id);
    audit(req, isActive ? 'account_activation' : 'account_deactivation', 'success', { target: user._id });
    res.json({
      message: `User ${isActive ? 'activated' : 'deactivated'} successfully`,
      user
    });

  } catch (error) {
    sendError(res, error, 'Failed to update user status');
  }
};

const donations = async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 20, 
      status, 
      foodType, 
      donor, 
      recipient,
      dateFrom,
      dateTo,
      search,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    const query = {};

    applyStatus(query, status);
    if (foodType) query.foodType = foodType;
    if (donor) query.donor = donor;
    if (recipient) query['claimedBy.recipient'] = recipient;
    if (search?.trim()) {
      const term = escapeRegex(search.trim());
      (query.$and ??= []).push({ $or: ['title', 'description', 'location.address.city'].map(field => ({ [field]: { $regex: term, $options: 'i' } })) });
    }

    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) query.createdAt.$gte = new Date(dateFrom);
      if (dateTo) query.createdAt.$lte = new Date(dateTo);
    }

    const sortOptions = { [sortBy]: sortOrder === 'desc' ? -1 : 1, _id: -1 };

    const donations = await Donation.find(query).select('+safetyHold')
      .sort(sortOptions)
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit))
      .populate('donor', 'profile.firstName profile.lastName profile.organization email')
      .populate('claimedBy.recipient', 'profile.firstName profile.lastName profile.organization email');

    const total = await Donation.countDocuments(query);

    res.json({
      donations,
      totalPages: Math.ceil(total / parseInt(limit)),
      currentPage: parseInt(page),
      total
    });

  } catch (error) {
    sendError(res, error, 'Failed to get donations');
  }
};

const donation = async (req, res) => {
  try {
    const donation = await Donation.findById(req.params.id).select('+safetyHold')
      .populate('donor', 'profile.firstName profile.lastName profile.organization email profile.phone')
      .populate('claimedBy.recipient', 'profile.firstName profile.lastName profile.organization email profile.phone');

    if (!donation) {
      return res.status(404).json({ message: 'Donation not found' });
    }

    res.json({ donation });

  } catch (error) {
    sendError(res, error, 'Failed to get donation details');
  }
};

const removeDonation = async (req, res) => {
  try {
    const io = req.app.get('io');
    const donation = await mutateWithInbox(io, req.id, async session => {
      const result = await Donation.findOneAndDelete({ _id: req.params.id, safetyHold: { $exists: false }, delivery: { $exists: false } }, { session });
      if (!result) {
        if (await Donation.exists({ _id: req.params.id, safetyHold: { $exists: true } }).session(session || null)) {
          throw new HttpError(409, 'Donation is restricted by a safety incident');
        }
        if (await Donation.exists({ _id: req.params.id, delivery: { $exists: true } }).session(session || null)) {
          throw new HttpError(409, 'Manage this donation from its delivery task');
        }
        throw new HttpError(404, 'Donation not found');
      }
      return {
        result,
        notification: {
          users: [result.donor, result.claimedBy?.recipient],
          title: 'Listing removed',
          message: `“${result.title}” was removed by an administrator.`
        }
      };
    });
    emitLifecycle(io, 'donation-removed', donation, req.id);
    audit(req, 'donation_removal', 'success', { target: donation._id });

    res.json({ message: 'Donation deleted successfully' });

  } catch (error) {
    sendError(res, error, 'Failed to delete donation');
  }
};

const inactiveReminders = (req, res) => res.status(501).json({ message: 'Inactive-user email campaigns are not configured' });

const pickupReminders = async (req, res) => {
  try {
    const today = new Date();
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

    const candidates = Donation.find({
      status: 'claimed', safetyHold: { $exists: false }, delivery: { $exists: false }, ...openWindow(today), 'pickupWindow.startTime': { $gte: today, $lte: tomorrow }
    }).select('claimedBy.recipient expiryDate pickupWindow').lean().cursor({ batchSize: 100 });
    let dispatched = 0;
    let queued = 0;
    let inline = 0;
    const inlineUntil = Date.now() + 3000;
    const channels = { email: { accepted: 0, notAccepted: 0 }, sms: { accepted: 0, notAccepted: 0 } };
    for await (const donation of candidates) {
      let accepted = false;
      for (const job of pickupJobs(donation, false)) {
        const inserted = await enqueue(job);
        if (inline >= 20 || Date.now() >= inlineUntil) {
          if (inserted) queued += 1;
          continue;
        }
        inline += 1;
        const result = await processOne(req.app.get('jobHandlers'), { key: job.key });
        if (!result || result.outcome === 'skipped') continue;
        const channel = job.kind.endsWith('-sms') ? 'sms' : 'email';
        if (result.outcome === 'completed') {
          channels[channel].accepted += 1;
          accepted = true;
        } else {
          channels[channel].notAccepted += 1;
          if (result.outcome === 'pending') queued += 1;
        }
      }
      if (accepted) dispatched += 1;
    }

    audit(req, 'pickup_reminders', 'completed');

    res.json({
      message: `Providers accepted pickup reminders for ${dispatched} donations`,
      count: dispatched,
      queued,
      channels
    });

  } catch (error) {
    sendError(res, error, 'Failed to send pickup reminders');
  }
};

async function jobHealth(req, res) {
  res.json({ worker: req.app.get('backgroundWorker').snapshot(), queue: await health() });
}

module.exports = { jobHealth, stats, users, user, updateUserStatus, donations, donation, removeDonation, inactiveReminders, pickupReminders };
