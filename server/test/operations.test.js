const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { loadSecrets, runtime } = require("../config/runtime");
const { writeLog } = require("../utils/logger");
const metrics = require("../utils/metrics");
test("file secrets reject conflicts, unreadable/empty/large files without disclosing values", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-secrets-"));
  try {
    const file = path.join(dir, "secret");
    fs.writeFileSync(file, "controlled-fixture-key\n");
    const env = { JWT_SECRET_FILE: file };
    loadSecrets(env);
    expect(env.JWT_SECRET).toBe("controlled-fixture-key");
    expect(() => loadSecrets(env)).toThrow("use either");
    expect(() => loadSecrets({ JWT_SECRET_FILE: file + "-missing" })).toThrow(
      "cannot be read",
    );
    fs.writeFileSync(file, "");
    expect(() => loadSecrets({ JWT_SECRET_FILE: file })).toThrow("empty");
    fs.writeFileSync(file, "x".repeat(65537));
    expect(() => loadSecrets({ JWT_SECRET_FILE: file })).toThrow(
      "cannot be read",
    );
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
test("runtime resource settings are bounded and numeric", () => {
  expect(runtime({})).toMatchObject({
    poolSize: 30,
    requestTimeout: 30000,
    shutdownTimeout: 20000,
  });
  for (const env of [
    { MONGO_MAX_POOL_SIZE: "10000" },
    { PORT: "/tmp/socket" },
    { HTTP_REQUEST_TIMEOUT_MS: "0" },
    { SHUTDOWN_TIMEOUT_MS: "NaN" },
  ])
    expect(() => runtime(env)).toThrow();
});
test("structured logs allow operational scalar metadata and discard private/unknown objects", () => {
  const log = jest.spyOn(console, "info").mockImplementation(() => {});
  try {
    writeLog("info", "request_completed", {
      endpoint: "/:id",
      status: 200,
      password: "PRIVATE",
      token: "PRIVATE",
      cookie: "PRIVATE",
      email: "PRIVATE",
      body: { raw: "PRIVATE" },
      arbitrary: "PRIVATE",
      requestId: "controlled-id",
    });
    const text = log.mock.calls[0][0];
    expect(text).not.toContain("PRIVATE");
    expect(JSON.parse(text)).toMatchObject({
      service: "foodshare",
      endpoint: "/:id",
      requestId: "controlled-id",
    });
  } finally {
    log.mockRestore();
  }
});
test("monitoring uses fixed totals and bounded buckets without identifying request labels", () => {
  metrics.observe(200, 32);
  metrics.observe(503, 120);
  metrics.failure("account_email_failed");
  metrics.failure("unknown-secret");
  const value = metrics.snapshot();
  expect(value.requests).toBeGreaterThanOrEqual(2);
  expect(value.errors).toBeGreaterThanOrEqual(1);
  expect(value.durationBuckets).toHaveLength(9);
  expect(value.failures.account_email_failed).toBe(1);
  expect(value.failures["unknown-secret"]).toBeUndefined();
});

test("administrator bootstrap reads mounted configuration without importing the saved environment or connecting", () => {
  const { spawnSync } = require("node:child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-admin-config-"));
  try {
    const database = path.join(dir, "database"),
      mfa = path.join(dir, "mfa");
    fs.writeFileSync(database, "mongodb://127.0.0.1:1/controlled_config_only");
    fs.writeFileSync(
      mfa,
      JSON.stringify({ "fixture@example.invalid": "A".repeat(32) }),
    );
    const env = {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      MONGODB_URI_FILE: database,
      ADMIN_TOTP_KEYS_FILE: mfa,
    };
    const result = spawnSync(
      process.execPath,
      ["scripts/create-admin.js", "--check-config"],
      { env, encoding: "utf8", timeout: 5000 },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      "no database connection or write performed",
    );
    expect(result.stdout + result.stderr).not.toContain(
      "controlled_config_only",
    );
    fs.writeFileSync(mfa, "invalid-private-fixture-value");
    const invalid = spawnSync(
      process.execPath,
      ["scripts/create-admin.js", "--check-config"],
      { env, encoding: "utf8", timeout: 5000 },
    );
    expect(invalid.status).toBe(1);
    expect(invalid.stderr).not.toContain("invalid-private-fixture-value");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("syntax checks every file and fails if a later file has invalid syntax", () => {
  const { check, filesUnder } = require("../../scripts/check-server-syntax");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-syntax-"));
  try {
    const first = path.join(dir, "first.js"),
      later = path.join(dir, "later.js");
    fs.writeFileSync(first, "const valid = 1;");
    fs.writeFileSync(later, "const = ;");
    const old = require("node:child_process").spawnSync(
      process.execPath,
      ["--check", first, later],
      { stdio: "pipe" },
    );
    expect(old.status).toBe(0); // Reproduces why batching file arguments was a false green.
    expect(check([first, later], "pipe")).toBe(false);
    expect(check([first], "pipe")).toBe(true);
    expect(filesUnder(dir)).toEqual(expect.arrayContaining([first, later]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
