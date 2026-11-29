// Controlled load fixture only: creates its own database/listener; accepts no external target or URI.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { performance, monitorEventLoopDelay } = require("node:perf_hooks");
const { once } = require("node:events");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-load-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  JWT_SECRET: randomBytes(48).toString("hex"),
  JWT_REFRESH_SECRET: randomBytes(48).toString("hex"),
  ADMIN_TOTP_KEYS: "{}",
  UPLOAD_DIR: path.join(folder, "uploads"),
  BACKGROUND_WORKER_ENABLED: "false",
  MONGOMS_DOWNLOAD_IGNORE_MISSING_HEADER: "true",
  FOODSHARE_OSRM_URL: "https://routing.fixture.invalid",
});
for (const key of [
  "MONGODB_URI",
  "EMAIL_HOST",
  "EMAIL_USER",
  "EMAIL_PASS",
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "GOOGLE_MAPS_API_KEY",
  "CLIENT_URL",
  "TRUST_PROXY_HOPS",
])
  delete process.env[key];
for (const name of require("../server/config/runtime").secretNames)
  delete process.env[name + "_FILE"];
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const User = require("../server/models/User");
const Donation = require("../server/models/Donation");
const Message = require("../server/models/DeliveryMessage");
const Preferences = require("../server/models/MatchingPreferences");
const app = require("../server");
const sessions = require("../server/services/sessions");
const { unreadCounts } = require("../server/domains/logistics/unread");
const actualFetch = global.fetch;
global.fetch = (url, options) =>
  String(url).startsWith("https://routing.fixture.invalid/")
    ? Promise.resolve(
        new Response(
          JSON.stringify({
            code: "Ok",
            routes: [{ duration: 60, distance: 400 }],
          }),
        ),
      )
    : actualFetch(url, options);
const quantile = (values, p) =>
  values[Math.max(0, Math.ceil(values.length * p) - 1)] || 0;
