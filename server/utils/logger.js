const { randomUUID } = require('node:crypto');
const metrics = require('./metrics');

const errorTypes = new Set(['Error', 'TypeError', 'RangeError', 'MongoServerError', 'MongoNetworkError',
  'MongoServerSelectionError', 'MongooseServerSelectionError', 'ValidationError', 'CastError', 'VersionError']);

function errorName(error) {
  return errorTypes.has(error?.name) ? error.name : 'Error';
}

// Callers pass only operational metadata, without request headers, paths, bodies or raw errors.
function writeLog(level, event, fields = {}) {
  const allowed = new Set(['type', 'outcome', 'requestId', 'actor', 'target', 'session', 'method', 'status', 'durationMs', 'error', 'signal', 'kind', 'attempt', 'failure', 'count', 'eventType', 'jobId', 'endpoint']);
  const safe = Object.fromEntries(Object.entries(fields).filter(([key, value]) => allowed.has(key) && ['string', 'number', 'boolean'].includes(typeof value)).map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 200) : value]));
  metrics.failure(event);
  console[['info', 'warn', 'error'].includes(level) ? level : 'info'](JSON.stringify({ level, event, service: 'foodshare', time: new Date().toISOString(), ...safe }));
}

function requestLog(req, res, next) {
  const start = process.hrtime.bigint();
  req.id = randomUUID();
  res.set({ 'X-Request-Id': req.id, 'Cache-Control': 'no-store' });
  res.once('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    metrics.observe(res.statusCode, durationMs);
    if (process.env.NODE_ENV === 'test') return;
    writeLog('info', 'request_completed', {
      requestId: req.id, method: req.method, status: res.statusCode,
      durationMs, endpoint: typeof req.route?.path === 'string' ? req.route.path : 'unmatched'
    });
  });
  next();
}

module.exports = { errorName, writeLog, requestLog };
