const request = require('supertest');
const app = require('../index');
const runtime = require('./runtime');
const { authPost } = require('./authFixtures');
const { sendAccountLink } = require('../services/emailService');
const BackgroundJob = require('../models/BackgroundJob');

jest.mock('../services/emailService', () => ({
  ...jest.requireActual('../services/emailService'),
  emailConfigured: () => true,
  sendAccountLink: jest.fn().mockResolvedValue(true)
}));

beforeAll(async () => {
  process.env.MONGODB_URI = await runtime.open();
  process.env.PORT = '0';
  await app.start();
});

afterAll(async () => {
  await app.shutdown();
  await runtime.close();
  delete process.env.MONGODB_URI;
  delete process.env.PORT;
});

test('the running app delivers a queued verification email automatically', async () => {
  const email = 'live-worker@example.invalid';
  const password = 'Worker-fixture-password';
  await request(app.server).get('/api/health').expect(200);
  await authPost(app.server, 'register')
    .send({ email, password, firstName: 'Live', lastName: 'Worker', role: 'donor' }).expect(201);
  await authPost(app.server, 'resend-verification').send({ email }).expect(202);
  const until = Date.now() + 8000;
  let completed;
  while (!completed && Date.now() < until) {
    completed = await BackgroundJob.exists({ kind: 'account-link', state: 'completed' });
    if (!completed) await new Promise(resolve => setTimeout(resolve, 50));
  }
  expect(completed).toBeTruthy();
  expect(sendAccountLink).toHaveBeenCalledTimes(1);
  const [address, purpose, link] = sendAccountLink.mock.calls[0];
  expect(address).toBe(email);
  expect(purpose).toBe('verify');
  expect(app.get('backgroundWorker').snapshot().running).toBe(true);
  const token = new URLSearchParams(new URL(link).hash.slice(1)).get('token');
  await authPost(app.server, 'verify-email').send({ token, password }).expect(200);
});
