const { spawnSync } = require('child_process');
function check(env) {
  return spawnSync(process.execPath, ['-e', "require('./server/config/security')"], { cwd: require('path').join(__dirname, '../..'), env: { ...process.env, NODE_ENV: 'production', ...env }, encoding: 'utf8' });
}
test('production rejects missing or placeholder signing keys', () => {
  for (const key of ['', 'short', 'your_jwt_secret_here_min_32_chars']) expect(check({ JWT_SECRET: key, JWT_REFRESH_SECRET: 'independent-refresh-key-at-least-32-bytes' }).status).toBe(1);
});
test('production requires independent signing keys', () => {
  const key = 'same-key-used-for-both-at-least-32-bytes';
  expect(check({ JWT_SECRET: key, JWT_REFRESH_SECRET: key }).status).toBe(1);
});
test('production accepts strong independent signing configuration', () => {
  expect(check({ JWT_SECRET: 'access-key-for-test-at-least-32-bytes', JWT_REFRESH_SECRET: 'independent-refresh-key-at-least-32-bytes' }).status).toBe(0);
});
test('production validates exact origins and secure host-only cookie settings', () => {
  const run = clientUrl => spawnSync(process.execPath, ['-e', `const { refreshCookie, cookieOptions } = require('./server/config/httpSecurity');
    process.stdout.write(JSON.stringify({ refreshCookie, cookieOptions }));`], {
    cwd: require('path').join(__dirname, '../..'), env: { ...process.env, NODE_ENV: 'production', CLIENT_URL: clientUrl }, encoding: 'utf8'
  });
  for (const url of ['', 'https://example.org/path', 'http://example.org', 'https://*.example.org']) expect(run(url).status).toBe(1);
  const verified = run('https://example.org');
  expect(verified.status).toBe(0);
  expect(JSON.parse(verified.stdout)).toEqual({ refreshCookie: '__Host-foodshare-refresh', cookieOptions: { secure: true, httpOnly: true, sameSite: 'lax', path: '/' } });
});

test('production requires a correctly formed evidence encryption key and validates safety policy bounds', () => {
  const source = "const settings = require('./server/config/foodSafety'); settings.verificationDocumentKey(); settings.foodSafetyPolicy();";
  const base = { PATH: process.env.PATH, NODE_ENV: 'production' };
  const run = settings => spawnSync(process.execPath, ['-e', source], {
    cwd: require('path').join(__dirname, '../..'), env: { ...base, ...settings }, encoding: 'utf8'
  });
  expect(run({}).status).toBe(1);
  expect(run({ FOODSHARE_VERIFICATION_DOCUMENT_KEY: 'a'.repeat(64) }).status).toBe(1);
  const key = require('node:crypto').randomBytes(32).toString('hex');
  expect(run({ FOODSHARE_VERIFICATION_DOCUMENT_KEY: key, FOODSHARE_VERIFICATION_RETENTION_DAYS: '0' }).status).toBe(1);
  expect(run({ FOODSHARE_VERIFICATION_DOCUMENT_KEY: key, FOODSHARE_REQUIRE_VERIFIED_DONORS: 'yes' }).status).toBe(1);
  expect(run({ FOODSHARE_VERIFICATION_DOCUMENT_KEY: key, FOODSHARE_MAX_PREPARED_HOURS: '16' }).status).toBe(0);
});

test('production entry fails closed without signing configuration and never loads the saved environment', () => {
  const result = spawnSync(process.execPath, ['-e', "require('./server')"], {
    cwd: require('path').join(__dirname, '../..'),
    env: { PATH: process.env.PATH, NODE_ENV: 'production', CLIENT_URL: 'https://fixture.invalid', FOODSHARE_VERIFICATION_DOCUMENT_KEY: require('crypto').randomBytes(32).toString('hex') }, encoding: 'utf8'
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('JWT_SECRET must be a strong secret');
  expect(result.stderr).not.toMatch(/mongodb\+srv|password=/);
});
