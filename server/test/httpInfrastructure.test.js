const express = require('express');
const request = require('supertest');
const app = require('../index');
const { schedule } = require('../services/backgroundJobs');
const { requestLog } = require('../utils/logger');
const { errorHandler } = require('../utils/httpError');

test('malformed API requests keep distinct request IDs and a safe error envelope', async () => {
  const malformed = await request(app).post('/api/donations').type('json').send('{"fixture":').expect(400);
  const next = await request(app).get('/api/live').expect(200);
  expect(malformed.body).toEqual({ message: 'Invalid request' });
  expect(malformed.headers['x-request-id']).toMatch(/^[a-f\d-]{36}$/);
  expect(next.headers['x-request-id']).not.toBe(malformed.headers['x-request-id']);
});

test('internal errors share an ID with their log and never log error messages or request data', async () => {
  const isolated = express();
  isolated.use(requestLog);
  isolated.get('/sample', () => {
    throw Object.assign(new Error('private fixture detail'), { name: 'private fixture name' });
  });
  isolated.use(errorHandler);
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const response = await request(isolated).get('/sample?token=private-query')
      .set('X-Request-Id', 'untrusted-inbound-value').expect(500);
    expect(response.body).toEqual({ message: 'Something went wrong. Please try again.' });
    const [entry] = log.mock.calls[0];
    expect(JSON.parse(entry)).toMatchObject({
      level: 'error', event: 'request_failed', requestId: response.headers['x-request-id'], error: 'Error'
    });
    expect(entry).not.toMatch(/private|untrusted/);
  } finally {
    log.mockRestore();
  }
});

test('shutdown can be called twice and drains existing provider work', async () => {
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', resolve);
  });
  let finishJob;
  schedule(() => new Promise(resolve => { finishJob = resolve; }));
  await Promise.resolve();
  const first = app.shutdown();
  expect(app.shutdown()).toBe(first);
  try {
    await new Promise(resolve => setImmediate(resolve));
    expect(app.server.listening).toBe(false);
  } finally {
    finishJob();
    await first;
  }
});
