const { HttpError } = require('../../utils/httpError');
const { validPoint } = require('../logistics/input');

const cache = new Map();
const pending = new Map();
function endpoint() {
  if (!process.env.FOODSHARE_OSRM_URL) return null;
  const value = new URL(process.env.FOODSHARE_OSRM_URL);
  if (value.protocol !== 'https:' || value.username || value.password || value.search || value.hash) {
    throw new Error('FOODSHARE_OSRM_URL must be a trusted HTTPS base URL without credentials');
  }
  return value;
}
async function decode(response) {
  if (!response.ok || !response.body) throw new Error('Provider unavailable');
  let bytes = 0;
  const chunks = [];
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 256 * 1024) throw new Error('Response limit exceeded');
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); }
}

async function road(from, to, { geometry = false } = {}) {
  if (!validPoint(from) || !validPoint(to)) throw new HttpError(400, 'Invalid route coordinates');
  const base = endpoint();
  if (!base) return null;
  const segment = point => point.map(value => value.toFixed(6)).join(',');
  base.pathname = `${base.pathname.replace(/\/$/, '')}/route/v1/driving/${segment(from)};${segment(to)}`;
  base.search = `overview=${geometry ? 'simplified' : 'false'}&geometries=geojson&steps=false`;
  const key = base.toString();
  if (cache.get(key)?.expires > Date.now()) return cache.get(key).result;
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= 8) throw new HttpError(503, 'Routing is busy. Try again shortly.');
  const work = (async () => {
    let result;
    // Read-only request may retry once after a transient transport/provider failure.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        result = await decode(await fetch(base, { signal: AbortSignal.timeout(3000), redirect: 'error' }));
        break;
      } catch {
        if (attempt === 1) { require('../../utils/metrics').failure('routing_failed'); throw new HttpError(502, 'Road routing is temporarily unavailable'); }
      }
    }
    if (['NoRoute', 'NoSegment'].includes(result.code)) return null;
    const route = result.routes?.[0];
    if (result.code !== 'Ok' || !Number.isFinite(route?.duration) || route.duration < 0 ||
        !Number.isFinite(route.distance) || route.distance < 0 ||
        (geometry && (route.geometry?.type !== 'LineString' || !Array.isArray(route.geometry.coordinates) ||
          route.geometry.coordinates.length < 2 || route.geometry.coordinates.length > 5000 ||
          !route.geometry.coordinates.every(validPoint)))) throw new HttpError(502, 'Invalid road route response');
    const value = { durationSeconds: route.duration, distanceMeters: route.distance,
      ...(geometry ? { coordinates: route.geometry.coordinates } : {}) };
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(key, { result: value, expires: Date.now() + 60_000 });
    return value;
  })();
  pending.set(key, work);
  try { return await work; } finally { pending.delete(key); }
}

module.exports = { road, endpoint, clearCache: () => cache.clear() };
