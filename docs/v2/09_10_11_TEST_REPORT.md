# Combined verification evidence

29 November 2026. Isolated configurations only. No production database, real email/SMS, personal dataset or live external route provider was used. Node v22.22.1, npm 9.2.0, Chrome 155.0.8059.39, axe-core 4.14.1; MongoDB test binary 8.2.6. Docker runtime Node 22.23.5. Current base commit ffe6eb1 plus the uncommitted working tree.

| Executed command / check | Actual outcome |
| --- | --- |
| `env -i PATH="$PATH" CI=true npm run test:all` | **162 backend tests in 14 suites and 50 frontend tests in 11 suites passed.** Includes security, real isolated MongoDB/replica-set, lifecycle/concurrency, provider failures, matching, complete logistics-to-analytics, PWA policy and component regressions. |
| Targeted matching suite after concurrent receipt review | 13 passed; simultaneous equivalent generation deduplicated and successful claim linked the receipt. |
| Targeted final analytics suite | 15 passed, including effective linked expiry with worker off, date index, source quality inspection and transaction/replay controls. |
| `npm run lint` | Passed with zero warnings. |
| `npm run typecheck` | Passed. |
| `npm run format:check` | Passed for configured TypeScript/shared paths; it is not a repository-wide JS formatting claim. |
| `npm run check:server` | Passed server/script syntax checks. |
| `env -i PATH="$PATH" CI=true npm run build` | Passed. Main JS 652.81 kB / 207.02 kB gzip; lazy feature chunks emitted. Existing >500 kB warning retained. |
| `env -i PATH="$PATH" node scripts/verify-browser.js` | Passed end to end, including cleanup: **72 responsive/accessibility page/viewport checks with no reported axe violations**, real session/cookie, Socket.IO, two-tab restoration/revocation and actual offline-server fallback/private-cache exclusion. |
| `docker build -t foodshare-modernization:local .` | Passed; local image only, not published. |
| `docker run --rm --network none ...` production module/image/assets smoke | Passed with randomly generated ephemeral keys inside the container. An initial deliberately weak fixture key was correctly rejected; final smoke used compliant temporary keys. No SMTP boot or database connection was attempted. |
| Root `npm audit --json --fetch-retries=0` | 18 moderate, 0 high/critical; all remaining findings are development dependencies. |
| Root `npm audit --omit=dev --json --fetch-retries=0` | 0 findings. |
| Frontend full and `--omit=dev` audit variants | Both 0 findings. |
| Python JSON Schema OpenAPI validation and local reference walk | Passed OpenAPI 3.1 and all local references, 93 documented operations. New endpoint authorization, filters, errors and examples documented. |
| Literal local require graph | 119 backend JS files, 500 edges, 0 detected cycles; dynamic computed imports excluded. |
| `git diff --check` | Passed; no destructive Git operation. |
| `node scripts/evaluate-forecasts.js` | Reproducible experimental synthetic baseline evaluation passed; see model evaluation report. |

## Performance measurements

- Phase 9 full pure scoring/sorting benchmark: 10,000 candidates in 190.36 ms; a later isolated concurrent-review run measured 218.87 ms. These exclude database and provider latency and vary with host load.
- Existing geo index fixture: 1 result, 1 document examined, 2 keys examined. No new geospatial index added.
- Reporting date index: 2,000 fixture records, 10 selected results, 10 documents and 10 keys examined; a natural scan examined 2,000 documents. This justifies the additive analytics_creation index, not all production workload performance.
- Historical Phase 4 main bundle was approximately 1.21 MB / 357 kB gzip. Current main is 652.81 kB / 207.02 kB gzip with separate route chunks. This is a historical comparison, not a controlled Web Vitals benchmark.
- Synthetic baseline holdout: MAE 1.476190, RMSE 1.812654 for 21 test days; not operational accuracy.

## Browser scope

Donor overview at 320/390/768/1440; donor browse/create/request/profile/inbox/map/deliveries/verification/safety/impact at 320/1440; home/login/volunteer registration/recovery at 320/390/1440; recipient overview/matches/requests/impact at 320/390/1440; volunteer deliveries/verification/impact at 320/390/1440; admin administration/verification/safety/deliveries/impact at 320/390/1440. Tables may scroll internally; document width does not overflow. Screenshot paths are under docs/v2/screenshots and contain synthetic fixture users only. Roles sharing a route reuse the screenshot filename; these are current screenshots, not before/after pairs.

axe checks WCAG A/AA rule tags through 2.2 and reports incomplete checks separately. Native labels/focus, skip navigation and MUI dialog behavior remain; manual screen-reader/touch/zoom verification is still needed. External tiles/fonts are blocked; stored map markers and fallback are real application UI. Registration intent renders in the browser and its submit/validation is component-tested; complete new-account email receipt is not browser-verified.

## Failures, skips and limitations

Earlier iterations exposed real contrast/scroll-focus issues, fixed before final passing scans. Harness corrections are documented in the integration audit. Expected negative-path logs include sanitized provider/storage/authentication failures. Node retains its punycode warning. No tests, validators, security middleware or warnings were disabled to obtain the results.

Unexecuted: hosted CI run, real SMTP/SMS/routing, physical GPS movement, actual production data quality/ML accuracy, sustained multi-instance load, hosted ingress/cookie rehearsal and backup restoration. These are explicit staging gates. Full accessibility conformance is not claimed. Remaining Jest/glob/minimatch advisories should be resolved through a separately tested development-tool update; npm's offered major downgrade was not applied blindly.

The final browser verifier additionally checks visible interactive controls for clipping outside the viewport, explicit keyboard Tab/Enter skip-link activation, and rendered map tile origin-only referrer policy. Intentional internal table/map scrolling and invisible native input overlays are excluded from the control-bound check; axe rules remain enabled. The final donor tag/review, navigation and filter fixes were followed by a fresh production build and frontend regression rerun.
