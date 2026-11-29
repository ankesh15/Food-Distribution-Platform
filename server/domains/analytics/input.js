const { HttpError } = require('../../utils/httpError');
const day = 86400000;
function options(query = {}, now = new Date()) {
  const allowed = ['from', 'to', 'interval', 'category', 'unit'];
  if (Object.keys(query).some(key => !allowed.includes(key))) throw new HttpError(400, 'Unknown analytics filter');
  const parse = (value, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new HttpError(400, 'Dates must be YYYY-MM-DD in UTC');
    const date = new Date(value);
    if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) throw new HttpError(400, 'Invalid calendar date');
    return date;
  };
  const today = new Date(now.toISOString().slice(0, 10));
  const from = parse(query.from, new Date(+today - 89 * day));
  const to = new Date(+parse(query.to, today) + day);
  if (from >= to || to - from > 366 * day || to > +today + day) throw new HttpError(400, 'Use an ordered date range of at most 366 days, ending today or earlier');
  const interval = query.interval ?? 'day';
  if (!['day', 'week', 'month'].includes(interval)) throw new HttpError(400, 'Invalid reporting interval');
  const { categories, units } = require('../../../shared/food-safety.json');
  if (query.category !== undefined && !categories.includes(query.category)) throw new HttpError(400, 'Invalid food category');
  if (query.unit !== undefined && !units.includes(query.unit)) throw new HttpError(400, 'Invalid measurement unit');
  return { from, to, interval, category: query.category, unit: query.unit };
}
module.exports = { options, day };
