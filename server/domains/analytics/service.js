const { Types } = require('mongoose');
const Donation = require('../../models/Donation');
const Delivery = require('../../models/Delivery');
const DeliveryEvent = require('../../models/DeliveryEvent');
const FoodRequest = require('../../models/FoodRequest');
const User = require('../../models/User');
const Organization = require('../../models/Organization');
const Incident = require('../../models/Incident');
const Job = require('../../models/BackgroundJob');
const Recommendation = require('../../models/Recommendation');
const { statusExpression } = require('../../utils/donationStatus');
const { day } = require('./input');
const aggregate = (model, pipeline) => model.aggregate(pipeline).option({ maxTimeMS: 5000 });
const sum = condition => ({ $sum: { $cond: [condition, 1, 0] } });
const object = rows => Object.fromEntries(rows.map(row => [row._id, row.count]));
const rate = (numerator, denominator) => denominator ? Math.round(numerator / denominator * 10000) / 100 : null;
const range = o => ({ $gte: o.from, $lt: o.to });
const none = { _id: { $exists: false } };
function scopes(actor) {
  const id = new Types.ObjectId(String(actor._id));
  if (actor.role === 'admin') return { donation: {}, delivery: {}, request: {}, recommendation: {} };
  const donation = actor.role === 'donor' ? { donor: id } : actor.role === 'recipient' ? { 'claimedBy.recipient': id } : none;
  return { donation,
    delivery: { [actor.role === 'donor' ? 'donor' : actor.role === 'recipient' ? 'recipient' : 'volunteer']: id },
    request: actor.role === 'recipient' ? { recipient: id } : actor.role === 'donor' ? { committedBy: id } : none,
    recommendation: actor.role === 'recipient' ? { recipient: id } : actor.role === 'donor' ? { donor: id } : none };
}
function bucket(field, interval) { return { $dateTrunc: { date: `$${field}`, unit: interval, timezone: 'UTC', ...(interval === 'week' && { startOfWeek: 'monday' }) } }; }
function delay(from, to) {
  return { $cond: [{ $and: [{ $eq: [{ $type: `$${from}` }, 'date'] }, { $eq: [{ $type: `$${to}` }, 'date'] }, { $gte: [`$${to}`, `$${from}`] }] }, { $divide: [{ $subtract: [`$${to}`, `$${from}`] }, 60000] }, null] };
}
async function summary(actor, o, now = new Date()) {
  const scope = scopes(actor);
  const filters = { ...(o.category && { foodType: o.category }), ...(o.unit && { 'quantity.unit': o.unit }) };
  const donationScope = { ...scope.donation, ...filters, createdAt: range(o) };
  const requestScope = { ...scope.request, ...(o.category && { foodType: o.category }), ...(o.unit && { 'structuredQuantity.unit': o.unit }), createdAt: range(o) };
  const [donations, deliveries, requests, recommendations, assignments, operational, previous] = await Promise.all([
    aggregate(Donation, [{ $match: donationScope }, { $set: { effectiveStatus: statusExpression(now) } }, { $facet: {
      states: [{ $group: { _id: '$effectiveStatus', count: { $sum: 1 } } }],
      trend: [{ $group: { _id: bucket('createdAt', o.interval), count: { $sum: 1 }, completed: sum({ $eq: ['$effectiveStatus', 'completed'] }), expired: sum({ $eq: ['$effectiveStatus', 'expired'] }) } }, { $sort: { _id: 1 } }],
      categories: [{ $group: { _id: '$foodType', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }],
      quantities: [{ $match: { status: 'completed' } }, { $group: { _id: '$quantity.unit', amount: { $sum: '$quantity.amount' } } }, { $sort: { _id: 1 } }],
      timing: [{ $group: { _id: null, minutesToClaim: { $avg: delay('createdAt', 'claimedBy.claimedAt') }, minutesClaimToPickup: { $avg: delay('claimedBy.claimedAt', 'claimedBy.pickupTime') } } }],
      allocation: [{ $match: { 'claimedBy.recipient': { $type: 'objectId' } } }, { $group: { _id: '$claimedBy.recipient', count: { $sum: 1 } } }, { $group: { _id: null, recipients: { $sum: 1 }, allocations: { $sum: '$count' }, squaredAllocations: { $sum: { $multiply: ['$count', '$count'] } } } }]
    } }]),
    aggregate(Delivery, [{ $match: { ...scope.delivery, createdAt: range(o), ...(o.unit && { 'quantity.unit': o.unit }) } },
      ...(o.category ? [{ $lookup: { from: 'donations', localField: 'donation', foreignField: '_id', pipeline: [{ $project: { foodType: 1 } }], as: 'listing' } }, { $match: { 'listing.foodType': o.category } }] : []),
      { $facet: {
      states: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      trend: [{ $group: { _id: bucket('createdAt', o.interval), count: { $sum: 1 }, delivered: sum({ $eq: ['$status', 'delivered'] }) } }, { $sort: { _id: 1 } }],
      quantities: [{ $match: { status: 'delivered' } }, { $group: { _id: '$quantity.unit', amount: { $sum: '$quantity.amount' } } }],
      timing: [{ $group: { _id: null, minutesPickupToDelivery: { $avg: delay('pickedUpAt', 'deliveredAt') } } }]
    } }]),
    aggregate(FoodRequest, [{ $match: requestScope }, { $facet: {
      states: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      categories: [{ $group: { _id: '$foodType', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }],
      regions: actor.role === 'admin' ? [{ $group: { _id: { $ifNull: ['$publicArea', 'Undeclared area'] }, count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 25 }] : [{ $limit: 0 + 1 }, { $match: none }],
      outstanding: [{ $match: { status: { $in: ['open', 'committed'] }, $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] } }, { $group: { _id: { $ifNull: ['$structuredQuantity.unit', 'unmeasured'] }, amount: { $sum: '$structuredQuantity.amount' }, requests: { $sum: 1 } } }],
      timing: [{ $match: { status: 'filled' } }, { $group: { _id: null, minutesToFulfill: { $avg: delay('createdAt', 'fulfilledAt') } } }]
    } }]),
    aggregate(Recommendation, [{ $match: { ...scope.recommendation, generatedAt: range(o), ...(o.category && { category: o.category }), ...(o.unit && { unit: o.unit }) } },
      { $lookup: { from: 'donations', let: { receipt: '$_id', receiver: '$recipient', donation: '$donation' }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$_id', '$$donation'] }, { $eq: ['$matchRecommendation', '$$receipt'] }, { $eq: ['$claimedBy.recipient', '$$receiver'] }] } } }, { $project: { status: statusExpression(now) } }], as: 'outcome' } },
      { $set: { accepted: { $gt: [{ $size: '$outcome' }, 0] }, outcomeState: { $arrayElemAt: ['$outcome.status', 0] } } },
      { $facet: {
        totals: [{ $group: { _id: null, generated: { $sum: 1 }, accepted: sum('$accepted'), completed: sum({ $eq: ['$outcomeState', 'completed'] }), expired: sum({ $eq: ['$outcomeState', 'expired'] }), acceptedScore: { $avg: { $cond: ['$accepted', '$score', null] } } } }],
        categories: [{ $group: { _id: '$category', generated: { $sum: 1 }, accepted: sum('$accepted') } }, { $sort: { _id: 1 } }]
      } }]),
    aggregate(DeliveryEvent, [{ $match: { action: 'accept', at: range(o), ...(actor.role === 'admin' ? {} : actor.role === 'volunteer' ? { volunteer: new Types.ObjectId(String(actor._id)) } : none) } }, { $count: 'count' }]),
    actor.role === 'admin' ? operations(o) : Promise.resolve(null),
    aggregate(Donation, [{ $match: { ...scope.donation, ...filters, createdAt: { $gte: new Date(+o.from - (o.to - o.from)), $lt: o.from } } }, { $group: { _id: null, total: { $sum: 1 }, completed: sum({ $eq: ['$status', 'completed'] }) } }])
  ]);
  const d = donations[0], l = deliveries[0], r = requests[0], m = recommendations[0];
  d.states = object(d.states); l.states = object(l.states); r.states = object(r.states);
  const total = Object.values(d.states).reduce((a, b) => a + b, 0);
  const requestTotal = Object.values(r.states).reduce((a, b) => a + b, 0);
  const allocation = d.allocation[0];
  const totals = m.totals[0] || { generated: 0, accepted: 0, completed: 0, expired: 0, acceptedScore: null };
  delete totals._id;
  const deliveryTotal = Object.values(l.states).reduce((a, b) => a + b, 0);
  return {
    scope: actor.role === 'admin' ? 'platform' : actor.role === 'volunteer' ? 'your volunteer assignments' : 'your account and owned organization',
    period: { from: o.from, toExclusive: o.to, interval: o.interval, timezone: 'UTC' }, generatedAt: now,
    donations: { states: d.states, total, completionRate: rate(d.states.completed || 0, total), expirationRate: rate(d.states.expired || 0, total), trend: d.trend, categories: d.categories, quantities: d.quantities, timing: d.timing[0] || {}, fairness: allocation ? { recipients: allocation.recipients, jainIndex: allocation.allocations ** 2 / (allocation.recipients * allocation.squaredAllocations) } : null },
    deliveries: { states: l.states, total: deliveryTotal, successRate: rate(l.states.delivered || 0, (l.states.delivered || 0) + (l.states.failed || 0)), trend: l.trend, quantities: l.quantities, timing: l.timing[0] || {}, acceptedAssignments: assignments[0]?.count || 0, recordedTravelMeters: null },
    requests: { states: r.states, total: requestTotal, fulfillmentRate: rate(r.states.filled || 0, requestTotal), outstanding: r.outstanding, categories: r.categories, regions: r.regions, timing: r.timing[0] || {} },
    matching: { ...totals, acceptanceRate: rate(totals.accepted, totals.generated), categories: m.categories, retentionDays: 90 },
    operational,
    comparison: { previousTotal: previous[0]?.total || 0, previousCompleted: previous[0]?.completed || 0, changeInListings: total - (previous[0]?.total || 0), note: 'Equal-duration immediately preceding UTC creation cohort; current status for both cohorts.' },
    definitions: { cohort: 'Created within the selected UTC dates; statuses are current, not historical snapshots.', completionRate: 'Current completed donations / all donations in the creation cohort × 100.', deliverySuccess: 'Delivered / (delivered + failed) tasks in the creation cohort × 100.', units: 'Original units remain separate. Servings are declared servings, never people fed.', travel: 'Historical GPS distance is not retained; no recorded-distance total is inferred.', regions: 'Administrator-only declared public areas; no precise coordinates.', recommendations: 'Distinct versioned recommendation receipts, not impressions. Acceptance joins the winning claim receipt; no rejection inferred from inactivity.' }
  };
}
async function operations(o) {
  const [accounts, organizations, volunteers, jobs, incidents, verification, approvedVolunteers] = await Promise.all([
    aggregate(User, [{ $group: { _id: '$role', count: { $sum: 1 }, active: sum({ $eq: ['$isActive', true] }) } }]),
    aggregate(Organization, [{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    aggregate(Delivery, [{ $match: { activeFor: { $exists: true } } }, { $count: 'count' }]),
    aggregate(Job, [{ $match: { createdAt: range(o) } }, { $group: { _id: { kind: '$kind', state: '$state' }, count: { $sum: 1 } } }]),
    aggregate(Incident, [{ $match: { createdAt: range(o) } }, { $facet: {
      states: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      types: [{ $group: { _id: '$type', count: { $sum: 1 } } }],
      timing: [{ $match: { status: 'resolved' } }, { $set: { resolvedAt: { $min: { $map: { input: { $filter: { input: '$investigation', as: 'event', cond: { $eq: ['$$event.status', 'resolved'] } } }, as: 'event', in: '$$event.at' } } } } }, { $group: { _id: null, minutesToResolve: { $avg: delay('createdAt', 'resolvedAt') } } }]
    } }]),
    aggregate(Organization, [{ $unwind: '$history' }, { $match: { 'history.at': range(o) } }, { $group: { _id: '$history.status', count: { $sum: 1 } } }]),
    Organization.countDocuments({ type: 'individual-volunteer', status: 'verified' }).maxTimeMS(5000)
  ]);
  return { approvedVolunteers, registeredAccounts: object(accounts), activeAccounts: Object.fromEntries(accounts.map(row => [row._id, row.active])), organizationStates: object(organizations), activeVolunteerAssignments: volunteers[0]?.count || 0, jobStates: jobs, incidents: incidents[0], verificationActivity: verification, note: 'Account/organization/active-assignment counts are current snapshots; job history retains 30 days, inbox 90 days. Provider completed means accepted by provider, not recipient delivery. Organization history is bounded by the source retention.' };
}
module.exports = { summary, scopes, range, aggregate, bucket, rate };
