// Fixed-cardinality process totals, intentionally no URL, user or arbitrary labels.
let requests = 0,
  errors = 0,
  totalMs = 0;
const bounds = [50, 100, 250, 500, 1000, 2500, 5000, 15000, Infinity];
const buckets = bounds.map(() => 0);
const failures = new Map();
function observe(status, durationMs) {
  requests++;
  errors += status >= 500 ? 1 : 0;
  totalMs += durationMs;
  buckets[bounds.findIndex((bound) => durationMs <= bound)]++;
}
const knownFailures = new Set([
  "smtp_unavailable",
  "account_email_failed",
  "donation_email_failed",
  "claim_email_failed",
  "sms_failed",
  "donation_sms_failed",
  "background_job_failed",
  "background_poll_failed",
  "routing_failed",
]);
function failure(event) {
  if (knownFailures.has(event))
    failures.set(event, (failures.get(event) || 0) + 1);
}
function snapshot() {
  return {
    since: "process start",
    requests,
    errors,
    totalDurationMs: totalMs,
    durationBuckets: bounds.map((bound, i) => ({
      upperMs: Number.isFinite(bound) ? bound : null,
      count: buckets[i],
    })),
    failures: Object.fromEntries(failures),
    uptimeSeconds: process.uptime(),
    memory: process.memoryUsage(),
    cpuMicroseconds: process.cpuUsage(),
  };
}
module.exports = { observe, failure, snapshot };
