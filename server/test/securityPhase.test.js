const request = require('supertest');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const app = require('../index');
const runtime = require('./runtime');
const User = require('../models/User');
const Session = require('../models/Session');
const { tokenHash, accessSecret } = require('../config/security');
const { sendAccountLink } = require('../services/emailService');
const { processOne } = require('../jobs/queue');
const { queueAccountLink } = require('../jobs/accountDelivery');
const { origin, headers, cookie, authPost, adminCode } = require('./authFixtures');

jest.mock('../services/emailService', () => ({ ...jest.requireActual('../services/emailService'), emailConfigured: () => true, sendAccountLink: jest.fn().mockResolvedValue(true) }));

const password = 'Test-only-password-123';
const data = (email, role = 'donor') => ({ email, role, password, firstName: 'Test', lastName: 'Fixture' });
const bearer = actor => ({ Authorization: `Bearer ${actor.body.accessToken}` });
const login = (email, other = {}) => authPost(app, 'login').send({ email, password, ...other });
const createVerified = (email, role) => User.create({ ...data(email, role), isVerified: true, profile: { firstName: 'Test', lastName: 'Fixture' } });
function tokenFromMail(email, purpose) {
  const entry = sendAccountLink.mock.calls.find(([address, kind]) => address === email && kind === purpose);
  return new URLSearchParams(new URL(entry[2]).hash.slice(1)).get('token');
}
async function drain() {
  for (let attempts = 0; attempts < 100; attempts += 1) {
    if (!await processOne(app.get('jobHandlers'))) return;
  }
  throw new Error('Fixture queue did not drain');
}
beforeAll(runtime.open);
afterEach(() => { delete process.env.EMAIL_VERIFICATION_REQUIRED; });
afterAll(async () => { await app.shutdown(); await runtime.close(); });

