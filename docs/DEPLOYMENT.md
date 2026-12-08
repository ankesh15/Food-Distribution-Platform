# Running and deploying FoodShare

## Local development

Use Node.js 22.13 or later on the Node 22 LTS line and an isolated MongoDB database for local development. Keep any existing `.env` and confirm its database target before starting:

```bash
npm ci
npm ci --prefix client
cp -n .env.example .env
# Edit .env locally: MONGODB_URI, JWT_SECRET, JWT_REFRESH_SECRET, CLIENT_URL.
npm run dev
```

Open `http://localhost:3000`. Vite proxies `/api`, `/uploads` and `/socket.io` to `http://127.0.0.1:5000`, preserving the browser Origin. Set `FOODSHARE_DEV_API_TARGET` in `client/.env` if Express uses a different port. Include the exact browser origin in `CLIENT_URL` when using a different hostname or frontend port. `npm run server` uses Node's built-in watch mode. `npm start` starts the API without watching. The backend waits for MongoDB and indexes before listening. Registration and recovery require verification email. Configure an isolated SMTP sink in development if testing these workflows interactively.

For a new, isolated local MongoDB instance, if needed:

```bash
docker run -d --name foodshare-local-mongo \
  -p 127.0.0.1:27017:27017 \
  -v foodshare-local-mongo:/data/db mongo:8.2
```

This is a development database. Do not expose an unauthenticated MongoDB port publicly. Use your existing database rather than starting a second container if it already provides the configured URI.

## Administrator bootstrap

Self-registration permits donors and recipients. Store an independent random 20-byte key encoded as 32 Base32 characters for each administrator under its lowercase account email in the secret-managed `ADMIN_TOTP_KEYS` JSON object. Enroll the key in a TOTP authenticator through an operator-controlled channel. The authenticator uses six digits, SHA-1 and a 30-second period.

Use `npm run admin:create` to provision a new verified admin, or `npm run admin:create -- --enroll-existing` for an existing active administrator. Confirm the database target before running these operator actions. Existing enrollment revokes prior sessions and retains the existing password. The command refuses to promote a non-admin account. After key rotation, re-enroll the intended administrator and verify sign-in. Keep keys and passwords out of chat, source control and command-line arguments.

## Verification

```bash
npm run check:server
npm run lint
npm run typecheck
npm run format:check
CI=true npm run test:all
CI=true npm run build
npm audit --omit=dev
npm audit --omit=dev --prefix client
```

Backend tests start a new disposable MongoDB instance on a local port, initialize indexes, and destroy only that temporary database on completion. They never load `.env`, and outbound integrations are disabled. The first test run needs internet access to download the official MongoDB 8.2.6 binary; later runs reuse `/tmp/food-mongo-binaries`. Tests require permission to bind loopback ports. The server suite includes its own socket client and does not require the frontend to be installed.

TypeScript checks cover the migrated client modules and the shared donation-status contract. Jest runs the backend suite and Vitest runs the frontend suite. The GitHub Actions workflow also builds the container. See the [modernization report](v2/04_TECHNOLOGY_MODERNIZATION.md) for the verified toolchain, browser compatibility and remaining developer dependency advisories.

