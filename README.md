# FoodShare — Food Distribution Platform

FoodShare coordinates surplus-food donations, direct recipient pickup and approved volunteer delivery. It combines declared food-handling constraints, organization review, private coordination and record-based impact reporting in a MERN application.

**Status:** locally verified application and recovery workflows; public release requires the outstanding security, configuration and operational gates in the [release checklist](docs/v2/14_RELEASE_CHECKLIST.md). No production usage, guaranteed food safety or operational ML accuracy is claimed. Current results are in the [final test report](docs/v2/14_FINAL_TEST_REPORT.md); older phase reports describe their historical checkout.

## What it does

| Role / capability | Implemented behavior |
|---|---|
| Donor | Email or username sign-in, profile, food listings/images, pickup windows, safety declarations, edit/cancel rules and donation history. |
| Recipient / organization | Individual accounts remain supported; discovery/search/maps, receiving requirements, explainable recommendations, community requests, claims and direct pickup. |
| Volunteer | Independent registration, reviewed evidence/approval, availability/capacity, compatible tasks, atomic acceptance, coded handover, scoped chat and consent-based active location. |
| Administrator | MFA-protected access, user moderation, organization/volunteer review, incidents, actual-record statistics, safe report exports and protected queue/operations monitoring. |
| Reliability | Persistent notifications, Mongo-backed jobs, bounded retries/leases, consent/preferences, retention and image cleanup. |
| Analytics | Role-scoped source aggregates, original-unit quantities, deterministic events/replay and history-gated baseline forecasts. |

Signup and login use an email address, a username, or both. New normal accounts sign in immediately by default. SMTP enables optional email verification and password recovery. SMS and OSRM routing are separate optional integrations. Without routing, the UI reports unavailable travel recommendations instead of inventing a route. Food declarations and eligibility checks support coordination; human handling and local compliance remain necessary.

## Stack and architecture

React 19, Vite 8, React Router, MUI, gradual TypeScript; Node 22, Express 5, Mongoose 7, MongoDB replica transactions and Socket.IO. Jest/Supertest, Vitest/Testing Library, Chrome/axe, Docker/Caddy and GitHub Actions provide verification and deployment tooling. Redis and a separate ML inference service are not currently required.

```mermaid
flowchart LR
  Browser[React / Vite] -->|HTTPS| Proxy[Caddy]
  Proxy --> App[Express domains + Socket.IO]
  App --> DB[(MongoDB replica)]
  App --> Worker[Mongo durable worker]
  Worker --> DB
  Worker --> Providers[SMTP / optional SMS]
  App --> Images[Persistent image volume]
  App --> Roads[Configured road provider]
```

```mermaid
erDiagram
  USER ||--o{ DONATION : creates
  USER ||--o{ SESSION : owns
  USER ||--o| ORGANIZATION : represents
  USER ||--o| VOLUNTEER_PROFILE : volunteers
  DONATION ||--o| DELIVERY : coordinates
  DELIVERY ||--o{ DELIVERY_EVENT : records
  DELIVERY ||--o{ DELIVERY_MESSAGE : scopes
```

The modular monolith separates routes, validation, access checks, lifecycle services and database operations. Shared lifecycle definitions keep clients consistent; the server remains authoritative.

```mermaid
stateDiagram-v2
  available --> claimed: recipient reserves
  claimed --> pickedUp: direct collection
  pickedUp --> completed: recipient confirms
  available --> cancelled: donor cancels
  claimed --> cancelled: allowed cancellation
  available --> expired: deadline elapsed
```

Stored direct-pickup status is `picked-up`. Volunteer delivery has its own available → assigned → picked-up → in-transit → delivered states, plus guarded failed/cancelled/reassignment paths. Atomic predicates, versions, transactions and unique active-assignment constraints prevent duplicate winners. Direct pickup remains supported.

## Run locally

Use Node **22.13+ within Node 22** and npm for host-side checks. Docker Engine/Compose supplies the isolated replica database and captured email in the simplest local setup. Do not overwrite an existing `.env`; it may contain real external-service settings.

```sh
git clone https://github.com/ankesh15/Food-Distribution-Platform.git
cd Food-Distribution-Platform
git switch codex/foodshare-modernization
npm ci
npm ci --prefix client
# Explicit example file prevents loading an existing root .env.
docker compose --env-file ops/development.env.example -f compose.development.yaml up --build
```