test('verification and reset links are hashed, expire and are single use', async () => {
  process.env.EMAIL_VERIFICATION_REQUIRED = 'true';
  const email = 'verification@example.com';
  const registered = await authPost(app, 'register').send(data(email)).expect(202);
  await drain();
  expect(registered.body.accessToken).toBeUndefined();
  await login(email).expect(401);
  const token = tokenFromMail(email, 'verify');
  await queueAccountLink(email, 'reset');
  await drain();
  expect(sendAccountLink.mock.calls.some(([address, purpose]) => address === email && purpose === 'reset')).toBe(false);
  const unverified = await User.findOne({ email }).select('+verification');
  expect(unverified.verification.hash).toBe(tokenHash(token));
  await authPost(app, 'verify-email').send({ token, password: 'Wrong-test-password' }).expect(400);
  await authPost(app, 'verify-email').send({ token, password }).expect(200);
  await authPost(app, 'verify-email').send({ token, password }).expect(400);
  const actor = await login(email).expect(200);
  const requests = await Promise.all([
    authPost(app, 'forgot-password').send({ email }),
    authPost(app, 'forgot-password').send({ email: 'unknown@example.com' })
  ]);
  expect(requests[0].status).toBe(202);
  expect(requests[1].body).toEqual(requests[0].body);
  await drain();
  const recovery = tokenFromMail(email, 'reset');
  const stored = await User.findById(unverified.id).select('+recovery');
  expect(stored.recovery.hash).toBe(tokenHash(recovery));
  const update = pwd => authPost(app, 'reset-password').send({ token: recovery, password: pwd });
  const newPassword = 'New-fixture-pass-123';
  await update(newPassword).expect(200);
  await update(newPassword).expect(400);
  await request(app).get('/api/auth/me').set(bearer(actor)).expect(401);
  await login(email).expect(401);
  await login(email, { password: newPassword }).expect(200);
  await User.updateOne({ _id: unverified.id }, { $set: {
    recovery: { hash: tokenHash(recovery), expiresAt: new Date(Date.now() - 1000) }
  } });
  await update(newPassword).expect(400);
});
test('resend works without revealing account existence and respects the cooldown', async () => {
  const email = 'resend@example.com';
  await User.create({ ...data(email), profile: { firstName: 'Test', lastName: 'Fixture' } });
  const send = address => authPost(app, 'resend-verification').send({ email: address }).expect(202);
  expect((await send(email)).body).toEqual((await send('absent@example.com')).body);
  await drain();
  await send(email);
  await drain();
  expect(sendAccountLink.mock.calls.filter(([address]) => address === email)).toHaveLength(1);
  await authPost(app, 'verify-email').send({ token: tokenFromMail(email, 'verify'), password }).expect(200);
});
test('cookie routes enforce the exact origin and custom header and reject body bearer credentials', async () => {
  await createVerified('csrf@example.com');
  const actor = await login('csrf@example.com').expect(200);
  expect(actor.headers['set-cookie'][0]).toMatch(/HttpOnly.*SameSite=Lax/i);
  expect(actor.body.refreshToken).toBeUndefined();
  await request(app).post('/api/auth/refresh').set('Cookie', cookie(actor)).expect(403);
  await request(app).post('/api/auth/logout').set({ Origin: 'https://external.example', 'X-FoodShare-CSRF': '1', Cookie: cookie(actor) }).expect(403);
  await request(app).post('/api/auth/refresh').set('Origin', origin).set('Cookie', cookie(actor)).expect(403);
  await authPost(app, 'refresh').send({ refreshToken: cookie(actor) }).expect(401);
  const refreshed = await authPost(app, 'refresh').set('Cookie', cookie(actor)).expect(200);
  expect(cookie(refreshed)).not.toEqual(cookie(actor));
  await request(app).get('/api/auth/me').set('Cookie', cookie(refreshed)).expect(401);
  const expired = jwt.sign({ sid: actor.body.sessionId }, accessSecret, {
    issuer: 'foodshare', audience: 'access', subject: actor.body.user._id, expiresIn: -5
  });
  await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`).expect(401);
  await authPost(app, 'logout').set({ Cookie: cookie(refreshed), 'X-FoodShare-Session': 'different-device' }).expect(409);
  await request(app).get('/api/auth/me').set(bearer(refreshed)).expect(200);
});
test('session data and revocation are owner scoped, and logout-all invalidates every device', async () => {
  await createVerified('devices@example.com');
  await createVerified('stranger@example.com');
  const first = await login('devices@example.com').expect(200);
  const second = await login('devices@example.com').expect(200);
  const outsider = await login('stranger@example.com').expect(200);
  const list = await request(app).get('/api/auth/sessions').set(bearer(first)).expect(200);
  expect(list.body.sessions).toHaveLength(2);
  expect(list.body.sessions.find(item => item.current).id).toBe(first.body.sessionId);
  expect(JSON.stringify(list.body)).not.toMatch(/refreshHash|retired/);
  const remove = actor => request(app).delete(`/api/auth/sessions/${second.body.sessionId}`).set(headers).set(bearer(actor));
  await remove(outsider).expect(404);
  await remove(first).expect(204);
  expect((await Session.findById(second.body.sessionId)).revokedAt).toBeTruthy();
  await request(app).get('/api/auth/me').set(bearer(second)).expect(401);
  await request(app).get('/api/auth/me').set(bearer(first)).expect(200);
  const third = await login('devices@example.com').expect(200);
  await authPost(app, 'logout-all').set(bearer(first)).expect(204);
  await request(app).get('/api/auth/me').set(bearer(third)).expect(401);
  await authPost(app, 'refresh').set('Cookie', cookie(third)).expect(401);
});
test('login responses are generic, and administrator MFA rejects replay', async () => {
  await createVerified('operator@example.com', 'admin');
  const noFactor = await login('operator@example.com').expect(401);
  expect((await login('nonmember@example.com').expect(401)).body).toEqual(noFactor.body);
  const code = adminCode();
  await login('operator@example.com', { code }).expect(200);
  await login('operator@example.com', { code }).expect(401);
});
test('upload references cannot be attached across accounts, draft files are private, and images lose metadata', async () => {
  await createVerified('upload-owner@example.com');
  await createVerified('upload-other@example.com');
  const owner = await login('upload-owner@example.com').expect(200);
  const other = await login('upload-other@example.com').expect(200);
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).jpeg().withExif({ IFD0: { Artist: 'Synthetic metadata' } }).toBuffer();
  const upload = await request(app).post('/api/donations/upload').set(bearer(owner)).attach('image', image, { filename: 'fixture.jpg', contentType: 'image/jpeg' }).expect(200);
  const url = upload.body.url;
  await request(app).get(url).expect(404);
  const now = Date.now();
  const donation = { title: 'Food share', description: 'Fixture', foodType: 'produce', quantity: { amount: 1, unit: 'items' },
    preparationDate: new Date(now - 1000), expiryDate: new Date(now + 300000),
    pickupWindow: { startTime: new Date(now), endTime: new Date(now + 200000) },
    location: { address: { street: 'Private street', city: 'Pune', state: 'MH', zipCode: '12345' }, instructions: 'Private access instructions' },
    specialInstructions: 'Private collection note', images: [{ url }] };
  await request(app).post('/api/donations').set(bearer(other)).send(donation).expect(400);
  const saved = await request(app).post('/api/donations').set(bearer(owner)).send(donation).expect(201);
  const guest = await request(app).get(`/api/donations/${saved.body.donation._id}`).expect(200);
  expect(guest.body.donation.location.address).toMatchObject({ city: 'Pune' });
  expect(JSON.stringify(guest.body)).not.toMatch(/Private street|Private access instructions|Private collection note/);
  const published = await request(app).get(url).expect(200);
  expect((await sharp(published.body).metadata()).exif).toBeUndefined();
  await request(app).get('/uploads/unpublished.jpg').expect(404);
});
test('invalid structured input is rejected and nearby recipients must opt in', async () => {
  await createVerified('near-donor@example.com');
  const recipient = await createVerified('near-recipient@example.com', 'recipient');
  const donor = await login('near-donor@example.com').expect(200);
  await User.updateOne({ _id: recipient.id }, { $set: { 'profile.location.coordinates': [73.853, 18.514] } });
  await request(app).put('/api/users/profile').set(bearer(donor)).send({ profile: { firstName: { $ne: 'fixture' } } }).expect(400);
  await request(app).get('/api/users/nearby-recipients?latitude=18.5&longitude=73.9')
    .set(bearer(donor)).expect('Allow', 'POST').expect(405);
  const nearby = () => request(app).post('/api/users/nearby-recipients').set(bearer(donor))
    .send({ latitude: 18.5, longitude: 73.9 }).expect('Cache-Control', 'no-store').expect(200);
  expect((await nearby()).body.recipients).toHaveLength(0);
  await User.updateOne({ _id: recipient.id }, { $set: { 'preferences.shareNearby': true, 'profile.phone': '+1234567890' } });
  const { recipients } = (await nearby()).body;
  expect(recipients).toHaveLength(1);
  expect(recipients[0].profile).not.toHaveProperty('location');
  expect(recipients[0].profile).not.toHaveProperty('phone');
});