The backend suite also starts a disposable MongoDB replica set for transaction tests. The [HTTP API specification](api/openapi.yaml) covers the mounted route methods, authentication and response contracts. Use the [database rollout procedure](v2/05_DATABASE_DESIGN.md#rollout-and-rollback) to verify the two new indexes and review legacy records on an isolated restore.

## Production

Required settings:

- `NODE_ENV=production`.
- `MONGODB_URI` for the intended authenticated database, including an explicit database name. Configure network access, TLS, backups and recovery at the database provider.
- Independent `JWT_SECRET` and `JWT_REFRESH_SECRET` values of at least 32 characters, generated with a cryptographically secure generator. Missing/placeholder/shared keys stop startup. Rotating keys signs users out.
- `CLIENT_URL` containing exact HTTPS origins (no paths, trailing slash or wildcard), comma-separated when needed. The first origin is the trusted base for account emails. Both Express and Socket.IO use the allowlist.
- `EMAIL_HOST`, `EMAIL_USER`, `EMAIL_PASS`, and optional `EMAIL_PORT` for SMTP. Production must be able to send verification and recovery mail.
- `FOODSHARE_VERIFICATION_DOCUMENT_KEY`, an independent 32-byte key encoded as hex. Generate it with `openssl rand -hex 32`, store it in the secret manager, and share it across instances. Preserve it for restoring retained evidence. See the [food safety rollout guide](v2/07_FOOD_SAFETY_AND_VERIFICATION.md#production-rollout).
- `ADMIN_TOTP_KEYS` with the administrator keys described above.
- `REFRESH_COOKIE_SAME_SITE` defaults to `lax`. Use same-site HTTPS unless a cross-site design is intentional and tested with supported browsers.
- `PORT` (default 5000).
- A persistent, writable `UPLOAD_DIR` or persistent storage mounted at `/app/server/uploads` in the container. Back it up with database data. The app uses local disk storage, so multiple instances need shared storage or a future object-storage adapter.
- `TRUST_PROXY_HOPS` only when the number of trusted reverse proxies is known. Leaving it unset is safer than trusting arbitrary forwarded IPs. The in-memory rate limiter is per process; a shared limiter is needed for horizontally scaled deployments.

Serve the app behind a TLS reverse proxy that supports WebSocket upgrades and passes the browser Origin header intact. Socket.IO uses WebSocket transport only. Set trusted proxy hops for HTTP rate limiting. `/api/health` returns 200 only with a connected database, otherwise 503; `/api/live` checks the process. Allow SIGTERM enough time for the ten-second shutdown window.

Use a MongoDB replica set where donation, request and moderation writes must commit with their inbox notifications. Standalone deployments keep best-effort inbox behavior with queued retries when the database can persist them. Structured API logs use `X-Request-Id` for correlation. Send logs to an access-controlled sink and define retention for security events.

```bash
npm ci
npm ci --prefix client
npm run build
# Supply the required production variables through your host's secret/config manager.
NODE_ENV=production npm start
```

Existing unverified users must complete email verification and set a password. All legacy sessions require sign-in again. Validate mail delivery and administrator enrollment in staging first. Express serves `client/build`, supports direct SPA route navigation and returns JSON 404s for unknown API, upload or `/static` paths. The production frontend defaults to `/api`, avoiding localhost URLs. For a separately hosted frontend, set `VITE_API_URL` and optionally `VITE_SOCKET_URL` before building and add the frontend HTTPS origin to `CLIENT_URL`. Existing `REACT_APP_API_URL` and `REACT_APP_SOCKET_URL` values remain compatible as build-time fallbacks. Client build variables are public. Keep secrets on the server.

## Container

```bash
docker build -t foodshare:local .
# Supply environment variables securely; mount persistent uploads before running.
# Example shape (replace values through your deployment/secret manager):
# docker run -d --env-file /secure/path/foodshare.env \
#   -p 127.0.0.1:5000:5000 -v foodshare-uploads:/app/server/uploads foodshare:local
```

The image builds the Vite frontend with same-origin API and socket URLs, installs only backend runtime dependencies in the final stage, runs as `node`, excludes `.env`/user uploads/test files from its context, and includes a database-aware health check.

## Provider integrations and operating limits

SMTP uses `EMAIL_HOST`, `EMAIL_PORT` (587 by default, or 465 with implicit TLS), `EMAIL_USER`, and `EMAIL_PASS`. Twilio uses `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_PHONE_NUMBER`. Google geocoding uses `GOOGLE_MAPS_API_KEY`. Verify actual provider delivery and quotas before launch. Without a geocoding key, unknown locations remain unmapped rather than receiving invented coordinates. Existing records that previously received fallback New York coordinates need operator review; this upgrade does not rewrite user records.

The map loads OpenStreetMap tiles and fonts load from Google. The food feed remains available for address-based discovery when tiles fail. In-app notifications persist for 90 days, and the paginated inbox counts unread messages across all pages. Nearby alerts require a separate account opt-in and a saved area. The MongoDB-backed worker sends permitted notifications with bounded retries, recovers expired leases and performs donation and upload maintenance. Leave `BACKGROUND_WORKER_ENABLED=true` for automatic work. Monitor `/api/admin/jobs/health` with administrator access. [Background job operations](v2/06_BACKGROUND_JOBS.md#deployment-and-operations)

Claims can be made in advance. Pickup requires the active window and unexpired food, and completion requires pickup. Elapsed, uncollected claims stay in history as expired and leave the active board. Donors can cancel before pickup. Automatic and manual pickup reminders use the same durable job keys per pickup and channel. The manual endpoint reports provider acceptance observed during the request and a separate queued count. The pickup board shows direct participant pickups. The inactive-user email endpoint returns 501.

Volunteer delivery under `/deliveries` requires a MongoDB replica set or sharded cluster for transactional writes. Use HTTPS for browser geolocation. Set the optional `FOODSHARE_OSRM_URL` to a trusted HTTPS OSRM base URL for road overlays on mapped car and van tasks. Use a provider approved to receive pickup and drop-off coordinates. See the [logistics security and staging procedures](v2/08_VOLUNTEER_AND_LOGISTICS.md#deployment-and-manual-verification).

## Matching, offline support and analytics rollout

Review docs/v2/09_10_11_IMPLEMENTATION_SUMMARY.md and 11_DATA_ENGINEERING.md before deployment. Optional FOODSHARE_MATCH_WEIGHTS controls validated ranking. Use an approved FOODSHARE_OSRM_URL and explain routing-coordinate consent; no public routing host is automatically configured. Existing production secrets, SMTP, MFA, verification encryption, HTTPS/cookies and replica-set requirements still apply.

The worker schedules analytics-maintenance every five minutes with existing bounded retries. Analytics remains source-backed while it is unavailable. Confirm additive collection/index initialization, retention, queue health and read-only data quality on a sanitized restore. Serve service-worker.js and manifest.json with no-cache update headers; APIs/uploads must bypass edge caches. The worker deliberately caches no private API responses or uploaded images. Test offline fallback and logout in staging.

Runtime dependency audits, local builds and synthetic tests do not replace staging provider delivery, backup/restore, actual device geolocation, load testing or legal food-safety review. Richer ML, multi-donation courier batching, full dark theme and push notifications remain explicitly deferred.
