# Phase 12 actual test results

29 November 2026. Baseline d5a321d: 162 backend tests/14 suites and 50 frontend tests/11 suites. Final review: **173 backend tests/16 suites and 52 frontend tests/12 suites passed**, no skips. 72 real-browser responsive/axe combinations and offline/session/socket checks passed. Production build, lint, type, format and server syntax checks passed; build retains its large-chunk warning. Runtime dependency audits and complete frontend audit have zero findings; root development tree has 18 moderate findings.

Commands executed (prefix isolated commands with `env -i PATH="$PATH" CI=true`):

```sh
npm test -- --coverage --coverageReporters=json-summary --coverageReporters=lcov '--collectCoverageFrom=server/**/*.js' '--collectCoverageFrom=!server/test/**'
npm test -- --runTestsByPath server/test/inputStructure.test.js
npm test -- --runTestsByPath server/test/platform.test.js server/test/databaseArchitecture.test.js
npm run test:coverage
npm run test:client
npm run lint
npm run typecheck
npm run format:check
npm run check:server
npm run build
FOODSHARE_SCREENSHOT_DIR=/tmp/foodshare-12-screenshots npm run test:browser
npm run test:load
node scripts/evaluate-forecasts.js
npm audit --json
npm audit --omit=dev --json
npm audit --prefix client --json
npm audit --omit=dev --prefix client --json
git diff --check
```

Full source coverage (not test-file coverage): lines 91.15%, statements 86.05%, functions 87.71%, branches 77.2%. [Exact counts](../verification/12-coverage.json). Remaining branches include uncommon driver/provider failures, process signals and deployment-only startup. Percentages do not prove absence of defects; no threshold or security assertion was disabled.

Failure history: unsafe-key regression initially had seven failures; disabled-donor regression initially returned 200 rather than 409. Both now pass. The first account-budget full run failed fixture setup in two suites (21 assertions affected): 5–7 simultaneous fixture registrations exceeded the explicit four-slot admission limit. Setup now registers accounts sequentially; assignment/claim race tests remain concurrent. An initial environment-restricted run could not open loopback listeners (EPERM) and was terminated; a permitted isolated rerun exited zero. Its child briefly shared a log path; passing summary/coverage were extracted before stale log suffixes. Future runs use separate logs. These failures are documented, not counted as passes.

Workflow evidence: platform covers registration, verification/login/refresh/logout, profile, donation CRUD, direct claim/pickup/completion, requests, moderation and notification history; foodSafety covers organization documents/review/holds/incidents; logistics covers volunteer approval, availability, competing acceptance, scoped chat, codes, stale tracking, cancellation/failure and integrated completion; matching covers eligibility, weights, fallback, geospatial explain and stale candidates; analytics covers scoped aggregates/CSV/events/forecast gates; background suites cover retries, provider failures, leases/crashes and retention. Frontend tests check forms/navigation/state/error behavior. Browser checks exercise actual pages/session integration; they do not fill every business form end to end. Together these layers provide evidence, not a claim of exhaustive browser coverage.

Redis failure: not applicable (queue is MongoDB). Multi-donation batching, advanced ML and dark mode remain deferred, not tested features. Live SMTP/SMS/routing, physical GPS, assistive devices, real production migration and sustained load remain external verification. No saved environment database or real messages used.
