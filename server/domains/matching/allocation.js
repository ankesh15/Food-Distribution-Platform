const { activeAccount } = require('../../config/accountPolicy');
const Donation = require('../../models/Donation');
const Preferences = require('../../models/MatchingPreferences');
const User = require('../../models/User');
const Organization = require('../../models/Organization');
const { HttpError } = require('../../utils/httpError');
const { owns } = require('../donations/lifecycle');
const { recommendations } = require('./service');

async function suggestions(req, res) {
  const donation = await Donation.findById(req.params.id);
  if (!donation || (req.user.role !== 'admin' && !owns(donation.donor, req.user))) throw new HttpError(404, 'Donation not found');
  if (donation.status !== 'available') throw new HttpError(409, 'Only available food can be matched for allocation');
  const profiles = await Preferences.find({ allocationConsent: true, routeConsent: true, owner: { $ne: donation.donor } })
    .sort({ updatedAt: -1, _id: 1 }).limit(6).select('owner').lean();
  const suggestions = [];
  const until = Date.now() + 12_000;
  for (const profile of profiles.slice(0, 5)) {
    if (Date.now() > until) break;
    const user = await User.findOne(activeAccount({ _id: profile.owner, role: 'recipient' }));
    const organization = await Organization.findOne({ owner: profile.owner, status: 'verified', type: { $in: ['ngo', 'shelter', 'community-organization'] } }).select('name type');
    if (!user || !organization) continue;
    try {
      const result = await recommendations(user, { donationId: donation._id });
      const match = result.recommendations[0]?.match;
      if (match) suggestions.push({ organization: { name: organization.name, type: organization.type }, score: match.score,
        reasons: match.reasons.filter(reason => !reason.includes('allocations')), recipient: user._id });
    } catch (error) { if (!(error instanceof HttpError) || error.status >= 500) throw error; }
  }
  suggestions.sort((left, right) => right.score - left.score || String(left.recipient).localeCompare(String(right.recipient)));
  res.json({ suggestions, truncated: profiles.length > 5 || Date.now() > until,
    policy: 'Opted-in verified organizations, weighted by recorded allocations in the previous 30 days. Recipients must claim for themselves.' });
}
module.exports = { suggestions };
