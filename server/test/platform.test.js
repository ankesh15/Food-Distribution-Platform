const request = require('supertest');
const { origin, adminCode, cookie, authPost } = require('./authFixtures');
const Session = require('../models/Session');
const sharp = require('sharp');
const User = require('../models/User');
const Donation = require('../models/Donation');
const Notification = require('../models/Notification');
const app = require('../index');
const runtime = require('./runtime');
const { io: socketClient } = require('socket.io-client');
const { geocodeAddress } = require('../utils/geocoder');
const { sendPickupReminderSMS } = require('../services/smsService');
const { sendDonationNotification } = require('../services/emailService');
const { processOne } = require('../jobs/queue');
const BackgroundJob = require('../models/BackgroundJob');
const { maintainDonations } = require('../jobs/maintenance');
const { gzipSync } = require('node:zlib');
jest.mock('../utils/geocoder', () => ({ ...jest.requireActual('../utils/geocoder'), geocodeAddress: jest.fn() }));
jest.mock('../services/smsService', () => ({ ...jest.requireActual('../services/smsService'), sendPickupReminderSMS: jest.fn() }));
jest.mock('../services/emailService', () => ({ ...jest.requireActual('../services/emailService'), sendDonationNotification: jest.fn() }));
let donor, otherDonor, recipient, otherRecipient, admin;
const auth = actor => ({ Authorization: `Bearer ${actor.accessToken}` });
const payload = overrides => ({
  title: 'Community harvest', description: 'Fresh produce packed for collection', foodType: 'produce', quantity: { amount: 4, unit: 'kilograms' },
  preparationDate: new Date(Date.now() - 3600000).toISOString(), expiryDate: new Date(Date.now() + 86400000).toISOString(),
  pickupWindow: { startTime: new Date(Date.now() - 600000).toISOString(), endTime: new Date(Date.now() + 3600000).toISOString() },
  location: { address: { street: '12 Community Lane', city: 'Pune', state: 'MH', zipCode: '411001', country: 'India' }, coordinates: { type: 'Point', coordinates: [73.85, 18.52] } }, ...overrides
});
async function register(name, role) {
  const email = `${name}@example.com`;
  const password = 'Strong-password-123';
  const response = await authPost(app, 'register').send({ email, password, firstName: name, lastName: 'Community', phone: '+919876543210', role }).expect(201);
  return { ...response.body, cookie: cookie(response) };
}
async function create(overrides, actor = donor) { return (await request(app).post('/api/donations').set(auth(actor)).send(payload(overrides)).expect(201)).body.donation; }
function claim(d, actor = recipient) { return request(app).post(`/api/donations/${d._id}/claim`).set(auth(actor)); }
beforeAll(async () => {
  await runtime.open();
  donor = await register('donor', 'donor'); otherDonor = await register('otherdonor', 'donor');
  recipient = await register('recipient', 'recipient'); otherRecipient = await register('otherrecipient', 'recipient');
  await User.create({ email: 'operator@example.com', password: 'Strong-password-123', role: 'admin', isVerified: true, profile: { firstName: 'Platform', lastName: 'Operator' } });
  admin = (await authPost(app, 'login').send({ email: 'operator@example.com', password: 'Strong-password-123', code: adminCode() }).expect(200)).body;
});
afterAll(async () => { await app.shutdown(); await runtime.close(); });

