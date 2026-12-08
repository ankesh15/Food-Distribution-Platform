const User = require('../../models/User');
const Donation = require('../../models/Donation');
const { openWindowExpression } = require('../../utils/donationStatus');

const sumWhen = condition => ({ $sum: { $cond: [condition, 1, 0] } });

async function platformStats(now = new Date()) {
  const sixMonthsAgo = new Date(now);
  sixMonthsAgo.setMonth(now.getMonth() - 6);
  const [users, donations, recentDonations, recentUsers, monthlyStats] = await Promise.all([
    User.aggregate([{ $group: {
      _id: null, totalUsers: { $sum: 1 }, activeUsers: sumWhen({ $eq: ['$isActive', true] }),
      totalDonors: sumWhen({ $eq: ['$role', 'donor'] }), totalRecipients: sumWhen({ $eq: ['$role', 'recipient'] })
    } }]).option({ maxTimeMS: 3500 }),
    Donation.aggregate([{ $group: {
      _id: null, totalDonations: { $sum: 1 }, completedDonations: sumWhen({ $eq: ['$status', 'completed'] }),
      activeDonations: sumWhen({ $and: [
        { $eq: ['$status', 'available'] }, openWindowExpression(now)
      ] })
    } }]).option({ maxTimeMS: 3500 }),
    Donation.find().sort({ createdAt: -1, _id: -1 }).limit(5).populate('donor', 'profile.firstName profile.lastName').maxTimeMS(3500),
    User.find().sort({ createdAt: -1, _id: -1 }).limit(5).select('profile.firstName profile.lastName role createdAt').maxTimeMS(3500),
    Donation.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo } } },
      { $group: {
        _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } }, count: { $sum: 1 },
        completed: sumWhen({ $eq: ['$status', 'completed'] })
      } },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]).option({ maxTimeMS: 3500 })
  ]);
  const { totalUsers = 0, activeUsers = 0, totalDonors = 0, totalRecipients = 0 } = users[0] || {};
  const { totalDonations = 0, activeDonations = 0, completedDonations = 0 } = donations[0] || {};
  const completionRate = totalDonations ? Number((completedDonations / totalDonations * 100).toFixed(1)) : 0;
  return {
    overview: { totalUsers, activeUsers, totalDonations, activeDonations, completedDonations, totalDonors, totalRecipients, completionRate },
    recentActivity: { donations: recentDonations, users: recentUsers },
    monthlyStats
  };
}

module.exports = { platformStats };
