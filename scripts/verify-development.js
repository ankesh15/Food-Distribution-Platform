const fs = require("fs"),
  path = require("path"),
  os = require("os"),
  { execFileSync } = require("child_process"),
  assert = require("assert/strict");
const project = "foodshare-dev-smoke-" + Date.now(),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-dev-smoke-")),
  file = path.join(dir, "compose.json");
const docker = (args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
const compose = (args) =>
  docker([
    "compose",
    "--env-file",
    "ops/development.env.example",
    "-p",
    project,
    "-f",
    file,
    ...args,
  ]);
(async () => {
  let configured = false;
  try {
    const c = JSON.parse(
      docker([
        "compose",
        "--env-file",
        "ops/development.env.example",
        "-f",
        "compose.development.yaml",
        "config",
        "--format",
        "json",
      ]),
    );
    c.name = project;
    for (const o of [c.volumes, c.networks])
      for (const x of Object.values(o)) delete x.name;
    delete c.services.app.build;
    c.services.app.image = "foodshare:development";
    c.services.app.ports = [
      { target: 3000, published: "0", host_ip: "127.0.0.1" },
    ];
    c.services.mail.ports = [
      { target: 8025, published: "0", host_ip: "127.0.0.1" },
    ];
    fs.writeFileSync(file, JSON.stringify(c));
    configured = true;
    compose(["up", "-d", "--wait", "--wait-timeout", "120"]);
    let origin = "http://" + compose(["port", "app", "3000"]).trim();
    compose([
      "exec",
      "-T",
      "app",
      "node",
      "-e",
      "if (!require('fs').existsSync('scripts/create-admin.js')) process.exit(1)",
    ]);
    let ok = false;
    for (let n = 0; n < 90; n++) {
      try {
        const r = await fetch(origin);
        if (
          r.ok &&
          (await r.text()).includes('id="root"') &&
          (await fetch(origin + "/api/health")).status === 200
        ) {
          ok = true;
          break;
        }
      } catch {
        /* The fixture may still be starting. */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.ok(ok);
    assert.equal((await fetch(origin + "/api/live")).status, 200);
    assert.equal((await fetch(origin + "/api/health")).status, 200);

    const password = require("node:crypto")
      .randomBytes(24)
      .toString("base64url");
    const email = "development-fixture@example.invalid";
    const headers = {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
      "X-FoodShare-CSRF": "1",
    };
    const registered = await fetch(origin + "/api/auth/register", {
      method: "POST",
      headers,
      body: JSON.stringify({
        username: "development-fixture",
        password,
        role: "donor",
        firstName: "Development",
        lastName: "Fixture",
      }),
    });
    assert.equal(registered.status, 201);
    const account = await registered.json();
    assert.ok(account.accessToken);
    assert.equal(account.user.isVerified, false);
    const requested = await fetch(origin + "/api/auth/email", {
      method: "POST",
      headers: { ...headers, Authorization: "Bearer " + account.accessToken },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(requested.status, 200);
    assert.equal((await requested.json()).verificationRequested, true);
    const capture = "http://" + compose(["port", "mail", "8025"]).trim();
    let captured;
    for (let n = 0; n < 100; n++) {
      const inbox = await (await fetch(capture + "/api/v1/messages")).json();
      captured = inbox.messages?.find((message) =>
        message.To?.some((person) => person.Address === email),
      );
      if (captured) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(captured, "Expected a verification email in isolated Mailpit");
    const detail = await (
      await fetch(capture + "/api/v1/message/" + captured.ID)
    ).json();
    assert.equal(typeof detail.Text, "string");
    const linkMatch = detail.Text.match(/https?:\/\/[^\s]+/);
    assert.ok(
      linkMatch,
      "Expected the actual plain-text account verification link",
    );
    const link = linkMatch[0];
    const token = new URLSearchParams(new URL(link).hash.slice(1)).get("token");
    assert.ok(token);
    const verified = await fetch(origin + "/api/auth/verify-email", {
      method: "POST",
      headers,
      body: JSON.stringify({ token, password }),
    });
    assert.equal(verified.status, 200);
    assert.equal(
      (await verified.json()).message,
      "Email address verified.",
    );
    const replay = await fetch(origin + "/api/auth/verify-email", {
      method: "POST",
      headers,
      body: JSON.stringify({ token, password }),
    });
    assert.equal(replay.status, 400);
    const login = await fetch(origin + "/api/auth/login", {
      method: "POST",
      headers,
      body: JSON.stringify({ email, password }),
    });
    assert.equal(login.status, 200);
    const session = await login.json();
    assert.ok(session.accessToken);
    assert.equal(session.user.email, email);
    const report = process.env.FOODSHARE_DEVELOPMENT_SMOKE_OUTPUT || path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-development-report-")), "smoke.json",
    );
    fs.writeFileSync(
      report,
      JSON.stringify(
        {
          scope: "disposable development Compose; no saved .env",
          checks: [
            "development target",
            "Vite SPA",
            "API proxy",
            "private replica initialization",
            "database readiness",
            "operator bootstrap packaged",
            "automatic username signup and optional captured verification email",
            "single-use verification through API proxy",
            "separate verified login and replay rejection",
          ],
          status: "passed",
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    console.log("Development smoke report:", report);
    console.log("PASS isolated development Compose and Vite/API proxy");
  } finally {
    if (configured) compose(["down", "--volumes", "--remove-orphans"]);
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(
    "Development smoke failed",
    e.name,
    e instanceof assert.AssertionError ? e.message : "infrastructure error",
  );
  console.error(
    JSON.stringify({
      category: e.name,
      site: e.stack
        ?.split("\n")
        .find(
          (line) =>
            line.trim().startsWith("at ") &&
            line.includes("verify-development.js:"),
        )
        ?.trim(),
    }),
  );
  process.exitCode = 1;
});
