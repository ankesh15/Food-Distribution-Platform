const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const Donation = require('../models/Donation');
const BackgroundJob = require('../models/BackgroundJob');
const FoodRequest = require('../models/FoodRequest');
const Notification = require('../models/Notification');
const User = require('../models/User');
const donations = require('../domains/donations/service');
const requests = require('../domains/requests/service');
const { inspectLegacy } = require('../../scripts/audit-legacy-data');

const fixturePassword = require('node:crypto').randomBytes(24).toString('hex');
let replica;
let donor;
let recipient;
const requestId = 'synthetic-request';

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({
    binary: { version: '8.2.6', downloadDir: '/tmp/food-mongo-binaries' },
    replSet: { count: 1, dbName: 'foodshare_phase5_test' }
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  [donor, recipient] = await User.create([
    { email: 'donor@phase5.example.invalid', role: 'donor', isVerified: true, password: fixturePassword, profile: { firstName: 'Test', lastName: 'Donor' } },
    { email: 'recipient@phase5.example.invalid', role: 'recipient', isVerified: true, password: fixturePassword, profile: { firstName: 'Test', lastName: 'Recipient' } }
  ]);
});

afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

function donationFixture() {
  const now = Date.now();
  return {
    donor: donor._id, title: 'Fixture produce', description: 'Local test listing', foodType: 'produce',
    quantity: { amount: 1, unit: 'items' }, preparationDate: new Date(now - 3600000),
    expiryDate: new Date(now + 7200000), pickupWindow: { startTime: new Date(now - 60000), endTime: new Date(now + 3600000) },
    location: { address: { street: '1 Test Road', city: 'Pune', state: 'MH', zipCode: '411001' } }
  };
}

test('an inbox write failure rolls back a donation reservation on a replica set', async () => {
  const listing = await Donation.create(donationFixture());
  const emit = jest.fn();
  const io = { to: () => ({ emit }) };
  const inbox = jest.spyOn(Notification, 'insertMany').mockRejectedValueOnce(new Error('fixture write failure'));

  await expect(donations.change('claim', listing.id, recipient, io, requestId)).rejects.toThrow('fixture write failure');
  expect((await Donation.findById(listing.id)).status).toBe('available');
  expect(await Notification.countDocuments({ donationId: listing.id })).toBe(0);
  expect(await BackgroundJob.countDocuments({ donation: listing.id })).toBe(0);
  expect(emit).not.toHaveBeenCalled();

  inbox.mockRestore();
  await expect(donations.change('claim', listing.id, recipient, io, requestId)).resolves.toMatchObject({ status: 'claimed' });
  expect(await Notification.countDocuments({ donationId: listing.id })).toBe(2);
  expect(emit.mock.calls.filter(call => call[0] === 'notification')).toHaveLength(2);
  expect(await BackgroundJob.countDocuments({ donation: listing.id })).toBe(2);
});

test('an outbox write failure aborts both a replica-set claim and its inbox', async () => {
  const listing = await Donation.create(donationFixture());
  const queue = jest.spyOn(BackgroundJob, 'updateOne').mockRejectedValueOnce(new Error('fixture enqueue failure'));
  try {
    await expect(donations.change('claim', listing.id, recipient, null, requestId)).rejects.toThrow('fixture enqueue failure');
    expect((await Donation.findById(listing.id)).status).toBe('available');
    expect(await Notification.countDocuments({ donationId: listing.id })).toBe(0);
    expect(await BackgroundJob.countDocuments({ donation: listing.id })).toBe(0);
  } finally { queue.mockRestore(); }
});
test('a request participant change commits with its inbox records and never duplicates a lost race', async () => {
  const record = await FoodRequest.create({ title: 'Rice', quantity: '2 boxes', location: 'Fixture', recipient: recipient._id });
  const failedWrite = jest.spyOn(Notification, 'insertMany').mockRejectedValueOnce(new Error('fixture write failure'));
  await expect(requests.change(record.id, donor, 'committed', null, requestId)).rejects.toThrow('fixture write failure');
  expect((await FoodRequest.findById(record.id)).status).toBe('open');
  failedWrite.mockRestore();
  const results = await Promise.allSettled([
    requests.change(record.id, donor, 'committed', null, requestId),
    requests.change(record.id, donor, 'committed', null, requestId)
  ]);
  expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(results.find(result => result.status === 'rejected').reason.status).toBe(409);
  expect(await Notification.countDocuments({ requestId: record.id })).toBe(2);
});

test('schema constraints and the read-only legacy report preserve older records', async () => {
  await expect(new Donation({ ...donationFixture(), status: 'claimed' }).validate()).rejects.toMatchObject({
    errors: expect.objectContaining({ 'claimedBy.recipient': expect.anything() })
  });
  await expect(new Donation({ ...donationFixture(), tags: ['a'.repeat(41)] }).validate()).rejects.toThrow();
  const raw = mongoose.connection.db.collection('donations');
  const result = await raw.insertOne({ ...donationFixture(), status: 'claimed', allergens: ['none', 'wheat'] });
  const before = await raw.findOne({ _id: result.insertedId });
  const counts = await inspectLegacy(mongoose.connection.db);
  expect(counts).toMatchObject({ activeOrCompletedDonationsWithoutClaimant: 1, contradictoryAllergens: 1 });
  expect(await raw.findOne({ _id: result.insertedId })).toEqual(before);
});

test('replica-set rejection rolls back the hold when its incident cannot be recorded', async () => {
  const incidents = require('../domains/incidents/service');
  const Incident = require('../models/Incident');
  const listing = await Donation.create(donationFixture());
  await donations.change('claim', listing.id, recipient, null, requestId);
  const req = {
    body: { type: 'donation-rejection', donationId: listing.id, details: 'Synthetic incident in replica-set test.' },
    user: recipient, id: requestId, app: { get: () => null }
  };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const insert = jest.spyOn(Incident, 'updateOne').mockRejectedValueOnce(new Error('fixture write failure'));
  await expect(incidents.submit(req, res)).rejects.toThrow('fixture write failure');
  expect((await Donation.findById(listing.id).select('+safetyHold')).safetyHold).toBeUndefined();
  insert.mockRestore();
  await incidents.submit(req, res);
  expect(res.status).toHaveBeenCalledWith(201);
  expect(await Incident.countDocuments({ donation: listing._id })).toBe(1);
  expect(await Notification.countDocuments({ donationId: listing._id, title: 'Donation safety update' })).toBe(2);
});
