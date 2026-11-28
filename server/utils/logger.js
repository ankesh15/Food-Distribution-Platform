const { randomUUID } = require('node:crypto');

const errorTypes = new Set(['Error', 'TypeError', 'RangeError', 'MongoServerError', 'MongoNetworkError',
  'MongoServerSelectionError', 'MongooseServerSelectionError', 'ValidationError', 'CastError', 'VersionError']);

function errorName(error) {
  return errorTypes.has(error?.name) ? error.name : 'Error';
}

// Callers pass only operational metadata, without request headers, paths, bodies or raw errors.
function writeLog(level, event, fields = {}) {
  console[level](JSON.stringify({ level, event, time: new Date().toISOString(), ...fields }));
}

function requestLog(req, res, next) {
  const start = process.hrtime.bigint();
  req.id = randomUUID();
  res.set({ 'X-Request-Id': req.id, 'Cache-Control': 'no-store' });
  res.once('finish', () => {
    if (process.env.NODE_ENV === 'test') return;
    writeLog('info', 'request_completed', {
      requestId: req.id, method: req.method, status: res.statusCode,
      durationMs: Number(process.hrtime.bigint() - start) / 1e6
    });
  });
  next();
}

module.exports = { errorName, writeLog, requestLog };
