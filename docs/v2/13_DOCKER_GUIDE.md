# Containers and local setup

Dockerfile stages: client-build installs locked frontend dependencies and builds Vite; runtime installs only locked server production dependencies, applies compatible Debian updates, removes unused npm/Corepack/Yarn and runs as node (UID 1000); development installs development dependencies; backup uses the official MongoDB image with its compatible tools/libraries and the same Node binary; final production aliases runtime so the default target never contains development tooling. No environment secrets or Git history enter the image. Runtime image still needs vendor-advisory resolution before public release.

```sh
# Self-contained local development; existing saved .env is NOT used.
docker compose --env-file ops/development.env.example -f compose.development.yaml up --build
# Browser: http://localhost:3000 ; captured mail UI: http://localhost:8025
# Stop, preserving local data:
docker compose --env-file ops/development.env.example -f compose.development.yaml down
```

Development is loopback-only; internal MongoDB initializes a single-node replica set automatically and has no host port. SMTP capture is local; never point this development template at a production provider. Registration verification links appear in capture UI. Signing secrets in development are ephemeral if not explicitly supplied: a server restart then invalidates sessions. For persistent local sessions mount separate development-only signing files through an ignored override. Watchers see source mounts. Production has no source mount, a read-only root filesystem, bounded temporary filesystem, dropped app capabilities, no-new-privileges, 2 CPU/1 GiB budget, PID limit, rotated JSON logs and 30-second shutdown grace. Tune budgets using staging measurements; these are bounds, not capacity guarantees.

Production Compose uses managed or independently secured replica URI files. SMTP is optional and the base configuration needs no SMTP file. Named uploads and Caddy data/config survive replacement. Never run `down --volumes` on an operational project. The verification script uses random isolated project/volume names and removes only its own disposable resources.

```sh
docker build -t foodshare:release .
docker build --target backup -t foodshare:backup .
npm run test:production
```

Smoke testing resolves the actual production Compose model, substitutes a temporary internal replica/capture provider, retains non-root/read-only app restrictions and Caddy, then checks auth/cookies/socket/storage/health/worker and recovery. No real messages or external database connection. Local certificate trust is relaxed only inside the test HTTPS client; application cookie/TLS policies stay enabled. Public ACME, SMTP delivery, provider routing and multi-host behavior remain unverified.

Local build-network issue: default bridge downloads timed out. Verification succeeded with `docker build --network=host` for these trusted local builds; runtime networking remains private/isolated. HTTPS certificate verification and signed APT metadata stay enabled; update failure fails the build. The image copies public CA roots from the pinned Mongo tools image. Standard builds may need host/network administrator remediation on affected machines. No certificate checks or security scans were disabled.

Root installation now disables mongodb-memory-server's optional install-time binary fetch through package configuration. Tests still start/download their explicitly selected MongoDB 8.2.6 binary with checksum checks. This avoids downloading a second test binary during dependency installation; it does not skip database tests. See the [official configuration](https://typegoose.github.io/mongodb-memory-server/docs/api/config-options/#disable_postinstall).

## Local administrator enrollment

The development image includes the operator bootstrap, but creates no default admin. Generate a separate development-only TOTP key with a trusted authenticator/password manager and store the lowercase account-email→32-character Base32-key JSON map in a protected file outside Git. Use an authenticator that can enroll that key; never reuse a production key or paste it into logs. Restrict read access to the operator/runtime UID 1000.

```sh
export FOODSHARE_DEV_MFA_FILE=/secure/development-mfa.json
docker compose --env-file ops/development.env.example -f compose.development.yaml -f ops/compose.admin.example.yaml up -d
docker compose --env-file ops/development.env.example -f compose.development.yaml -f ops/compose.admin.example.yaml exec app node scripts/create-admin.js --check-config
docker compose --env-file ops/development.env.example -f compose.development.yaml -f ops/compose.admin.example.yaml exec app node scripts/create-admin.js
```

The final command is interactive and prompts for a hidden password. It connects only to the configured local development replica and refuses existing-account overwrite. The file/config check does not connect or create an account. The disposable development smoke verifies the CLI is packaged; interactive enrollment still requires the operator.

The development regression uses the actual SMTP service with local Mailpit capture: register a username account, sign in automatically, add a recovery email, wait for the durable account email, parse the existing plain-text link, verify it, reject reuse and sign in separately. No external relay or real recipient is contacted. Verification intentionally does not auto-login. Production SMTP TLS/deliverability remains a separate live-provider gate.

On the specific bridge-network timeout encountered locally, the explicit development image tag also supports this build-only workaround:

```sh
docker build --network=host --target development -t foodshare:development .
docker compose --env-file ops/development.env.example -f compose.development.yaml up --no-build
```

Use the default bridge build on hosts where downloads work normally. This does not put the application runtime on the host network.
