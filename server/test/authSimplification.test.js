const request = require('supertest');
const { randomBytes } = require('node:crypto');
const app = require('../index');
const User = require('../models/User');
const BackgroundJob = require('../models/BackgroundJob');
const { migrate } = require('../../scripts/migrate-account-identifiers');
const { checkAccountIndexes } = require('../config/accountIndexes');
const { tokenHash } = require('../config/security');
const { authPost, cookie } = require('./authFixtures');
const runtime = require('./runtime');

const password = randomBytes(24).toString('base64url');
const signUp = fields => authPost(app, 'register').send({ password, role: 'donor', ...fields });
const signIn = (identifier, otherPassword = password) => authPost(app, 'login').send({ identifier, password: otherPassword });
const auth = result => ({ Authorization: `Bearer ${result.body.accessToken}` });

beforeAll(runtime.open);
afterAll(async () => { await app.shutdown(); await runtime.close(); });

test('username-only registration without SMTP signs in, persists on refresh, enables profile writes and revokes on logout', async () => {
  const registered = await signUp({ username: '  Local.Donor  ' }).expect(201);
  expect(registered.body.user).toMatchObject({ username: 'local.donor', isVerified: false, role: 'donor' });
  expect(registered.body.user).not.toHaveProperty('email');
  expect(registered.body.user).not.toHaveProperty('password');
  expect(registered.headers['set-cookie'][0]).toMatch(/HttpOnly/);
  const account = await User.findById(registered.body.user._id).select('+password');
  expect(account.password).toMatch(/^\$2[aby]\$12\$/);
  await request(app).get('/api/users/profile').expect(401);
  await request(app).get('/api/users/profile').set(auth(registered)).expect(200);
  await request(app).put('/api/users/profile').set(auth(registered)).send({ firstName: 'Local', lastName: '', role: 'admin' }).expect(200);
  const refresh = await authPost(app, 'refresh').set('Cookie', cookie(registered)).expect(200);
  expect(cookie(refresh)).not.toBe(cookie(registered));
  await authPost(app, 'logout').set('Cookie', cookie(refresh)).expect(204);
  await request(app).get('/api/users/profile').set(auth(refresh)).expect(401);
  await authPost(app, 'refresh').set('Cookie', cookie(refresh)).expect(401);
  await signIn(' LOCAL.DONOR ').expect(200);
  const minimal = await authPost(app, 'register').send({ username: 'second-donor', password }).expect(201);
  expect(minimal.body.user.role).toBe('donor');
});

test('email-only and dual-identifier signup work without a mail worker and preserve verified and unverified accounts', async () => {
  process.env.BACKGROUND_WORKER_ENABLED = 'false';
  try {
    const email = await signUp({ email: ' ONLY@EXAMPLE.INVALID ' }).expect(201);
    expect(email.body.user).toMatchObject({ email: 'only@example.invalid', isVerified: false });
    const dual = await signUp({ username: 'Dual.User', email: 'dual@example.invalid', role: 'recipient' }).expect(201);
    for (const identifier of ['DUAL.USER', 'DUAL@EXAMPLE.INVALID']) {
      const session = await signIn(identifier).expect(200);
      expect(session.body.user._id).toBe(dual.body.user._id);
    }
    for (const isVerified of [false, true]) {
      const address = `legacy-${isVerified}@example.invalid`;
      const legacy = await User.create({ email: address, password, isVerified, profile: { firstName: 'Legacy', lastName: 'User' } });
      const session = await signIn(address).expect(200);
      expect(session.body.user).toMatchObject({ _id: legacy.id, isVerified });
    }
    expect(await BackgroundJob.countDocuments({ kind: 'account-link' })).toBe(0);
  } finally { delete process.env.BACKGROUND_WORKER_ENABLED; }
});

test('normalization and unique indexes reject concurrent duplicates without ambiguous identifiers', async () => {
  const usernameRace = await Promise.all([signUp({ username: 'Concurrent.User' }), signUp({ username: ' concurrent.user ' })]);
  expect(usernameRace.map(result => result.status).sort()).toEqual([201, 409]);
  const emailRace = await Promise.all([signUp({ email: 'Concurrent@Example.Invalid' }), signUp({ email: 'concurrent@example.invalid' })]);
  expect(emailRace.map(result => result.status).sort()).toEqual([201, 409]);
  expect(usernameRace.find(result => result.status === 409).body).toEqual(emailRace.find(result => result.status === 409).body);
  await signUp({ username: 'address@example.invalid' }).expect(400);
  await signUp({ email: '\u0000invalid@example.invalid' }).expect(400);
  await signUp({ email: '' }).expect(400);
  await signUp({}).expect(400);
  await signUp({ username: 'fake-admin', role: 'admin' }).expect(400);
  await authPost(app, 'login').send({ identifier: 'concurrent.user', email: 'concurrent@example.invalid', password }).expect(400);
});

