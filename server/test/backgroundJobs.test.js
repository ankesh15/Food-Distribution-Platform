const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const runtime = require('./runtime');
const BackgroundJob = require('../models/BackgroundJob');
const Donation = require('../models/Donation');
const Notification = require('../models/Notification');
const UploadAsset = require('../models/UploadAsset');
const User = require('../models/User');
const { enqueue, processOne, health, ProviderUnavailable, maxAttempts, leaseMs } = require('../jobs/queue');
const { createHandlers } = require('../jobs/handlers');
const { createWorker } = require('../jobs/worker');
const { maintainDonations } = require('../jobs/maintenance');
const { cleanupAssets, purgeNotifications } = require('../jobs/retention');
const { queueAccountLink } = require('../jobs/accountDelivery');
const { sendAccountLink, sendPickupReminder } = require('../services/emailService');
const { verifyEmail, resetPassword } = require('../services/accountTokens');
const { tokenHash } = require('../config/security');
const { uploadDir, validateImages } = require('../middleware/upload');

jest.mock('../services/emailService', () => ({
  ...jest.requireActual('../services/emailService'),
  sendAccountLink: jest.fn(),
  sendPickupReminder: jest.fn()
}));

const hour = 60 * 60_000;
const day = 24 * hour;
const unique = label => `${label}:${randomUUID()}`;
const fetchJob = key => BackgroundJob.findById(key).lean();
const ready = (key, clock) => BackgroundJob.updateOne({ _id: key }, { $set: { availableAt: clock() } });
let donor;
let recipient;
beforeAll(async () => {
  await runtime.open();
  [donor, recipient] = await User.create([
    { email: 'jobs-donor@example.invalid', password: 'Test-only-password', role: 'donor', isVerified: true,
      profile: { firstName: 'Jobs', lastName: 'Donor' } },
    { email: 'jobs-recipient@example.invalid', password: 'Test-only-password', role: 'recipient', isVerified: true,
      profile: { firstName: 'Jobs', lastName: 'Recipient' } }
  ]);
});
afterEach(() => jest.restoreAllMocks());
afterAll(runtime.close);

function listing(at, extra = {}) {
  return {
    donor: donor._id, title: 'Synthetic fixture', description: 'Apples for collection', foodType: 'produce',
    quantity: { amount: 1, unit: 'items' }, preparationDate: new Date(+at - hour),
    expiryDate: new Date(+at + 2 * hour), pickupWindow: { startTime: new Date(+at + hour / 2), endTime: new Date(+at + hour) },
    location: { address: { street: '1 Private Test Road', city: 'Test City', state: 'Test State', zipCode: '12345' } }, ...extra
  };
}

test('provider outages back off exponentially and end at a bounded failed state', async () => {
  let now = new Date();
  const clock = () => now;
  const key = unique('retry');
  const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const handle = jest.fn().mockRejectedValue(new ProviderUnavailable('private fixture provider detail'));
  const handlers = { 'pickup-email': handle };
  await enqueue({ key, kind: 'pickup-email', at: now });
  for (let attempt = 1; attempt < maxAttempts; attempt++) {
    const delay = 30_000 * 2 ** (attempt - 1);
    await expect(processOne(handlers, { key, clock })).resolves.toMatchObject({ outcome: 'pending' });
    expect(await fetchJob(key)).toMatchObject({ attempts: attempt, availableAt: new Date(+now + delay) });
    await expect(processOne(handlers, { key, clock })).resolves.toBeNull();
    now = new Date(+now + delay);
  }
  await expect(processOne(handlers, { key, clock })).resolves.toMatchObject({ outcome: 'failed' });
  expect(await fetchJob(key)).toMatchObject({ state: 'failed', failure: 'provider_unavailable', attempts: maxAttempts });
  expect(handle).toHaveBeenCalledTimes(maxAttempts);
  expect(log.mock.calls.flat().join(' ')).not.toContain('private fixture');
  expect((await health(now)).failed).toBeGreaterThan(0);
});

test('only one duplicate worker executes a job and a stalled lease is recoverable', async () => {
  const now = new Date();
  const clock = () => now;
  const key = unique('lease');
  const job = { key, kind: 'pickup-email', at: now };
  await Promise.all([enqueue(job), enqueue(job)]);
  // The first process died after acquiring the lease and before performing its side effect.
  await BackgroundJob.updateOne({ _id: key }, { $set: {
    state: 'running', attempts: 1, leaseToken: 'crashed-worker', availableAt: new Date(+now - leaseMs)
  } });
  const handle = jest.fn().mockResolvedValue(undefined);
  const results = await Promise.all([
    processOne({ 'pickup-email': handle }, { key, clock }),
    processOne({ 'pickup-email': handle }, { key, clock })
  ]);
  expect(results.filter(Boolean)).toEqual([{ outcome: 'completed', kind: 'pickup-email' }]);
  expect(handle).toHaveBeenCalledTimes(1);
  expect(await fetchJob(key)).toMatchObject({ state: 'completed', attempts: 2 });
});