let replica;
async function main() {
  try {
    replica = await MongoMemoryReplSet.create({
      binary: { version: "8.2.6", downloadDir: "/tmp/food-mongo-binaries" },
      replSet: { count: 1, dbName: "foodshare_controlled_load" },
    });
    await mongoose.connect(replica.getUri(), {
      maxPoolSize: require("../server/config/runtime").runtime().poolSize,
      waitQueueTimeoutMS: 5000,
    });
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
    app.server.listen(0, "127.0.0.1");
    await once(app.server, "listening");
    const base = "http://127.0.0.1:" + app.server.address().port;
    const now = Date.now(),
      password = "Controlled-load-fixture-only-456";
    const hash = await require("bcryptjs").hash(password, 12);
    const actors = Array.from({ length: 100 }, (_, i) => ({
      _id: new mongoose.Types.ObjectId(),
      email: `load-${i}@example.invalid`,
      password: hash,
      role: "recipient",
      isVerified: true,
      isActive: true,
      tokenVersion: 0,
      profile: { firstName: "Load", lastName: "Fixture" },
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const donor = {
      ...actors[0],
      _id: new mongoose.Types.ObjectId(),
      email: "load-donor@example.invalid",
      role: "donor",
    };
    await User.collection.insertMany([...actors, donor]);
    const food = (i) => ({
      _id: new mongoose.Types.ObjectId(),
      donor: donor._id,
      title: "Controlled listing " + i,
      description: "Synthetic load data only",
      foodType: "produce",
      quantity: { amount: 2, unit: "servings" },
      status: i < 3 ? "available" : "expired",
      __v: 0,
      allergens: ["none"],
      safety: {
        dietary: "vegetarian",
        storage: "ambient",
        packaging: "sealed",
        handlingAcknowledged: true,
      },
      preparationDate: new Date(now - 3600000),
      expiryDate: new Date(now + (i < 3 ? 7200000 : -60000)),
      pickupWindow: {
        startTime: new Date(now - 1800000),
        endTime: new Date(now + (i < 3 ? 3600000 : -60000)),
      },
      location: {
        address: {
          street: "Fixture address",
          city: "Fixture City",
          state: "Fixture",
          country: "Test",
          zipCode: "00000",
        },
        coordinates: { type: "Point", coordinates: [73.85, 18.52] },
      },
      createdAt: new Date(now - i * 1000),
      updatedAt: new Date(now),
    });
    await Donation.collection.insertMany(
      Array.from({ length: 2000 }, (_, i) => food(i)),
    );
    await Preferences.insertMany(
      actors.map((user) => ({
        owner: user._id,
        origin: [73.86, 18.53],
        radiusMiles: 10,
        maxTravelMinutes: 30,
        handlingMinutes: 5,
        storage: ["ambient"],
        categories: ["produce"],
        excludedAllergens: [],
        vegetarianOnly: true,
        capacity: { amount: 10, unit: "servings" },
        routeConsent: true,
      })),
    );
    const tokens = [];
    for (const actor of actors) {
      let response;
      const user = await User.findById(actor._id);
      sessions.sendSession(
        {
          cookie() {},
          json(value) {
            response = value;
          },
        },
        await sessions.createSession(user, "Controlled load fixture"),
      );
      tokens.push(response.accessToken);
    }
    const output = {
      fixture: {
        database: "disposable replica set",
        donations: 2000,
        availableDonations: 3,
        accounts: 100,
        providers: "mocked routing; no email/SMS",
        rateLimits: "unchanged",
        runner: "native Node HTTP load harness; no external target accepted",
      },
      stages: [],
    };
    async function request(route, index, method = "GET", body) {
      const start = performance.now();
      try {
        const response = await actualFetch(base + route, {
          method,
          headers: {
            Authorization: "Bearer " + tokens[index],
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
            "X-FoodShare-CSRF": "1",
          },
          ...(body && { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(30000),
        });
        const bytes = (await response.arrayBuffer()).byteLength;
        return {
          ms: performance.now() - start,
          status: response.status,
          bytes,
        };
      } catch {
        return { ms: performance.now() - start, status: 0, bytes: 0 };
      }
    }
    for (const concurrent of [10, 50, 100]) {
      const lag = monitorEventLoopDelay({ resolution: 20 });
      lag.enable();
      const cpu = process.cpuUsage(),
        start = performance.now();
      let peak = process.memoryUsage().rss;
      const sampler = setInterval(
        () => (peak = Math.max(peak, process.memoryUsage().rss)),
        20,
      );
      const paths = [
        "/api/donations?status=available&limit=10",
        "/api/notifications?limit=10",
        "/api/analytics/summary",
        "/api/matching",
      ];
      const byEndpoint = [];
      for (const route of paths) {
        const result = await Promise.all(
          Array.from({ length: concurrent }, (_, i) => request(route, i)),
        );
        const sorted = result.map((r) => r.ms).sort((a, b) => a - b);
        byEndpoint.push({
          route,
          requests: result.length,
          statuses: result.reduce(
            (m, r) => ((m[r.status] = (m[r.status] || 0) + 1), m),
            {},
          ),
          meanMs: sorted.reduce((a, b) => a + b, 0) / sorted.length,
          p50Ms: quantile(sorted, 0.5),
          p95Ms: quantile(sorted, 0.95),
          p99Ms: quantile(sorted, 0.99),
          payloadBytes: result.reduce((s, r) => s + r.bytes, 0),
        });
        assert.ok(
          result.every((r) => r.status === 200),
          route + " unexpected failure",
        );
      }
      const claimFood = await Donation.create({ ...food(0), _id: undefined });
      const claims = await Promise.all(
        Array.from({ length: concurrent }, (_, i) =>
          request(`/api/donations/${claimFood.id}/claim`, i, "POST", {}),
        ),
      );
      assert.equal(claims.filter((r) => r.status === 200).length, 1);
      assert.ok(claims.every((r) => [200, 409].includes(r.status)));
      const elapsed = performance.now() - start,
        used = process.cpuUsage(cpu);
      clearInterval(sampler);
      lag.disable();
      const connections = (await mongoose.connection.db.admin().serverStatus())
        .connections;
      output.stages.push({
        concurrentClients: concurrent,
        requests: concurrent * 5,
        elapsedMs: elapsed,
        requestsPerSecond: (concurrent * 5) / (elapsed / 1000),
        endpoints: byEndpoint,
        claim: {
          winners: 1,
          expectedConflicts: concurrent - 1,
          p95Ms: quantile(
            claims.map((r) => r.ms).sort((a, b) => a - b),
            0.95,
          ),
        },
        cpuMs: (used.user + used.system) / 1000,
        peakRssBytes: peak,
        eventLoopP95Ms: lag.percentile(95) / 1e6,
        databaseConnections: connections.current,
      });
    }
    // Read-only query parity benchmark: old 30 per-record queries versus one scoped aggregation.
    const records = Array.from({ length: 30 }, () => ({
      _id: new mongoose.Types.ObjectId(),
      donor: donor._id,
      recipient: actors[0]._id,
      volunteer: actors[1]._id,
      thread: 1,
    }));
    await Message.insertMany(
      records.flatMap((record) =>
        Array.from({ length: 5 }, (_, i) => ({
          delivery: record._id,
          thread: 1,
          sequence: i + 1,
          sender: actors[1]._id,
          body: "Fixture message",
          unreadFor: [donor._id],
        })),
      ),
    );
    const times = { old: [], batched: [] };
    for (let i = 0; i < 10; i++) {
      let start = performance.now();
      const counts = await Promise.all(
        records.map((r) =>
          Message.countDocuments({
            delivery: r._id,
            thread: r.thread,
            unreadFor: donor._id,
          }),
        ),
      );
      times.old.push(performance.now() - start);
      start = performance.now();
      const batched = await unreadCounts(records, donor);
      times.batched.push(performance.now() - start);
      assert.deepEqual(
        counts,
        records.map((r) => batched.get(`${r._id}/1`)),
      );
    }
    output.unreadOptimization = {
      rows: 30,
      beforeQueries: 30,
      afterQueries: 1,
      repetitions: 10,
      beforeMeanMs: times.old.reduce((a, b) => a + b) / 10,
      afterMeanMs: times.batched.reduce((a, b) => a + b) / 10,
    };
    const { enqueue, processOne } = require("../server/jobs/queue");
    const { createHandlers } = require("../server/jobs/handlers");
    const handlers = createHandlers(app.get("io"));
    for (let i = 0; i < 50; i++)
      await enqueue({
        key: "load-inbox-" + i,
        kind: "workflow-inbox",
        user: actors[i]._id,
        noticeId: new mongoose.Types.ObjectId(),
        noticeTitle: "Food picked up",
      });
    let started = performance.now();
    for (let i = 0; i < 50; i++)
      assert.equal(
        (await processOne(handlers, { key: "load-inbox-" + i })).outcome,
        "completed",
      );
    output.queue = {
      jobs: 50,
      elapsedMs: performance.now() - started,
      jobsPerSecond: 50 / ((performance.now() - started) / 1000),
      handler: "actual persistent workflow inbox, no provider sends",
    };
    // Login shares the normal IP limiter. Report throttling explicitly instead of disabling it.
    output.login = [];
    for (const concurrent of [10, 50, 100]) {
      const results = await Promise.all(
        Array.from({ length: concurrent }, (_, i) =>
          request("/api/auth/login", i, "POST", {
            email: actors[i].email,
            password,
          }),
        ),
      );
      const times = results.map((r) => r.ms).sort((a, b) => a - b);
      assert.ok(results.every((r) => [200, 429, 503].includes(r.status)));
      output.login.push({
        concurrentClients: concurrent,
        statuses: results.reduce(
          (m, r) => ((m[r.status] = (m[r.status] || 0) + 1), m),
          {},
        ),
        p95Ms: quantile(times, 0.95),
        note: "Normal IP/account limits and four-slot password-work budget remain enabled; 429/503 are explicit protective rejections.",
      });
    }
    fs.mkdirSync("docs/verification", { recursive: true });
    fs.writeFileSync(
      process.env.FOODSHARE_BENCHMARK_OUTPUT ||
        "docs/verification/load-latest.json",
      JSON.stringify(output, null, 2) + "\n",
    );
    console.log(
      "PASS controlled load, single-winner claims, unread parity and inbox throughput; results saved.",
    );
  } finally {
    global.fetch = actualFetch;
    await app.shutdown();
    await replica?.stop();
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error("Controlled benchmark failed:", error.name, error.message);
  process.exitCode = 1;
});