describe('Authentication, sessions and administrative permissions', () => {
  test('self-registration cannot create an administrator', async () => {
    await authPost(app, 'register').send({ email: 'attacker@example.com', password: 'Strong-password-123', firstName: 'A', lastName: 'B', role: 'admin' }).expect(400);
  });
  test('validation never reflects a supplied password', async () => {
    const response = await authPost(app, 'register').send({ password: 'secret' }).expect(400);
    expect(JSON.stringify(response.body)).not.toContain('secret');
  });
  test('password hashes and refresh credentials are never in the public user', async () => {
    expect(donor.user.password).toBeUndefined(); expect(donor.user.refreshToken).toBeUndefined();
    const stored = await User.findById(donor.user._id).select('+password');
    const device = await Session.findById(donor.sessionId).select('+refreshHash');
    expect(stored.password).toMatch(/^\$2[aby]\$/);
    expect(device.refreshHash).toHaveLength(64);
    expect(donor.cookie).not.toContain(device.refreshHash);
    expect(donor.refreshToken).toBeUndefined();
  });
  test('invalid credentials and malformed bearer tokens are rejected', async () => {
    await authPost(app, 'login').send({ email: 'donor@example.com', password: 'wrong-password' }).expect(401);
    await request(app).get('/api/users/profile').set('Authorization', 'Bearer invalid').expect(401);
  });
  test('the updated parser accepts a valid compressed JSON request', async () => {
    const body = gzipSync(JSON.stringify({ email: 'donor@example.com', password: 'Strong-password-123' }));
    await authPost(app, 'login').type('json').set('Content-Encoding', 'gzip').serialize(() => body).send({}).expect(200);
  });
  test('concurrent valid sign-ins create independent device credentials without a server error', async () => {
    await register('parallel', 'donor');
    const login = () => authPost(app, 'login').send({ email: ' PARALLEL@example.com ', password: 'Strong-password-123' });
    const results = await Promise.all([login(), login()]);
    expect(results.map(response => response.status)).toEqual([200, 200]);
    const refreshes = await Promise.all(results.map(response => authPost(app, 'refresh').set('Cookie', cookie(response))));
    expect(refreshes.map(response => response.status)).toEqual([200, 200]);
  });
  test('refresh rotates immediately and rejects replay, including simultaneous requests', async () => {
    const actor = await register('refresh', 'donor');
    const results = await Promise.all([1, 2].map(() => authPost(app, 'refresh').set('Cookie', actor.cookie)));
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const fresh = results.find(r => r.status === 200);
    expect(cookie(fresh)).not.toBe(actor.cookie);
    expect(results.find(r => r.status === 409).headers['set-cookie']).toBeUndefined();
    const next = await authPost(app, 'refresh').set('Cookie', cookie(fresh)).expect(200);
    await authPost(app, 'refresh').set('Cookie', actor.cookie).expect(409);
    await Session.updateOne({ _id: actor.sessionId }, { $set: { 'retired.$[].until': new Date(Date.now() - 1000) } });
    await authPost(app, 'refresh').set('Cookie', actor.cookie).expect(401);
    await request(app).get('/api/users/profile').set(auth(next.body)).expect(401);
  });
  test('logout revokes both access and refresh tokens', async () => {
    const actor = await register('logout', 'donor');
    await authPost(app, 'logout').set('Cookie', actor.cookie).expect(204);
    await request(app).get('/api/users/profile').set(auth(actor)).expect(401);
    await authPost(app, 'refresh').set('Cookie', actor.cookie).expect(401);
  });
  test('password changes invalidate prior sessions and require the new password', async () => {
    const actor = await register('password', 'donor');
    await request(app).put('/api/users/password').set(auth(actor)).send({ currentPassword: 'incorrect', newPassword: 'New-password-123' }).expect(400);
    await request(app).put('/api/users/password').set(auth(actor)).send({ currentPassword: 'Strong-password-123', newPassword: 'New-password-123' }).expect(200);
    await request(app).get('/api/users/profile').set(auth(actor)).expect(401);
    await authPost(app, 'refresh').set('Cookie', actor.cookie).expect(401);
    await authPost(app, 'login').send({ email: 'password@example.com', password: 'New-password-123' }).expect(200);
  });
  test('nested profile validation, clearing optional fields and role whitelist work', async () => {
    await request(app).put('/api/users/profile').set(auth(donor)).send({ profile: { firstName: '' } }).expect(400);
    const res = await request(app).put('/api/users/profile').set(auth(donor)).send({ role: 'admin', isActive: false, profile: { phone: '', organization: '' } }).expect(200);
    expect(res.body.user.role).toBe('donor'); expect(res.body.user.isActive).toBe(true); expect(res.body.user.profile.phone).toBe('');
  });
  test.each(['donor', 'recipient'])('%s cannot access admin resources', async role => {
    const actor = role === 'donor' ? donor : recipient;
    await request(app).get('/api/admin/users').set(auth(actor)).expect(403);
    await request(app).get('/api/admin/stats').set(auth(actor)).expect(403);
  });
  test('administrator accounts cannot be deactivated through the application', async () => {
    await request(app).patch(`/api/admin/users/${admin.user._id}/status`).set(auth(admin)).send({ isActive: false }).expect(403);
  });
  test('deactivation and reactivation do not resurrect earlier sessions', async () => {
    const actor = await register('deactivate', 'recipient');
    for (const isActive of [false, true]) await request(app).patch(`/api/admin/users/${actor.user._id}/status`).set(auth(admin)).send({ isActive }).expect(200);
    await request(app).get('/api/users/profile').set(auth(actor)).expect(401);
    await authPost(app, 'refresh').set('Cookie', actor.cookie).expect(401);
  });
});
describe('Donation lifecycle, validation and real MongoDB contention', () => {
  test('unauthenticated and wrong-role creation is blocked', async () => {
    await request(app).post('/api/donations').send(payload()).expect(401);
    await request(app).post('/api/donations').set(auth(recipient)).send(payload()).expect(403);
  });
  test('creation cannot assign a claimant, status, owner or notification flags', async () => {
    const d = await create({ status: 'completed', donor: recipient.user._id, claimedBy: { recipient: recipient.user._id }, notifications: { emailSent: true } });
    expect(d.status).toBe('available'); expect(d.donor._id).toBe(donor.user._id); expect(d.claimedBy?.recipient).toBeUndefined(); expect(d.notifications.emailSent).toBe(false);
  });
  test.each([
    { quantity: { amount: -1, unit: 'items' } }, { quantity: { amount: 1, unit: 'invalid' } },
    { expiryDate: 'invalid' }, { expiryDate: new Date(Date.now() - 86400000).toISOString() },
    { quantity: { amount: 'Infinity', unit: 'items' } },
    { pickupWindow: { startTime: new Date(Date.now() + 3600000), endTime: new Date() } },
    { location: { address: { street: 'A', city: 'B', state: 'C', zipCode: '123' }, coordinates: { type: 'Point', coordinates: [181, 91] } } },
    { images: [{ url: 'javascript:alert(1)' }] }
  ])('rejects invalid donation data %#', async overrides => {
    await request(app).post('/api/donations').set(auth(donor)).send(payload(overrides)).expect(400);
  });
  test('standalone listing delivery intent survives an enqueue failure and is reconciled', async () => {
    const missing = jest.spyOn(BackgroundJob, 'updateOne').mockRejectedValueOnce(new Error('synthetic queue interruption'));
    let created;
    try {
      created = await create();
      expect(created.pendingDelivery).toBeUndefined();
      expect(await BackgroundJob.findById(`listing:${created._id}`)).toBeNull();
      expect((await Donation.findById(created._id).select('+pendingDelivery')).pendingDelivery.listing).toBe(true);
    } finally { missing.mockRestore(); }
    await maintainDonations({}, () => new Date());
    expect(await BackgroundJob.findById(`listing:${created._id}`)).toMatchObject({ kind: 'listing-fanout', state: 'pending' });
    expect((await Donation.findById(created._id).select('+pendingDelivery')).pendingDelivery?.listing).toBeUndefined();
  });
  test('nearby alert consent is explicit and profile input is validated', async () => {
    const actor = await register('nearbyconsent', 'recipient');
    const before = await request(app).get('/api/users/profile').set(auth(actor)).expect(200);
    expect(before.body.user.preferences.nearbyDonationAlerts).toBe(false);
    await request(app).put('/api/users/profile').set(auth(actor))
      .send({ preferences: { nearbyDonationAlerts: 'true' } }).expect(400);
    const updated = await request(app).put('/api/users/profile').set(auth(actor))
      .send({ preferences: { nearbyDonationAlerts: true } }).expect(200);
    expect(updated.body.user.preferences).toMatchObject({ nearbyDonationAlerts: true, shareNearby: false });
  });
  test('nonowner edits and deletes are rejected', async () => {
    const d = await create();
    await request(app).put(`/api/donations/${d._id}`).set(auth(otherDonor)).send({ title: 'Stolen' }).expect(403);
    await request(app).delete(`/api/donations/${d._id}`).set(auth(otherDonor)).expect(403);
  });
  test('concurrent claims have exactly one winner', async () => {
    const d = await create();
    const responses = await Promise.all([claim(d), claim(d, otherRecipient)]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    const stored = await Donation.findById(d._id); expect(stored.status).toBe('claimed');
    const notifications = await Notification.find({ donationId: d._id }); expect(notifications).toHaveLength(2);
  });
  test('standalone retains a claim and retries an inbox write without disclosing the listing title', async () => {
    const listing = await create();
    const inbox = jest.spyOn(Notification, 'insertMany').mockRejectedValueOnce(new Error('synthetic failure'));
    try {
      await claim(listing).expect(200);
      expect((await Donation.findById(listing._id)).status).toBe('claimed');
      expect(await Notification.countDocuments({ donationId: listing._id })).toBe(0);
      const jobs = await BackgroundJob.find({ donation: listing._id, kind: 'workflow-inbox' }).lean();
      expect(jobs).toHaveLength(2);
      expect(JSON.stringify(jobs)).not.toContain(listing.title);
      for (const job of jobs) {
        await processOne(app.get('jobHandlers'), { key: job._id });
        await expect(processOne(app.get('jobHandlers'), { key: job._id })).resolves.toBeNull();
      }
      expect(await Notification.countDocuments({ donationId: listing._id })).toBe(2);
    } finally { inbox.mockRestore(); }
  });
  test('claim racing an edit cannot revert a claim or transfer ownership', async () => {
    const d = await create();
    const [claimed, edited] = await Promise.all([claim(d), request(app).put(`/api/donations/${d._id}`).set(auth(donor)).send({ title: 'New title', status: 'available', claimedBy: {} })]);
    expect(claimed.status).toBe(200); expect([200, 409]).toContain(edited.status);
    expect((await Donation.findById(d._id)).status).toBe('claimed');
  });
  test('pickup and cancellation racing have exactly one valid successor', async () => {
    const d = await create(); await claim(d).expect(200);
    const results = await Promise.all([request(app).post(`/api/donations/${d._id}/pickup`).set(auth(recipient)), request(app).post(`/api/donations/${d._id}/cancel`).set(auth(donor))]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect(['picked-up', 'cancelled']).toContain((await Donation.findById(d._id)).status);
  });
  test('claimant-only pickup, completion and terminal cancellation rules hold', async () => {
    const d = await create(); await claim(d).expect(200);
    await request(app).post(`/api/donations/${d._id}/pickup`).set(auth(otherRecipient)).expect(403);
    await request(app).post(`/api/donations/${d._id}/complete`).set(auth(recipient)).expect(409);
    await request(app).post(`/api/donations/${d._id}/pickup`).set(auth(recipient)).expect(200);
    await request(app).post(`/api/donations/${d._id}/pickup`).set(auth(recipient)).expect(409);
    await request(app).post(`/api/donations/${d._id}/cancel`).set(auth(donor)).expect(409);
    await request(app).post(`/api/donations/${d._id}/complete`).set(auth(recipient)).expect(200);
    await request(app).delete(`/api/donations/${d._id}`).set(auth(donor)).expect(409);
  });
  test('advance claims are allowed but early pickup is blocked', async () => {
    const d = await create({ pickupWindow: { startTime: new Date(Date.now() + 600000), endTime: new Date(Date.now() + 3600000) } });
    await claim(d).expect(200); await request(app).post(`/api/donations/${d._id}/pickup`).set(auth(recipient)).expect(409);
  });
  test('expired records are excluded from available discovery and claims', async () => {
    const d = await create(); await Donation.updateOne({ _id: d._id }, { $set: { expiryDate: new Date(Date.now() - 1000) } });
    await claim(d).expect(409);
    await request(app).put(`/api/donations/${d._id}`).set(auth(donor)).send({ expiryDate: new Date(Date.now() + 86400000) }).expect(409);
    const result = await request(app).get('/api/donations?status=available&limit=100').expect(200);
    expect(result.body.donations.map(item => item._id)).not.toContain(d._id);
  });
  test('legacy stored expired claims keep the claimant history and may be cancelled by the donor', async () => {
    const listing = await create();
    await claim(listing).expect(200);
    await Donation.updateOne({ _id: listing._id }, { $set: { status: 'expired' } });
    await request(app).delete(`/api/donations/${listing._id}`).set(auth(donor)).expect(409);
    await request(app).post(`/api/donations/${listing._id}/cancel`).set(auth(otherDonor)).expect(403);
    const response = await request(app).post(`/api/donations/${listing._id}/cancel`).set(auth(donor)).expect(200);
    expect(response.body.donation).toMatchObject({ status: 'cancelled', claimedBy: { recipient: recipient.user._id } });
  });
  test('an elapsed claim is expired across reads and can never be picked up', async () => {
    const actor = await register('elapsed', 'recipient');
    const d = await create();
    await claim(d, actor).expect(200);
    await Donation.updateOne({ _id: d._id }, { $set: { 'pickupWindow.endTime': new Date(Date.now() - 1000) } });
    const detail = await request(app).get(`/api/donations/${d._id}`).set(auth(actor)).expect(200);
    expect(detail.body.donation.status).toBe('expired');
    const history = await request(app).get('/api/users/claimed-donations?status=expired').set(auth(actor)).expect(200);
    expect(history.body.donations).toEqual([expect.objectContaining({ _id: d._id, status: 'expired' })]);
    const board = await request(app).get('/api/users/pickups').set(auth(actor)).expect(200);
    expect(board.body.donations).toHaveLength(0);
    const summary = await request(app).get('/api/users/summary').set(auth(actor)).expect(200);
    expect(summary.body.states).toEqual({ expired: 1 });
    await request(app).post(`/api/donations/${d._id}/pickup`).set(auth(actor)).expect(409);
    await request(app).post(`/api/donations/${d._id}/cancel`).set(auth(donor)).expect(200);
  });
  test('invalid collection shapes and conflicting allergens are rejected on create and edit', async () => {
    for (const invalid of [{ images: null }, { tags: 'single' }, { allergens: ['none', 'nuts'] }, { allergens: ['nuts', 'nuts'] }]) {
      await request(app).post('/api/donations').set(auth(donor)).send(payload(invalid)).expect(400);
    }
    const d = await create({ allergens: ['nuts', 'dairy'] });
    await request(app).put(`/api/donations/${d._id}`).set(auth(donor)).send({ images: null }).expect(400);
    await request(app).put(`/api/donations/${d._id}`).set(auth(donor)).send({ allergens: ['none', 'nuts'] }).expect(400);
    const current = await Donation.findById(d._id);
    expect(current.allergens).toEqual(['nuts', 'dairy']);
    const updated = await request(app).put(`/api/donations/${d._id}`).set(auth(donor)).send({ allergens: [] }).expect(200);
    expect(updated.body.donation.allergens).toEqual([]);
  });
  test('address edits use new geocoding results and discard stale points on provider failure', async () => {
    const d = await create();
    process.env.GOOGLE_MAPS_API_KEY = 'mock-provider-only';
    try {
      geocodeAddress.mockResolvedValueOnce({ latitude: 19.07, longitude: 72.87 });
      const update = (location, city) => request(app).put(`/api/donations/${d._id}`).set(auth(donor)).send({ location: { ...location, address: { ...location.address, city } } });
      const first = await update(d.location, 'Mumbai').expect(200);
      expect(first.body.donation.location.coordinates.coordinates).toEqual([72.87, 19.07]);
      geocodeAddress.mockRejectedValueOnce(new Error('Fixture provider is unavailable'));
      const second = await update(first.body.donation.location, 'Thane').expect(200);
      expect(second.body.donation.location.coordinates.coordinates).toEqual([0, 0]);
    } finally {
      delete process.env.GOOGLE_MAPS_API_KEY;
    }
  });
  test('radius discovery excludes unknown points and respects the requested radius', async () => {
    const coords = longitude => ({ ...payload().location, coordinates: { type: 'Point', coordinates: [longitude, 0] } });
    const near = await create({ title: 'Near point', location: coords(0.01) });
    const distant = await create({ title: 'Distant point', location: coords(40) });
    const unknown = await create({ title: 'Unknown point', location: coords(0) });
    const response = await request(app).post('/api/donations/search')
      .send({ latitude: 0, longitude: 0, maxDistance: 10, status: 'available' }).expect(200);
    const ids = response.body.donations.map(item => item._id);
    expect(ids).toContain(near._id);
    expect(ids).not.toContain(distant._id);
    expect(ids).not.toContain(unknown._id);
    const fromNull = await create({ location: { ...payload().location, coordinates: { type: 'Point', coordinates: null } } });
    expect(fromNull.location.coordinates.coordinates).toEqual([0, 0]);
  });
  test('nearby fan-out reaches more than one batch and respects consent and radius', async () => {
    sendDonationNotification.mockResolvedValue(true);
    const member = (n, coordinates, emailNotifications = true, nearbyDonationAlerts = true) => ({
      email: `listing-fixture-${n}@example.com`, password: 'unused-fixture-hash', role: 'recipient', isVerified: true,
      profile: { firstName: 'Test', lastName: 'Fixture', location: { coordinates } },
      preferences: { maxDistance: 10, emailNotifications, nearbyDonationAlerts }
    });
    try {
      await User.insertMany([
        ...Array.from({ length: 101 }, (_, n) => member(n, [73.85, 18.52])),
        member('far', [20, 20]), member('unsubscribed', [73.85, 18.52], false),
        member('no-consent', [73.85, 18.52], true, false), member('unknown', [0, 0])
      ]);
      const donation = await create({ title: 'Fixture listing fan-out' });
      const handlers = app.get('jobHandlers');
      for (let i = 0; i < 2; i += 1) await processOne(handlers, { key: `listing:${donation._id}` });
      const emails = await BackgroundJob.find({ donation: donation._id, kind: 'nearby-email' }).lean();
      expect(emails).toHaveLength(101);
      for (const email of emails) await processOne(handlers, { key: email._id });
      const addresses = sendDonationNotification.mock.calls.flatMap(([members]) => members.map(item => item.email));
      expect(addresses).toHaveLength(101);
      expect(addresses).toContain('listing-fixture-100@example.com');
      for (const excluded of ['unknown', 'far', 'unsubscribed', 'no-consent']) {
        expect(addresses).not.toContain(`listing-fixture-${excluded}@example.com`);
      }
      expect(await BackgroundJob.countDocuments({ donation: donation._id, kind: 'inbox', event: 'nearby' })).toBe(102);
    } finally { sendDonationNotification.mockReset(); }
  });
  test('public details redact claimant and phone while participants receive contact details', async () => {
    const d = await create({}, otherDonor); await claim(d).expect(200);
    await request(app).get(`/api/donations/${d._id}`).set('Authorization', 'Bearer expired').expect(401);
    const guest = (await request(app).get(`/api/donations/${d._id}`).expect(200)).body.donation;
    expect(guest.claimedBy).toBeUndefined(); expect(guest.donor.profile.phone).toBeUndefined();
    const owner = (await request(app).get(`/api/donations/${d._id}`).set(auth(recipient)).expect(200)).body.donation;
    expect(owner.donor.profile.phone).toBe('+919876543210');
  });
  test.each(['limit=0', 'limit=1000', 'page=-1', 'page=abc', 'sortBy=password', 'latitude=91&longitude=1', 'latitude=0', 'limit=1&limit=2'])('rejects invalid query %s', async query => {
    await request(app).get(`/api/donations?${query}`).expect(400);
  });
  test('geospatial discovery and literal regex search return valid counts', async () => {
    const coordinates = { latitude: 18.52, longitude: 73.85, maxDistance: 20 };
    await request(app).post('/api/donations/search').send(coordinates).expect(200);
    await request(app).get('/api/donations').query(coordinates).expect(400);
    await request(app).post('/api/donations/search').query(coordinates).send(coordinates).expect(400);
    await request(app).post('/api/donations/search').send({ ...coordinates, latitude: [18.52] }).expect(400);
    await request(app).post('/api/donations/search').send({ ...coordinates, latitude: 100 }).expect(400);
    const result = await request(app).get('/api/donations?search=%28a%2B%29%2B%24').expect(200);
    expect(result.body.total).toBe(0);
  });
  test('file extension and MIME spoofing cannot publish active content', async () => {
    await request(app).post('/api/donations/upload').set(auth(donor)).attach('image', Buffer.from('<html>unsafe</html>'), { filename: 'malicious.html', contentType: 'image/png' }).expect(400);
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).png().toBuffer();
    const result = await request(app).post('/api/donations/upload').set(auth(donor)).attach('image', png, { filename: 'image.html', contentType: 'image/png' }).expect(200);
    expect(result.body.url).toMatch(/\.png$/);
  });
  test('summary totals cover more than one page and quantities retain units', async () => {
    const response = await request(app).get('/api/users/summary').set(auth(donor)).expect(200);
    const stored = await Donation.countDocuments({ donor: donor.user._id });
    expect(Object.values(response.body.states).reduce((sum, n) => sum + n, 0)).toBe(stored);
    expect(response.body.quantities).toEqual(expect.arrayContaining([expect.objectContaining({ _id: 'kilograms', amount: 4 })]));
  });
});
describe('Requests, notifications and real-time isolation', () => {
  test('community requests persist and enforce commitment and receipt ownership', async () => {
    const created = await request(app).post('/api/requests').set(auth(recipient)).send({ title: 'Community lunch', quantity: '20 servings', location: 'Pune' }).expect(201);
    const id = created.body.request._id;
    const results = await Promise.all([donor, otherDonor].map(actor => request(app).post(`/api/requests/${id}/commit`).set(auth(actor))));
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    await request(app).patch(`/api/requests/${id}/status`).set(auth(otherRecipient)).send({ status: 'filled' }).expect(409);
    await request(app).patch(`/api/requests/${id}/status`).set(auth(recipient)).send({ status: 'filled' }).expect(200);
    const list = await request(app).get('/api/requests').set(auth(donor)).expect(200);
    expect(list.body.requests.find(r => r._id === id).status).toBe('filled');
  });
  test('notification read and deletion are scoped to the authenticated owner', async () => {
    const d = await create(); await claim(d).expect(200);
    const inbox = await request(app).get('/api/notifications').set(auth(donor)).expect(200);
    const item = inbox.body.notifications.find(n => n.donationId === d._id);
    await request(app).patch(`/api/notifications/${item._id}/read`).set(auth(otherDonor)).expect(404);
    await request(app).delete(`/api/notifications/${item._id}`).set(auth(otherDonor)).expect(404);
    await request(app).patch(`/api/notifications/${item._id}/read`).set(auth(donor)).expect(200);
    expect((await Notification.findById(item._id)).read).toBe(true);
  });
  test('an inbox can page to older unread notifications and keeps the total across pages', async () => {
    const actor = await register('longinbox', 'recipient');
    const start = Date.now() - 102000;
    const records = await Notification.insertMany(Array.from({ length: 101 }, (_, i) => ({ user: actor.user._id, title: `Inbox ${i}`, message: 'Fixture', createdAt: new Date(start + i * 1000) })));
    const first = await request(app).get('/api/notifications').set(auth(actor)).expect(200);
    expect(first.body.notifications).toHaveLength(100);
    expect(first.body.unreadCount).toBe(101);
    const second = await request(app).get('/api/notifications?page=2').set(auth(actor)).expect(200);
    expect(second.body.notifications.map(item => item._id)).toEqual([String(records[0]._id)]);
    expect(second.body.unreadCount).toBe(101);
    const limited = await request(app).get('/api/notifications?page=2&limit=1').set(auth(actor)).expect(200);
    expect(limited.body).toMatchObject({ currentPage: 2, totalPages: 101, unreadCount: 101 });
    expect(limited.body.notifications.map(item => item._id)).toEqual([String(records[99]._id)]);
    await request(app).get('/api/notifications?page=0').set(auth(actor)).expect(400);
  });
  test('only the request owner or current committer can reopen a commitment', async () => {
    const created = await request(app).post('/api/requests').set(auth(recipient)).send({ title: 'Reopen supplies', quantity: '4 boxes', location: 'Pune' }).expect(201);
    const id = created.body.request._id;
    const path = `/api/requests/${id}/reopen`;
    await request(app).post(`/api/requests/${id}/commit`).set(auth(donor)).expect(200);
    await request(app).post(path).set(auth(otherDonor)).expect(409);
    const reopened = await request(app).post(path).set(auth(donor)).expect(200);
    expect(reopened.body.request).toMatchObject({ status: 'open' });
    expect(reopened.body.request.committedBy).toBeUndefined();
    await request(app).post(`/api/requests/${id}/commit`).set(auth(otherDonor)).expect(200);
    const responses = await Promise.all([
      request(app).post(path).set(auth(recipient)),
      request(app).patch(`/api/requests/${id}/status`).set(auth(recipient)).send({ status: 'filled' })
    ]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    const inbox = await request(app).get('/api/notifications').set(auth(recipient)).expect(200);
    expect(inbox.body.notifications).toEqual(expect.arrayContaining([expect.objectContaining({ requestId: id })]));
    const list = await request(app).get(`/api/requests?request=${id}`).set(auth(recipient)).expect(200);
    expect(list.body.requests).toEqual([expect.objectContaining({ _id: id })]);
  });
  test('socket connections require authentication and only receive assigned rooms', async () => {
    await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${app.server.address().port}`;
    const socketOptions = { reconnection: false, transports: ['websocket'], extraHeaders: { Origin: origin } };
    const guest = socketClient(url, socketOptions);
    try { await new Promise((resolve, reject) => { guest.on('connect_error', resolve); guest.on('connect', () => reject(new Error('Guest socket connected'))); }); } finally { guest.disconnect(); }
    const otherOrigin = socketClient(url, { ...socketOptions, extraHeaders: { Origin: 'https://outside.example' }, auth: { token: recipient.accessToken } });
    try { await new Promise((resolve, reject) => { otherOrigin.on('connect_error', resolve); otherOrigin.on('connect', () => reject(new Error('Untrusted origin connected'))); }); } finally { otherOrigin.disconnect(); }
    const socket = socketClient(url, { ...socketOptions, auth: { token: recipient.accessToken } });
    try {
      await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject); });
      const serverSocket = app.get('io').sockets.sockets.get(socket.id);
      for (let i = 0; i < 30 && !serverSocket.rooms.has(`user-${recipient.user._id}`); i++) await new Promise(resolve => setTimeout(resolve, 10));
      expect(serverSocket.rooms.has(`user-${recipient.user._id}`)).toBe(true);
      expect(serverSocket.rooms.has(`user-${donor.user._id}`)).toBe(false);
      const disconnected = new Promise(resolve => socket.once('disconnect', resolve));
      socket.emit('unsupported-event', 'fixture');
      await disconnected;
      expect(serverSocket.rooms.has(`user-${donor.user._id}`)).toBe(false);
    } finally { socket.disconnect(); }
    const account = await register('socketrevocation', 'recipient');
    const device = socketClient(url, { ...socketOptions, auth: { token: account.accessToken } });
    try {
      await new Promise((resolve, reject) => { device.on('connect', resolve); device.on('connect_error', reject); });
      const ended = new Promise(resolve => device.once('disconnect', resolve));
      await authPost(app, 'logout').set('Cookie', account.cookie).expect(204);
      await expect(ended).resolves.toBe('io server disconnect');
    } finally { device.disconnect(); }
  });
});

describe('Operational listing management', () => {
  test('moderation uses a single removal and tells the actual participants', async () => {
    const d = await create({ title: 'Fixture moderation match' });
    await claim(d).expect(200);
    const filter = await request(app).get('/api/admin/donations?status=claimed&search=moderation%20match').set(auth(admin)).expect(200);
    expect(filter.body.donations.map(item => item._id)).toEqual([d._id]);
    const remove = () => request(app).delete(`/api/admin/donations/${d._id}`).set(auth(admin));
    const results = await Promise.all([remove(), remove()]);
    expect(results.map(response => response.status).sort()).toEqual([200, 404]);
    expect(await Notification.countDocuments({ user: recipient.user._id, title: 'Listing removed', message: /Fixture moderation match/ })).toBe(1);
  });
  test('queue health is administrator-only and exposes only aggregate job statistics', async () => {
    await request(app).get('/api/admin/jobs/health').set(auth(donor)).expect(403);
    const { body } = await request(app).get('/api/admin/jobs/health').set(auth(admin)).expect(200);
    expect(body).toMatchObject({ worker: { running: false }, queue: { pending: expect.any(Number), failed: expect.any(Number) } });
    expect(JSON.stringify(body)).not.toMatch(/sealedEmail|leaseToken|@/);
  });
  test('an SMS-only pickup reminder contributes to the real accepted count', async () => {
    const actor = await register('smsreminder', 'recipient');
    await request(app).put('/api/users/profile').set(auth(actor)).send({ preferences: { emailNotifications: false, smsNotifications: true } }).expect(200);
    const d = await create({ pickupWindow: { startTime: new Date(Date.now() + 600000), endTime: new Date(Date.now() + 3600000) } });
    await claim(d, actor).expect(200);
    sendPickupReminderSMS.mockResolvedValueOnce({ sid: 'synthetic-accepted' });
    const response = await request(app).post('/api/admin/reminders/pickup').set(auth(admin)).expect(200);
    expect(response.body.count).toBe(1);
    expect(response.body.channels.sms).toEqual({ accepted: 1, notAccepted: 0 });
    const duplicate = await request(app).post('/api/admin/reminders/pickup').set(auth(admin)).expect(200);
    expect(duplicate.body.channels.sms).toEqual({ accepted: 0, notAccepted: 0 });
    expect(sendPickupReminderSMS).toHaveBeenCalledTimes(1);
  });
});

test('dedicated authentication limiter rejects repeated failed logins', async () => {
  let result;
  for (let i = 0; i < 31; i++) result = await authPost(app, 'login').send({ email: `missing-${i}@example.com`, password: 'incorrect' });
  expect(result.status).toBe(429);
});

test('a standalone database retains direct pickup while volunteer assignment writes require transactions', async () => {
  const donation = await create();
  await claim(donation).expect(200);
  await request(app).post('/api/deliveries').set(auth(recipient)).send({
    donationId: donation._id, destination: { street: '1 Test Lane', city: 'Pune', state: 'MH', country: 'India' }
  }).expect(503);
  await request(app).post(`/api/donations/${donation._id}/pickup`).set(auth(recipient)).expect(200);
  await request(app).post(`/api/donations/${donation._id}/complete`).set(auth(recipient)).expect(200);
});

test('a donor disabled after publishing cannot acquire a new claim or hand food over',async()=>{
 const listing=await create();
 const collected=await create();await claim(collected).expect(200);
 await request(app).patch(`/api/admin/users/${donor.user._id}/status`).set(auth(admin)).send({isActive:false}).expect(200);
 try {
  await claim(listing).expect(409);
  await request(app).post(`/api/donations/${collected._id}/pickup`).set(auth(recipient)).expect(409);
  expect((await Donation.findById(listing._id)).status).toBe('available');
  expect((await Donation.findById(collected._id)).status).toBe('claimed');
 } finally {await request(app).patch(`/api/admin/users/${donor.user._id}/status`).set(auth(admin)).send({isActive:true}).expect(200);}
});
