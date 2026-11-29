# Final executed verification

29 November 2026. Frozen-source complete backend run: **184 tests / 18 suites passed**, 87.767 seconds, no failed/skipped tests. Frontend fresh-install run: **52 tests / 12 suites passed**. Final real Chrome/axe run: **72 role/page/viewport checks passed**, with zero reported automated violations/clipped controls plus session/socket/two-tab/logout/offline checks. Widths sampled: 320, 390, 768 and 1440 CSS pixels. Physical accessibility/device review remains unverified.

## Results

| Check | Actual result |
|---|---|
| Root/client lockfile install | Initial registry attempts timed out; serialized integrity-checked offline installs succeeded (504 root/502 client packages). Optional Mongo test-binary postinstall is disabled; tests still execute MongoDB 8.2.6. |
| Backend/database/security/queue/socket/matching/analytics/forecast/recovery | 184 passing tests, 18 suites. Standalone and replica fixtures; provider mocks only. |
| Frontend components/forms/session/error handling | 52 passing tests, 12 suites. |
| Browser/session/responsive/axe/offline | 72 passing checks, plus actual HTTPS auth/socket/refresh/logout and private-cache exclusion. No complete WCAG/INP or all-form browser claim. |
| Inherited secret-file isolation | Eight input regressions pass with deliberately nonexistent operator *_FILE pointers; browser also clears the controlled pointer. No real secret mount read. |
| ESLint frontend/backend, types, configured formatting | Passed, zero lint warnings. Formatting command covers the configured typed/shared files; it is not a repository-wide style certificate. |
| Server/tool syntax | Passed using the corrected per-file checker. Regression proves a later invalid file fails; old batched Node command incorrectly exited zero. |
| Production Vite build | Passed; existing >500 kB shared-chunk warning remains visible. |
| Production/backup Docker builds | Passed with documented local --network=host workaround for bridge download timeouts; production runtime remains private/non-root/read-only. |
| Development Docker/Vite/API | Separate development target and disposable Compose smoke passed; API readiness awaited and database has no public port. Operator-tool packaging is checked; captured plain-text verification mail and API token consumption are exercised. |
| Production Compose smoke | Passed redirect/gzip/SPA/readiness/auth/cookies/refresh/socket/role isolation/worker/image restart/database outage/reconnect/graceful-stop checks, plus real upstream-error log redaction with positive error-record control. |
| Encrypted recovery | Passed GCM integrity/wrong-key/output/path/link tests and real empty-target restore with matching collection counts/image bytes; nonempty targets rejected. Existing mounted upload root/inode/permissions are preserved and destination symlinks are rejected. Latest tiny-fixture recovery interval 4345 ms, whole smoke 31141 ms. Not a production RTO. |
| Controlled final load | 10/50/100 clients passed; exactly one winner per claim race. All read endpoints returned 200; claim conflicts and login 429/503 remain separately counted. |
| Npm audits | Runtime root, full frontend and frontend runtime: zero. Root full tree: 18 moderate, zero high/critical; that audit command exits nonzero and is not called a clean security pass. |
| Gitleaks history | Reviewed exact six historical false positives; history scan then passes. Current public snapshot scan exits 1 for four already-reviewed fixture/prose false positives, zero confirmed real leaks. No broad exclusion added. |
| Container audit | Strict scan exits 1: 33 high package entries and one vendor-qualified critical zlib alert. Release gate remains red. |
| OpenAPI/docs | YAML parses, 850 local references resolve; current report/README/learning link targets and 100 primary interview answers checked. |
| Hosted CI/CodeQL, live providers/devices, offsite recovery | Not run here; external launch gates. No real messages or production deployment. |

Server-only source coverage: lines 3107/3404 (91.27%), statements 86.18%, functions 87.67%, branches 2033/2628 (77.35%). [Exact totals](../verification/14-coverage.json). Frontend/operator-script numerical coverage was not collected; those paths have component/integration/recovery assertions instead. Uncommon process/provider/driver branches and physical/external behavior remain gaps. No threshold/test/security assertion was disabled.

## Reproduction commands

Run from the repository root. Clean installs can use an existing valid npm cache during an outage; offline installation is not an up-to-date advisory check.

```sh
npm ci
npm ci --prefix client
# Executed recovery after registry timeouts:
MONGOMS_DISABLE_POSTINSTALL=1 npm ci --offline --cache /home/ankesh/.npm
MONGOMS_DISABLE_POSTINSTALL=1 npm ci --offline --prefix client --cache /home/ankesh/.npm
# Tests strip saved configuration; these commands were also run with env -i PATH="$PATH" CI=true.
npm run test:coverage
npm run test:client
npm run lint
npm run typecheck
npm run format:check
npm run check:server
npm run build
FOODSHARE_SCREENSHOT_DIR=/tmp/foodshare-final-screenshots npm run test:browser
FOODSHARE_BENCHMARK_OUTPUT=docs/verification/14-load-results.json npm run test:load
node scripts/evaluate-forecasts.js
npm audit --json
npm audit --omit=dev --json
npm audit --prefix client --json
npm audit --omit=dev --prefix client --json
docker compose --env-file .env.production.example -f compose.production.yaml config --quiet
docker compose --env-file ops/development.env.example -f compose.development.yaml config --quiet
docker build --network=host -t foodshare:release .
docker build --network=host --target backup -t foodshare:backup .
docker build --network=host --target development -t foodshare:development .
npm run test:production
node scripts/verify-development.js
git diff --check
```

Pinned scanner commands are in CI and the infrastructure report: Gitleaks git/dir with --redact; Trivy image --input of docker-save archive, --scanners vuln --severity HIGH,CRITICAL --exit-code 1. Local reference/document checks used Python/PyYAML without adding an application dependency. No GitHub workflow run is claimed.

## Failure history and limits

Unsafe-key cases failed before correction; disabled donor claim returned 200 instead of 409. A first four-slot admission run exceeded its budget during concurrent fixture setup: setup is now sequential while race tests remain concurrent. A restricted initial runner could not open local sockets; permitted isolated runs pass. A retry installer overlap caused ENOTEMPTY and was resolved by serializing installers. Default bridge APT downloads timed out; certificate verification stayed enabled, trusted CA roots and signed metadata are used, and the host-network build succeeded. The first backup image lacked a compatible library; the tools image now supplies its own libraries. Restore originally exited zero with no records; namespace/authentication handling plus count verification fixed it. Development smoke initially asserted before API readiness and now waits for readiness. Additional captured-mail test assumptions (HTML and auto-login) were corrected against the existing plain-text/verify-then-login contract; actual mail capture, verification, replay rejection and login then passed. A real private-query proxy log assertion failed before request/address filtering and passes afterward while confirming a new error record. These failed attempts are not counted as passing verification.

Redis failure tests are not applicable (Mongo queue). No rich model artifact exists, so artifact-deserialization checks are not applicable; baseline insufficient-data behavior is tested. Provider receipt, physical GPS/assistive tech, sustained load, public TLS and off-host key/backup recovery remain explicitly untested. [Feature classifications](14_FEATURE_VERIFICATION.md) and [release gates](14_RELEASE_CHECKLIST.md) define what can be relied on.
