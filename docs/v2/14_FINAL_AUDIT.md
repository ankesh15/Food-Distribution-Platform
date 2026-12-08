# Final source and release audit

29 November 2026. Baseline before this task: d5a321d, completed matching/UI/analytics work, 162 backend/50 frontend tests, no complete production Compose/recovery path and several unmeasured assumptions. Current application retains its MERN architecture and all supported direct pickup/delivery workflows. Local implementation of Phases 12–14 is complete; **public release is not approved or unconditionally ready**.

Review method: read AGENTS, historical implementation/security/architecture reports and learning guides; compare actual domain routes, models, providers, contexts/pages, worker/socket/matching/analytics/configuration with those claims; reproduce confirmed defects; execute isolated layered tests, load, browser and container/recovery checks; re-read final changed boundaries separately. The same engineer performed this review, not an independent third-party certification. [Static source inventory](../verification/14-source-review.json) records literal import analysis; it cannot prove runtime graph behavior or exhaust every human interaction. No misleading random statistics/GPS or placeholder success was found in the inspected current flows. Math.random only supplies a transient toast identifier, not operational data.

Historical reconciliation: old Phase 1 links/counts refer to .js/CRA and missing workflows that later phases replaced. Vite, secure sessions/recovery, organization/volunteer verification, persistent jobs, privacy, delivery/chat, matching and real analytics now exist and have local tests. Old claims of unsupported volunteer/GPS/recovery or missing inbox no longer describe current source. Inactive-user campaigns remain explicitly 501; richer ML, multi-donation batching, partial quantities, dark mode and push remain deferred rather than advertised as completed.

## Confirmed findings and disposition

| ID | Severity / status | Evidence, reproduction and cause | Result / acceptance |
|---|---|---|---|
| P12-001 | Medium, fixed/confirmed | Unsafe-key regex failed seven red cases in server/index.js; dollar/dot/bracket keys reached routing. | Recursive guard rejects eight regression cases and preserves ordinary values. Other validation means exploitation was not established. |
| P12-002 | Medium, fixed/confirmed | Logistics unread count issued one query per row. 30-row fixture measured 30 queries. | Participant/thread-scoped aggregate preserves counts with one query; regression and before/after artifacts. |
| P12-003 | High, fixed/confirmed | Disable donor after publication/reservation; claim/pickup could still succeed. | Active verified donor rechecked with transaction revision guard; disabled donor actions return 409 with unchanged state. |
| P12-004 | Medium, fixed/confirmed gap | Route render exception had no outer recovery boundary. | Accessible reload fallback, no private exception text; two component tests. |
| P12-005 | Low, fixed/confirmed | Forecast holdout recomputed unchanged training mean in a loop. | Hoisted calculation; deterministic output tests and actual synthetic microbenchmark. |
| P12-006 | Medium, fixed/confirmed bottleneck | 100 concurrent sign-ins produced ~26.5-second p95 locally. | Four-slot work admission, explicit 503/Retry-After, retained bcrypt/rate limits; success/failure release tested. |
| P13-001 | High for recovery tool, fixed during implementation | New restore command exited zero but recovered zero records: URI db filter conflicted with namespace remap. | Strip tool filter while retaining authSource, include source namespace, assert per-collection counts. Actual three-user/one-donation restore and image equality pass; empty-target guards retain safety. |
| P13-002 | Medium for recovery tool, fixed during implementation | Wrong-key/output error cleanup could remove an existing destination file. | Exclusive destination creation occurs before owned-file cleanup; wrong-key/tamper/existing-output regression passes. |
| P14-001 | Medium, fixed/confirmed | scripts/create-admin.js ignored *_FILE config. Baseline VM reproduction (dotenv mocked to avoid saved settings) exited 1 with missing MONGODB_URI despite file configuration. | Load common mounted settings before MFA, ignore saved .env in production, add configuration-only check. Real subprocess regression succeeds without database connection, bad private config stays out of output. |
| P14-002 | Medium verification gap, fixed/confirmed | Original find command passed several filenames to one node --check invocation, which checked only the first; a valid first and invalid later file returned zero. | Dependency-free per-file checker returns failure for any invalid file, with an actual CLI regression; lint also parses backend sources. |
| P14-003 | Medium privacy, fixed/confirmed | A real stopped-upstream Caddy error included controlled private query values despite access logging being off; the new negative test failed. | Default proxy runtime formatter removes request/address fields, keeps error/status metadata, and the same outage test now passes without logging query/bearer markers. |
| P14-004 | Medium recovery tooling, fixed/confirmed | Restore attempted to remove/recreate an existing empty upload destination; a mountpoint/parent permissions can reject this, while the earlier fixture used a subdirectory. | Preserve the existing empty directory and permissions, reject symlinks/nonempty targets. Regression checks inode/mode/data and actual Docker restore now targets the mounted root. |

Detailed causes/reproduction/expected/actual fixes are in [Phase 12 fixes](12_BUG_FIXES.md), [infrastructure report](13_IMPLEMENTATION_REPORT.md), recovery source/tests and final test evidence. All new tests preserve existing validation/security; no test was disabled to obtain a pass.

## Remaining findings and blockers

R14-001, high release gate: exact final image scan retains 33 high package findings and one critical zlib alert, with no listed fixed package. [Raw scan](../verification/13-container-final.json). This confirms scanner output, **not application exploitability**. Debian notes the flagged Bookworm contrib/minizip code is not built; [primary vendor evidence](https://security-tracker.debian.org/tracker/CVE-2023-45853). No blanket ignore/unfixed exclusion was added. Rebuild/rescan, review vendor status/reachability and obtain an explicit release-risk decision before public deployment.

R14-002, medium: 18 moderate root development-tree advisories remain in Jest/glob/minimatch; runtime and frontend audits have zero findings. Do not accept untrusted patterns in test tooling or force an incompatible major downgrade merely to erase the count.

R14-003, high operational gate: real domain/certificate renewal, SMTP/SMS acceptance/delivery, MFA enrollment/recovery, routing contracts, physical GPS/assistive devices, off-host backup/key recovery, alert delivery and sustained staging workloads are unverified. Configuration plus mocks is not equivalent to live acceptance.

R14-004, medium architectural restriction: process-local limits/socket fanout and a single-host image volume require one app instance. Shared limits, revocation/socket adapters and distributed storage must precede horizontal deployment. Standalone Mongo cross-document guarantees remain weaker; production logistics needs a protected replica set.

R14-005, low/medium UX/performance limitations: large shared frontend chunk warning and diagnostic admin CLS ~0.128 remain; local browser evidence is not field performance/WCAG certification. Full all-form browser automation and physical assistive testing are incomplete, although API/core component and 72 page/viewport checks pass.

No newly confirmed broken core workflow remains after fixes in the exercised scope. Remaining coverage gaps do not become claims of absence of vulnerabilities. No production credentials/data/messages were used, no migration/deployment was executed and no Git commit/push was requested in this task.
