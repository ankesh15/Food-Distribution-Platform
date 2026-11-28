const { errorName, writeLog } = require('./logger');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendError(res, error, fallback = 'Something went wrong. Please try again.') {
  if (error instanceof HttpError) return res.status(error.status).json({ message: error.message });
  if (error.name === 'CastError' || error.name === 'ValidationError') {
    return res.status(400).json({
      message: 'Invalid input',
      errors: Object.values(error.errors || {}).map(({ name, path }) => ({
        msg: name === 'CastError' ? 'Invalid field type' : 'Invalid field value', path
      }))
    });
  }
  if (error.name === 'VersionError') {
    return res.status(409).json({ message: 'This record changed. Refresh and try again.' });
  }
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) {
    writeLog('error', 'request_failed', { requestId: res.req?.id, error: errorName(error) });
  }
  return res.status(status).json({
    message: status === 500 ? fallback : status === 413 ? 'Request is too large' : 'Invalid request'
  });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  return sendError(res, error);
}

module.exports = { HttpError, sendError, errorHandler };