test('worker waits for in-flight work and can resume Mongo polling with Redis unavailable', async () => {
  const original = process.env.REDIS_URL;
  process.env.REDIS_URL = 'redis://127.0.0.1:1';
  const key = unique('running');
  await enqueue({ key, kind: 'pickup-email', at: new Date(0) });
  let release;
  let entered;
  const begun = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const handle = jest.fn(async () => { entered(); await gate; });
  const model = BackgroundJob.updateOne;
  const pollError = jest.spyOn(BackgroundJob, 'updateOne').mockRejectedValueOnce(new Error('synthetic Mongo outage'))
    .mockImplementation(function (...args) { return model.apply(this, args); });
  const worker = createWorker({ 'pickup-email': handle, 'donation-maintenance': () => {}, retention: () => {} }, { interval: 5 });
  try {
    worker.start();
    const keepAlive = setTimeout(() => {}, 1000);
    try { await begun; } finally { clearTimeout(keepAlive); }
    let stopped = false;
    const completion = worker.stop().then(() => { stopped = true; });
    expect(stopped).toBe(false);
    release();
    await completion;
    expect(handle).toHaveBeenCalledTimes(1);
    expect(pollError).toHaveBeenCalled();
    expect(worker.snapshot()).toMatchObject({ running: false, lastPollAt: expect.any(Date) });
    expect(await fetchJob(key)).toMatchObject({ state: 'completed' });
  } finally {
    release();
    await worker.stop();
    if (original === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = original;
  }
});

test('verification and recovery retry the same link with encrypted queue input and single-use authority', async () => {
  const email = 'encrypted-fixture@example.invalid';
  const account = await User.create({ email, password: 'Test-only-password', role: 'donor',
    profile: { firstName: 'Queue', lastName: 'Fixture' } });
  const clock = () => new Date();
  const handlers = createHandlers();
  sendAccountLink.mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await queueAccountLink(email, 'verify');
  const verification = await BackgroundJob.findOne({ kind: 'account-link', purpose: 'verify' })
    .sort({ createdAt: -1 }).select('+sealedEmail').lean();
  expect(JSON.stringify(verification)).not.toContain(email);
  await expect(processOne(handlers, { key: verification._id })).resolves.toMatchObject({ outcome: 'pending' });
  await ready(verification._id, clock);
  await expect(processOne(handlers, { key: verification._id })).resolves.toMatchObject({ outcome: 'completed' });
  expect(sendAccountLink.mock.calls[0][2]).toEqual(sendAccountLink.mock.calls[1][2]);
  const token = new URLSearchParams(new URL(sendAccountLink.mock.calls[0][2]).hash.slice(1)).get('token');
  expect((await User.findById(account.id).select('+verification')).verification.hash).toEqual(tokenHash(token));
  expect((await BackgroundJob.findById(verification._id).select('+sealedEmail')).sealedEmail).toBeUndefined();
  expect(await verifyEmail(token, 'Verified-test-password')).toBeTruthy();
  expect(await verifyEmail(token, 'Verified-test-password')).toBeNull();

  sendAccountLink.mockReset().mockResolvedValue(false);
  await queueAccountLink(email, 'reset');
  const recovery = await BackgroundJob.findOne({ kind: 'account-link', purpose: 'reset' }).sort({ createdAt: -1 }).lean();
  await processOne(handlers, { key: recovery._id });
  const resetToken = new URLSearchParams(new URL(sendAccountLink.mock.calls[0][2]).hash.slice(1)).get('token');
  expect(await resetPassword(resetToken, 'Reset-test-password')).toBeTruthy();
  await ready(recovery._id, clock);
  await expect(processOne(handlers, { key: recovery._id })).resolves.toMatchObject({ outcome: 'skipped' });
  expect(sendAccountLink).toHaveBeenCalledTimes(1);
  expect(await resetPassword(resetToken, 'Reset-test-password')).toBeNull();
});

test('maintenance expires listings, detects overdue claims and deduplicates private reminders', async () => {
  const now = new Date();
  const clock = () => now;
  const dropped = await Donation.create(listing(now));
  const overdue = await Donation.create(listing(now, { status: 'claimed', claimedBy: { recipient: recipient._id, claimedAt: now } }));
  const upcoming = await Donation.create(listing(now, { status: 'claimed', claimedBy: { recipient: recipient._id, claimedAt: now } }));
  await Donation.updateMany({ _id: { $in: [dropped._id, overdue._id] } },
    { $set: { expiryDate: new Date(+now - 1000), 'pickupWindow.endTime': new Date(+now - 2000) } });
  await maintainDonations({}, clock);
  await maintainDonations({}, clock);
  expect((await Donation.findById(dropped.id)).status).toBe('expired');
  expect(await Donation.findById(overdue.id)).toMatchObject({ status: 'expired', claimedBy: { recipient: recipient._id } });
  const jobs = await BackgroundJob.find({ donation: { $in: [overdue._id, upcoming._id] }, kind: 'inbox' }).lean();
  expect(jobs.map(job => job.event).sort()).toEqual(['expiry', 'expiry', 'overdue', 'overdue', 'pickup']);
  const emit = jest.fn();
  const io = { to: jest.fn(() => ({ emit })) };
  const handlers = createHandlers(io);
  for (const job of jobs) await processOne(handlers, { key: job._id, clock: () => new Date() });
  for (const job of jobs) {
    await BackgroundJob.updateOne({ _id: job._id }, { $set: { state: 'pending', availableAt: now } });
    await processOne(handlers, { key: job._id, clock });
  }
  expect(await Notification.countDocuments({ donationId: { $in: [overdue._id, upcoming._id] } })).toBe(5);
  expect(emit).toHaveBeenCalledTimes(5);
  expect(JSON.stringify(emit.mock.calls)).not.toMatch(/Private Test Road|example\.invalid|Synthetic fixture/);
});

test('retention keeps live files, removes managed orphans and refuses an attachment during cleanup', async () => {
  const now = new Date();
  const old = new Date(+now - 8 * day);
  const names = Array.from({ length: 4 }, () => `donation-${randomUUID()}.png`);
  await fs.mkdir(uploadDir, { recursive: true });
  for (const name of names) {
    await fs.writeFile(path.join(uploadDir, name), 'synthetic image bytes');
    await fs.utimes(path.join(uploadDir, name), old, old);
  }
  await UploadAsset.insertMany(names.slice(0, 3).map(filename => ({ filename, owner: donor._id, createdAt: old })));
  await Donation.create(listing(now, { images: [{ url: `/uploads/${names[0]}` }] }));
  await validateImages([{ url: `/uploads/${names[1]}` }], donor._id);
  await UploadAsset.updateOne({ filename: names[2] }, { $set: { cleanupStartedAt: new Date(+now - hour) } });
  await expect(validateImages([{ url: `/uploads/${names[2]}` }], donor._id)).rejects.toMatchObject({ status: 400 });
  await cleanupAssets(now);
  await cleanupAssets(now);
  expect((await fs.readdir(uploadDir)).sort()).toEqual(names.slice(0, 2).sort());
  expect(await UploadAsset.countDocuments({ filename: { $in: names } })).toBe(2);
  const notes = await Notification.insertMany([
    { user: donor._id, title: 'old', message: 'fixture', createdAt: new Date(+now - 91 * day) },
    { user: donor._id, title: 'new', message: 'fixture', createdAt: now }
  ]);
  await purgeNotifications(now);
  expect(await Notification.findById(notes[0]._id)).toBeNull();
  expect(await Notification.findById(notes[1]._id)).not.toBeNull();
});

test('delivery rechecks email consent after a retry was already scheduled', async () => {
  const now = new Date();
  const donation = await Donation.create(listing(now, { status: 'claimed', claimedBy: { recipient: recipient._id, claimedAt: now } }));
  const key = unique('preference');
  await enqueue({ key, kind: 'pickup-email', donation: donation._id, user: recipient._id });
  const environment = ['EMAIL_HOST', 'EMAIL_USER', 'EMAIL_PASS'];
  environment.forEach(name => { process.env[name] = 'fixture.invalid'; });
  try {
    sendPickupReminder.mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(processOne(createHandlers(), { key })).resolves.toMatchObject({ outcome: 'pending' });
    await User.updateOne({ _id: recipient._id }, { $set: { 'preferences.emailNotifications': false } });
    await ready(key, () => new Date());
    await expect(processOne(createHandlers(), { key })).resolves.toMatchObject({ outcome: 'skipped' });
    expect(sendPickupReminder).toHaveBeenCalledTimes(1);
  } finally {
    environment.forEach(name => { delete process.env[name]; });
  }
});
