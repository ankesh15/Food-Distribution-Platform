const path = require('path');
if (!['test', 'production'].includes(process.env.NODE_ENV)) require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { loadSecrets, runtime } = require('./config/runtime');
loadSecrets();
const limits = runtime();
require('./config/accountPolicy').emailVerificationRequired();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const http = require('http');
const socketIo = require('socket.io');
const { requestLog, writeLog, errorName } = require('./utils/logger');
const { errorHandler } = require('./utils/httpError');
const { createWorker } = require('./jobs/worker');
const { createHandlers } = require('./jobs/handlers');
const { origins: allowedOrigins } = require('./config/httpSecurity');
const { socketOptions, secureSockets } = require('./services/socketSecurity');
const { hasAdminKeys } = require('./services/adminMfa');
const { foodSafetyPolicy, verificationDocumentKey } = require('./config/foodSafety');
foodSafetyPolicy();
verificationDocumentKey();
const app = express();
const server = http.createServer(app);
server.requestTimeout = limits.requestTimeout;
server.headersTimeout = Math.min(limits.headersTimeout, limits.requestTimeout);
server.keepAliveTimeout = 5000;
server.maxRequestsPerSocket = 1000;
let stopping = false;
let starting;
let shutdownTask;
app.set('query parser', 'simple');
if (process.env.TRUST_PROXY_HOPS) {
  const hops = Number(process.env.TRUST_PROXY_HOPS);
  if (!Number.isInteger(hops) || hops < 1 || hops > 5) throw new Error('TRUST_PROXY_HOPS must be an integer from 1 to 5');
  app.set('trust proxy', hops);
}
const io = socketIo(server, socketOptions(allowedOrigins));
secureSockets(io);
app.set('io', io);
const workerEnabled = process.env.BACKGROUND_WORKER_ENABLED ?? 'true';
if (!['true', 'false'].includes(workerEnabled)) throw new Error('BACKGROUND_WORKER_ENABLED must be true or false');
const jobHandlers = createHandlers(io);
const worker = createWorker(jobHandlers, { enabled: workerEnabled === 'true' });
app.set('jobHandlers', jobHandlers);
app.set('backgroundWorker', worker);
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: {
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org'],
    connectSrc: ["'self'", ...allowedOrigins, ...allowedOrigins.map(origin => origin.replace(/^http/, 'ws'))], objectSrc: ["'none'"], frameAncestors: ["'none'"]
  }
} }));
app.use('/api/', requestLog, (req, res, next) => {
  if (req.get('Origin') && !allowedOrigins.includes(req.get('Origin'))) {
    return res.status(403).json({ message: 'Request origin rejected' });
  }
  next();
});
app.use(cors({ origin: allowedOrigins, credentials: true, methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] }));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true, message: { message: 'Too many authentication attempts. Try again in 15 minutes.' } });
app.use(['/api/auth/login', '/api/auth/register', '/api/users/password'], authLimiter);
app.use('/api/auth/refresh', rateLimit({ windowMs: 60000, max: 120, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many session refresh requests. Try again later.' } }));
const recoveryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 12, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many account requests. Try again later.' } });
app.use(['/api/auth/forgot-password', '/api/auth/resend-verification', '/api/auth/reset-password', '/api/auth/verify-email', '/api/auth/email'], recoveryLimiter);
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, max: process.env.NODE_ENV === 'production' ? 600 : 2000, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests. Please try again later.' } }));
app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb', parameterLimit: 50 }));
function invalidKeys(value, depth = 0) {
  if (!value || typeof value !== 'object') return false;
  if (depth > 20) return true;
  return Object.entries(value).some(([key, child]) =>
    /[.$[\]]/u.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key) || invalidKeys(child, depth + 1));
}
app.use('/api/', (req, res, next) => {
  if (Array.isArray(req.body) || invalidKeys(req.body) || invalidKeys(req.query)) return res.status(400).json({ message: 'Invalid input structure' });
  req.body ??= {};
  next();
});
app.use('/uploads', helmet.crossOriginResourcePolicy({ policy: 'cross-origin' }), require('./routes/uploads'));
app.get('/api/health', async (req, res) => {
  let ready = !stopping && mongoose.connection.readyState === 1;
  if (ready) {
    let timer;
    try {
      await Promise.race([
        mongoose.connection.db.admin().command({ ping: 1, maxTimeMS: 1000 }),
        new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('Readiness deadline')), 1500); })
      ]);
    } catch { ready = false; }
    finally { clearTimeout(timer); }
  }
  res.status(ready ? 200 : 503).json({ status: ready ? 'OK' : 'degraded', database: ready ? 'connected' : 'unavailable', timestamp: new Date().toISOString() });
});
app.get('/api/live', (req, res) => res.json({ status: 'OK' }));
app.use('/api/auth', require('./domains/auth/routes'));
app.use('/api/users', require('./domains/users/routes'));
app.use('/api/analytics', require('./domains/analytics/routes'));
require('./domains/logistics/tracking').osrmBase();
app.use('/api/deliveries', require('./domains/logistics/routes'));
require('./domains/matching/scoring').weights();
app.use('/api/matching', require('./domains/matching/routes'));
app.use('/api/donations', require('./domains/donations/routes'));
app.use('/api/incidents', require('./domains/incidents/routes').router);
app.use('/api/organizations', require('./domains/organizations/routes'));
app.use('/api/admin', require('./domains/admin/routes'));
app.use('/api/notifications', require('./domains/notifications/routes'));
app.use('/api/requests', require('./domains/requests/routes'));
app.get('/api/stats/public', async (req, res, next) => {
  try {
    const User = require('./models/User');
    const Donation = require('./models/Donation');
    const [totalDonors, totalRecipients, totalDonations, completedDonations] = await Promise.all([
      User.countDocuments({ role: 'donor', isActive: true }), User.countDocuments({ role: 'recipient', isActive: true }), Donation.countDocuments(), Donation.countDocuments({ status: 'completed' })
    ]);
    res.json({ totalDonors, totalRecipients, totalDonations, completedDonations, successRate: totalDonations ? Math.round(completedDonations / totalDonations * 100) : 0 });
  } catch (error) { next(error); }
});
app.use('/api', (req, res) => res.status(404).json({ message: 'Route not found' }));
if (process.env.NODE_ENV === 'production') {
  const build = path.join(__dirname, '..', 'client', 'build');
  app.use(express.static(build, { index: false, maxAge: '1h', setHeaders(res, file) {
    if (['service-worker.js', 'manifest.json', 'offline.html'].includes(path.basename(file))) res.setHeader('Cache-Control', 'no-cache');
  } }));
  app.use('/static', (req, res) => res.status(404).json({ message: 'Asset not found' }));
  app.get('/{*path}', (req, res, next) => res.sendFile(path.join(build, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }, error => error && next(error)));
}
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));
app.use(errorHandler);