test('login gives generic denials and shares brute-force limits across both normalized aliases', async () => {
  const actor = await signUp({ username: 'login-limit', email: 'limit@example.invalid' }).expect(201);
  const absent = await signIn('absent-login').expect(401);
  const wrong = await signIn('login-limit', 'incorrect-password').expect(401);
  expect(absent.body).toEqual(wrong.body);
  for (let attempt = 1; attempt < 12; attempt++) {
    await signIn(attempt % 2 ? 'LIMIT@EXAMPLE.INVALID' : 'LOGIN-LIMIT', 'incorrect-password').expect(401);
  }
  await signIn('limit@example.invalid').expect(429);
  await signIn(actor.body.user._id, 'incorrect-password').expect(401);
  const disabled = await signUp({ username: 'disabled-account' }).expect(201);
  await User.updateOne({ _id: disabled.body.user._id }, { $set: { isActive: false } });
  expect((await signIn('disabled-account').expect(401)).body).toEqual(absent.body);
  await request(app).get('/api/auth/me').set(auth(disabled)).expect(401);
  await request(app).get('/api/admin/stats').set(auth(actor)).expect(403);
});

test('adding recovery email requires reauthentication; verification requires both the token and the existing password', async () => {
  const actor = await signUp({ username: 'recovery-donor' }).expect(201);
  const email = 'Recovery@Example.Invalid';
  await authPost(app, 'email').send({ email, password }).expect(401);
  await authPost(app, 'email').set(auth(actor)).send({ email, password: 'wrong-password' }).expect(400);
  const added = await authPost(app, 'email').set(auth(actor)).send({ email, password }).expect(200);
  expect(added.body).toEqual({ email: 'recovery@example.invalid', verificationRequested: false });
  const known = await authPost(app, 'forgot-password').send({ email }).expect(202);
  expect((await authPost(app, 'forgot-password').send({ email: 'absent@example.invalid' }).expect(202)).body).toEqual(known.body);
  const token = randomBytes(32).toString('base64url');
  await User.updateOne({ _id: actor.body.user._id }, { $set: { verification: { hash: tokenHash(token), expiresAt: new Date(Date.now() + 60000) } } });
  await authPost(app, 'verify-email').send({ token, password: 'someone-elses-password' }).expect(400);
  await authPost(app, 'verify-email').send({ token, password }).expect(200);
  await authPost(app, 'verify-email').send({ token, password }).expect(400);
  expect((await signIn(email).expect(200)).body.user.isVerified).toBe(true);
  const other = await signUp({ username: 'other-recovery' }).expect(201);
  await authPost(app, 'email').set(auth(other)).send({ email, password }).expect(409);
});

test('legacy index migration is read-only by default and installs partial uniqueness before replacement', async () => {
  const collection = User.db.db.collection('identifier_migration_fixture');
  await collection.createIndex({ email: 1 }, { unique: true });
  const account = { email: 'legacy-index@example.invalid', role: 'recipient', isVerified: false };
  await collection.insertOne(account);
  expect(await migrate(collection)).toMatchObject({ inspected: 1, invalid: 0, legacyEmailIndexes: 1 });
  await expect(checkAccountIndexes(collection)).rejects.toThrow('Legacy email index');
  await expect(migrate(collection, { apply: true })).rejects.toThrow('authorization');
  await expect(migrate(collection, { apply: true, replaceLegacy: true })).resolves.toMatchObject({ applied: true });
  expect(await collection.findOne({ _id: account._id })).toEqual(account);
  await collection.insertMany([{ username: 'first-fixture' }, { username: 'second-fixture' }]);
  await expect(collection.insertOne({ username: 'first-fixture' })).rejects.toMatchObject({ code: 11000 });
  await expect(collection.insertOne({ email: account.email })).rejects.toMatchObject({ code: 11000 });
  await expect(migrate(collection, { apply: true })).resolves.toMatchObject({ legacyEmailIndexes: 0, applied: true });
});
