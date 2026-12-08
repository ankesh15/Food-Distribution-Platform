const Donation = require('../../models/Donation');
const Request = require('../../models/FoodRequest');
const { HttpError } = require('../../utils/httpError');
const { scopes, aggregate } = require('./service');
const { fit } = require('./forecast');
const { day } = require('./input');
async function forecast(actor, o, kind, now = new Date()) {
  if (!['demand', 'surplus'].includes(kind)) throw new HttpError(400, 'Choose demand or surplus');
  if (kind === 'demand' && !['recipient', 'admin'].includes(actor.role)) throw new HttpError(403, 'Demand forecasts require your recipient account');
  if (kind === 'surplus' && !['donor', 'admin'].includes(actor.role)) throw new HttpError(403, 'Surplus forecasts require your donor account');
  if (kind === 'demand' && !o.unit) throw new HttpError(400, 'Demand forecasts require one measurement unit');
  const today = new Date(now.toISOString().slice(0, 10));
  const to = new Date(Math.min(+today, +o.to));
  const scope = scopes(actor);
  const filter = { ...(kind === 'demand' ? scope.request : scope.donation), createdAt: { $gte: o.from, $lt: to },
    ...(o.category && { foodType: o.category }), ...(o.unit && { [kind === 'demand' ? 'structuredQuantity.unit' : 'quantity.unit']: o.unit }) };
  const rows = await aggregate(kind === 'demand' ? Request : Donation, [{ $match: filter }, { $group: {
    _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
    records: { $sum: 1 }, amount: { $sum: kind === 'demand' ? '$structuredQuantity.amount' : 1 }
  } }, { $sort: { _id: 1 } }]);
  const first = rows.length ? new Date(Math.max(+o.from, +new Date(rows[0]._id))) : to;
  const dates = Array.from({ length: Math.max(0, Math.ceil((to - first) / day)) }, (_, index) => new Date(+first + index * day).toISOString().slice(0, 10));
  const byDay = new Map(rows.map(row => [row._id, row.amount]));
  const result = fit(dates.map(date => byDay.get(date) || 0), { dates, observations: rows.reduce((sum, row) => sum + row.records, 0) });
  return { ...result, kind, unit: kind === 'demand' ? o.unit : 'listings', trainedAt: now,
    dataNote: 'Source records only; missing days after first observation mean zero recorded activity, not proof of zero real-world demand. Cancelled requests remain expressions of historical demand.',
    monitoring: { retrainedOn: 'bounded authenticated read; deterministic baselines recomputed from source', comparison: 'Compare holdout MAE/RMSE and coverage between reports; no silent external model replacement.' } };
}
module.exports = { forecast };