async function boot() {
  if (process.env.NODE_ENV === 'production') {
    if (!hasAdminKeys()) throw new Error('Administrator MFA configuration is required in production');
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000, socketTimeoutMS: 15000, maxPoolSize: limits.poolSize, waitQueueTimeoutMS: 5000 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  await require('./config/accountIndexes').checkAccountIndexes(mongoose.connection.db.collection('users'));
  if (stopping) return;
  await new Promise((resolve, reject) => {
    const onError = error => reject(error);
    server.once('error', onError);
    server.listen(runtime().port, () => {
      server.off('error', onError);
      resolve();
    });
  });
  if (!stopping) worker.start();
  writeLog('info', 'server_started');
}

function start() {
  return starting ??= boot();
}

function shutdown() {
  stopping = true;
  return shutdownTask ??= (async () => {
    await starting?.catch(() => {});
    const drained = worker.stop();
    try {
      await new Promise((resolve, reject) => {
        io.close(error => {
          if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
          else resolve();
        }).catch(reject);
      });
    } finally {
      await drained;
      await mongoose.disconnect();
    }
  })();
}

if (require.main === module) {
  start().catch(error => {
    writeLog('error', 'server_start_failed', { error: errorName(error) });
    process.exitCode = 1;
    return shutdown().catch(failure => writeLog('error', 'server_shutdown_failed', { error: errorName(failure) }));
  });
  function stop(signal) {
    if (stopping) return;
    writeLog('info', 'server_stopping', { signal });
    const timer = setTimeout(() => {
      writeLog('error', 'server_shutdown_timeout');
      process.exit(1);
    }, limits.shutdownTimeout);
    timer.unref();
    shutdown().then(() => writeLog('info', 'server_stopped')).catch(error => {
      writeLog('error', 'server_shutdown_failed', { error: errorName(error) });
      process.exitCode = 1;
    }).finally(() => clearTimeout(timer));
  }
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => stop(signal));
}
module.exports = app;
module.exports.server = server;
module.exports.start = start;
module.exports.shutdown = shutdown;
