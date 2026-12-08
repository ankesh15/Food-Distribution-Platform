// Disposable production-configuration smoke/restore. Never imports .env or accepts an external target.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const https = require("node:https");
const net = require("node:net");
const assert = require("node:assert/strict");
const { io } = require("socket.io-client");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const docker = (args, input) => {
  try {
    return execFileSync("docker", args, {
      encoding: "utf8",
      input,
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    error.operation =
      args[0] === "compose"
        ? args.slice(7, 10).join(" ")
        : args.slice(0, 3).join(" ");
    error.backupMode = args.includes("backup")
      ? "backup"
      : args.includes("restore")
        ? "restore"
        : undefined;
    throw error;
  }
};
async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-production-"));
  const project = "foodshare-smoke-" + randomBytes(4).toString("hex");
  const composeFile = path.join(dir, "compose.json"),
    envFile = path.join(dir, "config.env");
  const compose = (args, input) =>
    docker([
      "compose",
      "--env-file",
      envFile,
      "-p",
      project,
      "-f",
      composeFile,
      ...args,
    ], input);
  let configured = false;
  const started = Date.now();
  try {
    fs.chmodSync(dir, 0o700);
    const secrets = path.join(dir, "secrets");
    fs.mkdirSync(secrets, { mode: 0o755 });
    for (const [name, value] of Object.entries({
      access: randomBytes(48).toString("hex"),
      refresh: randomBytes(48).toString("hex"),
      documents: randomBytes(32).toString("hex"),
      database: "mongodb://mongodb:27017/foodshare_smoke?replicaSet=rs0",
      mfa: JSON.stringify({ "smoke-admin@example.invalid": "A".repeat(32) }),
      backup: randomBytes(32).toString("hex"),
      "restore-database":
        "mongodb://mongodb:27017/foodshare_smoke_restore?replicaSet=rs0",
    }))
      fs.writeFileSync(path.join(secrets, name), value, { mode: 0o444 });
    // Fixture secret files are mounted read-only; the parent host directory stays private. No production secrets involved.
    const probe = net.createServer();
    await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    fs.writeFileSync(
      envFile,
      `FOODSHARE_DOMAIN=localhost\nFOODSHARE_SECRETS_DIR=${secrets}\n`,
    );
    const config = JSON.parse(
      docker([
        "compose",
        "--env-file",
        envFile,
        "-f",
        "compose.production.yaml",
        "config",
        "--format",
        "json",
      ]),
    );
    const development = JSON.parse(
      docker([
        "compose",
        "--env-file",
        envFile,
        "-f",
        "compose.development.yaml",
        "config",
        "--format",
        "json",
      ]),
    );
    config.name = project;
    for (const object of [config.volumes, config.networks])
      for (const value of Object.values(object)) delete value.name;
    delete config.services.app.build;
    config.services.app.environment.CLIENT_URL = `https://localhost:${port}`;
    config.services.proxy.ports = [
      {
        target: 443,
        published: String(port),
        host_ip: "127.0.0.1",
        protocol: "tcp",
      },
    ];
    config.services.proxy.ports.push({
      target: 80,
      published: "0",
      host_ip: "127.0.0.1",
      protocol: "tcp",
    });
    config.services.mongodb = development.services.mongodb;
    config.services.initialize = development.services.initialize;
    for (const name of ["mongodb", "initialize"]) {
      config.services[name].networks = { internal: null };
      delete config.services[name].ports;
    }
    config.volumes.mongo = {};
    config.services.app.depends_on = {
      initialize: { condition: "service_completed_successfully" },
    };
    fs.writeFileSync(composeFile, JSON.stringify(config));
    configured = true;
    compose(["up", "-d", "--wait", "--wait-timeout", "120"]);
    const origin = `https://localhost:${port}`;
    const ca = compose(["exec", "-T", "proxy", "cat", "/data/caddy/pki/authorities/local/root.crt"]);
    const redirectAddress = compose(["port", "proxy", "80"]).trim();
    const redirect = await new Promise((resolve, reject) => {
      const req = require("node:http").get(
        "http://" + redirectAddress,
        { headers: { Host: "localhost" } },
        (res) => {
          res.resume();
          resolve({ status: res.statusCode, location: res.headers.location });
        },
      );
      req.on("error", reject);
    });
    assert.equal(redirect.status, 308);
    assert.ok(redirect.location.startsWith("https://localhost"));
    const call = (
      route,
      { method = "GET", body, token, cookie, headers = {} } = {},
    ) =>
      new Promise((resolve, reject) => {
        const payload = body === undefined ? undefined : JSON.stringify(body);
        const req = https.request(
          origin + route,
          {
            method,
            ca,
            headers: {
              ...headers,
              Origin: origin,
              "X-FoodShare-CSRF": "1",
              ...(payload
                ? {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                  }
                : {}),
              ...(token ? { Authorization: "Bearer " + token } : {}),
              ...(cookie ? { Cookie: cookie } : {}),
            },
          },
          (res) => {
            const bytes = [];
            res.on("data", (b) => bytes.push(b));
            res.on("end", () => {
              const text = Buffer.concat(bytes).toString();
              let data;
              try {
                data = JSON.parse(text);
              } catch {
                /* Non-JSON static response. */
              }
              resolve({
                status: res.statusCode,
                headers: res.headers,
                text,
                data,
              });
            });
          },
        );
        req.once("error", reject);
        req.setTimeout(10000, () =>
          req.destroy(new Error("Smoke request deadline")),
        );
        req.end(payload);
      });
    assert.equal((await call("/api/health")).status, 200);
    const markup = (await call("/deliveries")).text;
    const asset = markup.match(/<script[^>]*src="([^"]+)"/)[1];
    assert.equal(
      (await call(asset, { headers: { "Accept-Encoding": "gzip" } })).headers[
        "content-encoding"
      ],
      "gzip",
    );
    assert.ok((await call("/deliveries")).text.includes('<div id="root">'));
    // Actual production process startup; fixture seeding never invokes a real provider.
    const fixturePassword = randomBytes(24).toString("base64url");
    const seed = `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const mongoose = require('mongoose');
      const User = require('./server/models/User');
      const Donation = require('./server/models/Donation');
      const { saveImage } = require('./server/middleware/upload');
      const sharp = require('sharp');
      async function main() {
        assert.equal(process.getuid(), 1000);
        assert.equal(process.getgid(), 1000);
        const password = fs.readFileSync(0, 'utf8');
        await mongoose.connect(fs.readFileSync('/run/secrets/database', 'utf8'));
        let donor;
        for (const role of ['donor', 'recipient', 'admin']) {
          const user = await User.create({ email: 'smoke-' + role + '@example.invalid', password,
            role, isVerified: true, profile: { firstName: 'Smoke', lastName: 'Fixture' } });
          if (role === 'donor') donor = user;
        }
        const buffer = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'green' } }).png().toBuffer();
        const url = await saveImage({ mimetype: 'image/png', buffer }, donor.id);
        const now = Date.now();
        await Donation.create({ donor: donor._id, title: 'Smoke produce', description: 'Controlled fixture', foodType: 'produce',
          preparationDate: new Date(now - 3600000), expiryDate: new Date(now + 86400000),
          pickupWindow: { startTime: new Date(now - 60000), endTime: new Date(now + 3600000) },
          quantity: { amount: 1, unit: 'items' }, images: [{ url }],
          location: { address: { street: '1 Fixture', city: 'Pune', state: 'MH', zipCode: '411001', country: 'India' },
            coordinates: { type: 'Point', coordinates: [73.85, 18.52] } } });
        await mongoose.disconnect();
      }
      main().catch(() => process.exit(1));`;
    compose(["exec", "-T", "app", "node", "-e", seed], fixturePassword);
    const login = (role) =>
      call("/api/auth/login", {
        method: "POST",
        body: {
          email: `smoke-${role}@example.invalid`,
          password: fixturePassword,
          ...(role === "admin"
            ? {
                code: require("../server/services/adminMfa").codeAt(
                  Buffer.alloc(20),
                  Math.floor(Date.now() / 30000),
                ),
              }
            : {}),
        },
      });
    const donor = await login("donor");
    assert.equal(donor.status, 200);
    const cookies = donor.headers["set-cookie"].join(";");
    assert.match(cookies, /HttpOnly/);
    assert.match(cookies, /Secure/);
    assert.match(cookies, /__Host-foodshare-refresh/);
    const token = donor.data.accessToken;
    assert.ok(token);
    assert.equal((await call("/api/users/profile", { token })).status, 200);
    const restored = await call("/api/auth/refresh", {
      method: "POST",
      body: {},
      cookie: donor.headers["set-cookie"][0].split(";")[0],
    });
    assert.equal(restored.status, 200);
    await new Promise((resolve, reject) => {
      const socket = io(origin, {
        transports: ["websocket"],
        ca,
        auth: { token },
        extraHeaders: { Origin: origin },
        reconnection: false,
        timeout: 8000,
      });
      socket.once("connect", () => {
        socket.disconnect();
        resolve();
      });
      socket.once("connect_error", (error) => {
        socket.disconnect();
        reject(error);
      });
    });
    const recipient = await login("recipient");
    assert.equal(recipient.status, 200);
    const auth = { token: recipient.data.accessToken };
    assert.equal(
      (
        await call("/api/matching/preferences", {
          ...auth,
          method: "PUT",
          body: {
            origin: [73.85, 18.52],
            radiusMiles: 15,
            maxTravelMinutes: 60,
            handlingMinutes: 10,
            capacity: { amount: 10, unit: "items" },
            vegetarianOnly: false,
            routeConsent: true,
            storage: ["ambient"],
            categories: [],
            excludedAllergens: [],
          },
        })
      ).status,
      200,
    );
    for (const route of [
      "/api/donations?limit=10",
      "/api/matching",
      "/api/analytics/summary",
      "/api/analytics/forecast/demand?unit=items",
    ])
      assert.equal((await call(route, auth)).status, 200, route);
    const foods = await call("/api/donations?limit=10", auth);
    const image = foods.data.donations[0].images[0].url;
    assert.equal((await call(image)).status, 200);
    const admin = await login("admin");
    assert.equal(admin.status, 200);
    const operations = await call("/api/admin/operations", {
      token: admin.data.accessToken,
    });
    assert.equal(operations.status, 200);
    assert.ok(operations.data.worker.running);
    assert.ok(operations.data.worker.lastPollAt);
    assert.equal((await call("/api/admin/operations", auth)).status, 403);
    compose(["restart", "app"]);
    for (let i = 0; i < 60; i++) {
      if ((await call("/api/health").catch(() => ({}))).status === 200) break;
      await pause(500);
    }
    assert.equal((await call(image)).status, 200);
    // Real disposable database outage: liveness survives, readiness fails, reconnect restores data.
    compose(["stop", "mongodb"]);
    assert.equal((await call("/api/health")).status, 503);
    assert.equal((await call("/api/live")).status, 200);
    compose(["start", "mongodb"]);
    for (let i = 0; i < 90; i++) {
      if ((await call("/api/health").catch(() => ({}))).status === 200) break;
      await pause(500);
    }
    assert.equal((await call("/api/health")).status, 200);
    // Quiesce writers for a consistent cross-collection recovery exercise.
    compose(["stop", "app"]);
    assert.ok(
      compose(["logs", "--no-color", "app"]).includes(
        '"event":"server_stopped"',
      ),
    );

    const probeCredential = randomBytes(18).toString("base64url");
    const probeQuery = randomBytes(18).toString("base64url");
    const beforeProxyLogs = compose(["logs", "--no-color", "proxy"]);
    const beforeProxyErrors = (beforeProxyLogs.match(/http\.log\.error/g) || [])
      .length;
    assert.equal(
      (
        await call("/api/live?probe=" + probeQuery, {
          token: probeCredential,
        })
      ).status,
      502,
    );
    let proxyLogs;
    for (let n = 0; n < 20; n++) {
      proxyLogs = compose(["logs", "--no-color", "proxy"]);
      if (
        (proxyLogs.match(/http\.log\.error/g) || []).length > beforeProxyErrors
      )
        break;
      await pause(100);
    }
    assert.ok(
      (proxyLogs.match(/http\.log\.error/g) || []).length > beforeProxyErrors,
      "Expected a real proxy failure log",
    );
    assert.ok(
      !proxyLogs.includes(probeQuery),
      "Proxy error log must not contain private query values",
    );
    assert.ok(
      !proxyLogs.includes(probeCredential),
      "Proxy error log must not contain bearer values",
    );
    const backupImage = "foodshare:backup",
      destination = path.join(dir, "archives");
    fs.mkdirSync(destination, { mode: 0o777 });
    fs.chmodSync(destination, 0o777);
    const common = [
      "run",
      "--rm",
      "--network",
      project + "_internal",
      "-v",
      secrets + ":/secrets:ro",
      "-v",
      destination + ":/archives",
      "-e",
      "FOODSHARE_BACKUP_KEY_FILE=/secrets/backup",
    ];
    const sourceVolume = project + "_uploads",
      restoreVolume = project + "-restore-uploads";
    docker(["volume", "create", restoreVolume]);
    try {
      const backup = JSON.parse(
        docker([
          ...common,
          "-v",
          sourceVolume + ":/uploads:ro",
          "-e",
          "UPLOAD_DIR=/uploads",
          "-e",
          "FOODSHARE_BACKUP_URI_FILE=/secrets/database",
          backupImage,
          "backup",
          "/archives/snapshot.foodshare-backup",
        ]),
      );
      const dry = JSON.parse(
        docker([
          ...common,
          "-e",
          "UPLOAD_DIR=/restore",
          "-e",
          "FOODSHARE_BACKUP_URI_FILE=/secrets/restore-database",
          backupImage,
          "restore",
          "/archives/snapshot.foodshare-backup",
        ]),
      );
      const recoveryStart = Date.now();
      const apply = JSON.parse(
        docker([
          ...common,
          "-v",
          restoreVolume + ":/restore",
          "-e",
          "UPLOAD_DIR=/restore",
          "-e",
          "FOODSHARE_BACKUP_URI_FILE=/secrets/restore-database",
          backupImage,
          "restore",
          "/archives/snapshot.foodshare-backup",
          "--apply",
        ]),
      );
      const verify = compose([
        "exec",
        "-T",
        "mongodb",
        "mongosh",
        "mongodb://localhost:27017/foodshare_smoke_restore",
        "--quiet",
        "--eval",
        "const d=db.donations.findOne(); print(JSON.stringify({fixtureUsers:db.users.countDocuments(),fixtureDonations:db.donations.countDocuments(),hasImages:!!d?.images?.length})); if(db.users.countDocuments()!==3||!d||!d.images.length)quit(1); print('verified-three-users-one-donation')",
      ]);
      assert.match(verify, /verified/);
      const imageName = path.basename(image);
      docker([
        "run",
        "--rm",
        "--entrypoint",
        "node",
        "-v",
        sourceVolume + ":/source:ro",
        "-v",
        restoreVolume + ":/restore:ro",
        backupImage,
        "-e",
        `const fs=require('fs');require('assert').deepStrictEqual(fs.readFileSync('/source/'+${JSON.stringify(imageName)}),fs.readFileSync('/restore/'+${JSON.stringify(imageName)}))`,
      ]);
      // A second applied restore must refuse the now nonempty target.
      assert.throws(() =>
        docker([
          ...common,
          "-v",
          restoreVolume + ":/restore",
          "-e",
          "UPLOAD_DIR=/restore",
          "-e",
          "FOODSHARE_BACKUP_URI_FILE=/secrets/restore-database",
          backupImage,
          "restore",
          "/archives/snapshot.foodshare-backup",
          "--apply",
        ]),
      );
      const report = {
        scope:
          "disposable production Compose, internal fixture Mongo and no SMTP configuration",
        checks: [
          "startup without SMTP configuration",
          "SPA route",
          "HTTP-to-HTTPS redirect",
          "gzip asset compression",
          "database readiness",
          "non-root runtime with existing upload volume ownership",
          "HTTPS cookie/login/refresh",
          "WebSocket upgrade/auth",
          "discovery",
          "matching fallback",
          "analytics",
          "forecast fallback",
          "admin monitoring isolation",
          "worker poll",
          "persistent image across restart",
          "graceful stop",
          "database outage and reconnect",
          "encrypted backup dry run and empty-target restoration",
          "nonempty restoration rejection",
          "restored image byte equality",
          "proxy outage request-log redaction",
        ],
        backup,
        dry,
        apply,
        restoreElapsedMs: Date.now() - recoveryStart,
        totalElapsedMs: Date.now() - started,
      };
      const reportPath = process.env.FOODSHARE_PRODUCTION_SMOKE_OUTPUT || path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-production-report-")), "smoke.json",
      );
      fs.writeFileSync(
        reportPath,
        JSON.stringify(report, null, 2) + "\n",
        { flag: "wx", mode: 0o600 },
      );
      console.log("Production smoke report:", reportPath);
      console.log(
        "PASS production proxy/auth/socket/storage/worker and encrypted restore checks.",
      );
    } finally {
      docker(["volume", "rm", restoreVolume]);
    }
  } finally {
    if (configured) compose(["down", "--volumes", "--remove-orphans"]);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(
    "Production fixture verification failed; no production resources were used.",
  );
  console.error(
    error instanceof assert.AssertionError ? "Fixture assertion failed" : "Fixture infrastructure operation failed",
  );
  console.error(
    JSON.stringify({
      category: error.name,
      operation: error.operation,
      backupMode: error.backupMode,
      status: error.status,
      signal: error.signal,
      code: error.code,
      site: error.stack
        ?.split("\n")
        .find(
          (line) =>
            line.trim().startsWith("at ") &&
            line.includes("verify-production.js:"),
        )
        ?.trim(),
    }),
  );
  process.exitCode = 1;
});