Open [the local app](http://localhost:3000) and [captured development mail](http://localhost:8025). Register and you’ll be signed in automatically. To enable password recovery, request verification in your profile and open the link in captured mail. MongoDB is internal, not published to the host. There are no committed default admin credentials. Stop while preserving development records:

```sh
docker compose --env-file ops/development.env.example -f compose.development.yaml down
```

Root npm configuration skips the optional install-time Mongo test-binary fetch; database tests still obtain/start the explicitly selected test binary. For an existing package cache, `npm ci --offline` can recover from registry outages; it fails if required packages are absent. Do not bypass lockfile integrity checks.

For native development, provision an isolated local MongoDB replica, create a fresh configuration from [.env.example](.env.example) without replacing saved settings, then `npm run dev` (API 5000, Vite 3000). Vite proxies `/api`, `/uploads` and `/socket.io`. Prefer the container setup when existing environment files reference external services.

## Test and build

Tests create their own disposable databases and mock external messaging/routing. Do not pass a production URI to operator scripts.

```sh
npm run test:all
npm run test:coverage
npm run lint
npm run typecheck
npm run format:check
npm run check:server
npm run build
npm run test:browser
npm run test:load
docker build -t foodshare:release .
docker build --target backup -t foodshare:backup .
npm run test:production
```

Browser tests require Google Chrome at `/usr/bin/google-chrome` and OpenSSL; production smoke needs Docker Compose, the two built images and temporary loopback services. A machine-specific bridge download timeout required `--network=host` for local verification builds; see the [Docker guide](docs/v2/13_DOCKER_GUIDE.md). This affects build networking, not deployed runtime isolation. Build-size warnings and failed/blocked security gates are reported openly.

## Security and configuration

Access JWTs last at most ten minutes and are held in memory. Refresh credentials use secure HttpOnly host-only cookies, hash-backed rotation/reuse detection and device sessions. Protected APIs check stored session/account state, roles and object membership. Cookie mutations require an allowed Origin and CSRF header. Password changes revoke sessions; public registration cannot create admins. Private evidence is encrypted in MongoDB and expires by policy. Images are signature-validated/reencoded and owner-linked. Sockets and current location require authenticated membership and consent.

Production requires independent JWT keys, exact HTTPS `CLIENT_URL`, a protected replica URI, administrator TOTP enrollment and an independent evidence-encryption key. Allowlisted `NAME_FILE` settings support mounted secrets; never put private values into `VITE_*` browser variables. Production reads its explicitly configured environment. Existing databases need the identifier index migration. SMTP can be enabled through the optional production Compose override. See the [authentication guide](docs/v2/AUTHENTICATION_SIMPLIFICATION.md). See [.env.production.example](.env.production.example), [deployment](docs/v2/13_DEPLOYMENT_GUIDE.md) and [threat model](docs/v2/03_THREAT_MODEL.md).

Matching filters mandatory safety/capacity/window constraints before weighted ranking. Road travel is provider-derived and directed. Route planning supports the legal two-stop order of one assignment; global vehicle batching is deferred. Analytics is source-scoped, keeps units separate and does not invent meals, carbon savings or people served. Forecasts are deterministic baselines with chronological evaluation and insufficient-data fallback, not claims of advanced production ML.

## Deployment and operations

Production Compose serves one app behind Caddy with persistent images and an independently secured MongoDB replica. File secrets, read-only/non-root runtime, resource limits, protected monitoring and graceful shutdown are prepared. Backups authenticate encrypted snapshots and only restore into empty targets; source counts and restored image bytes are checked in the disposable exercise. Off-host backup scheduling/key recovery and real alerts still need operator verification.

Strict container scanning currently remains blocking; vendor-qualified findings are documented rather than suppressed. CI also runs CodeQL, dependency/history scans, tests/builds and local production smoke. A GitHub-hosted run is not claimed until these changes are pushed and observed. **No automatic production deployment is configured.**

## Documentation and real screenshots

- [Final implementation report](docs/v2/FINAL_IMPLEMENTATION_REPORT.md), [feature verification](docs/v2/14_FEATURE_VERIFICATION.md), [security review](docs/v2/14_FINAL_SECURITY_REPORT.md), [release checklist](docs/v2/14_RELEASE_CHECKLIST.md).
- [Architecture](docs/v2/05_ARCHITECTURE.md), [database](docs/v2/05_DATABASE_DESIGN.md), [OpenAPI](docs/api/openapi.yaml), [background jobs](docs/v2/06_BACKGROUND_JOBS.md), [logistics](docs/v2/08_VOLUNTEER_AND_LOGISTICS.md).
- [Matching](docs/v2/09_MATCHING_ENGINE.md), [route planning](docs/v2/09_ROUTE_OPTIMIZATION.md), [analytics/data](docs/v2/11_ANALYTICS_ARCHITECTURE.md), [baseline models](docs/v2/11_ML_MODELS.md).
- [Monitoring](docs/v2/13_MONITORING.md), [operations](docs/v2/13_OPERATIONS_RUNBOOK.md), [disaster recovery](docs/v2/13_DISASTER_RECOVERY.md), [CI](docs/v2/13_CICD.md).
- [Learning guide](docs/learning/COMPLETE_PROJECT_GUIDE.md), [100 interview questions](docs/learning/INTERVIEW_PREPARATION.md), [portfolio material](docs/learning/PORTFOLIO_AND_RESUME.md), [cumulative progress](docs/v2/DEVELOPMENT_PROGRESS.md).

These are actual earlier local fixture captures; current checks are documented separately.

![Donation dashboard](docs/v2/screenshots/-dashboard-1440.png)
![Mobile donation dashboard](docs/v2/screenshots/-dashboard-390.png)

## Limits and contributing

Live provider deliverability/routing contracts, public DNS/TLS, physical GPS, assistive technologies, offsite recovery, alert ownership and sustained staging load remain external gates. Richer ML, partial-quantity fulfillment, multi-donation batching, push and dark mode are deferred. Inactive-account campaigns explicitly report unsupported. Single-instance limits/socket fanout/filesystem storage need shared infrastructure before horizontal scaling.

Read [AGENTS.md](AGENTS.md) and previous reports before changes. Reproduce confirmed bugs, add regression tests, preserve working behavior and user changes, use isolated databases and never commit secrets. Submit focused changes with actual verification evidence and migration notes. Keep new work within the authorized scope.

Licensed under the [MIT License](LICENSE).
