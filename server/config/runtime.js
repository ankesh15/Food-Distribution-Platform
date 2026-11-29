const fs = require("node:fs");
const secrets = [
  "MONGODB_URI",
  "JWT_SECRET",
  "JWT_REFRESH_SECRET",
  "EMAIL_PASS",
  "TWILIO_AUTH_TOKEN",
  "GOOGLE_MAPS_API_KEY",
  "ADMIN_TOTP_KEYS",
  "FOODSHARE_VERIFICATION_DOCUMENT_KEY",
];
function loadSecrets(env = process.env) {
  for (const name of secrets) {
    if (!env[name + "_FILE"]) continue;
    if (env[name]) throw new Error(`${name}: use either a value or a file`);
    let value;
    try {
      const stat = fs.statSync(env[name + "_FILE"]);
      if (!stat.isFile() || stat.size > 65536) throw new Error();
      value = fs.readFileSync(env[name + "_FILE"], "utf8").trim();
    } catch {
      throw new Error(`${name}: secret file cannot be read`);
    }
    if (!value) throw new Error(`${name}: secret file is empty`);
    env[name] = value;
  }
}
function bounded(env, name, fallback, min, max) {
  const raw = env[name] ?? String(fallback);
  const value = Number(raw);
  if (
    !/^\d+$/.test(raw) ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    throw new Error(`${name}: invalid runtime limit`);
  return value;
}
function runtime(env = process.env) {
  return {
    port: bounded(env, "PORT", 5000, env.NODE_ENV === "test" ? 0 : 1, 65535),
    poolSize: bounded(env, "MONGO_MAX_POOL_SIZE", 30, 5, 100),
    requestTimeout: bounded(
      env,
      "HTTP_REQUEST_TIMEOUT_MS",
      30000,
      5000,
      120000,
    ),
    headersTimeout: bounded(env, "HTTP_HEADERS_TIMEOUT_MS", 15000, 1000, 30000),
    shutdownTimeout: bounded(env, "SHUTDOWN_TIMEOUT_MS", 20000, 5000, 60000),
  };
}
module.exports = {
  loadSecrets,
  runtime,
  secretNames: Object.freeze([...secrets]),
};
