// Explicitly synthetic; never imports application configuration, connects a database or publishes a model.
const { fit } = require('../server/domains/analytics/forecast');
let seed = 731;
function random() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const dates = Array.from({ length: 140 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
const values = dates.map((_, index) => Math.max(0, 20 + index % 7 * 3 + Math.round((random() - .5) * 6)));
console.log(JSON.stringify({ label: 'EXPERIMENTAL SYNTHETIC FIXTURE — NOT AN OPERATIONAL FORECAST', seed: 731, result: fit(values, { dates, observations: 560, experimental: true }) }, null, 2));
