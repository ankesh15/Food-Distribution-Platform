# Feature verification matrix

29 November 2026. “Verified” names the executed layer; it does not imply every physical device/provider was tested. Historical inventories are preserved separately.

| Feature | Classification | Actual evidence / remaining boundary |
|---|---|---|
| Donor/recipient/volunteer registration | Implemented and verified (API/component) | Validations, verification/recovery tokens, role allowlist; no self-admin. Real mail delivery requires external verification. |
| Login, refresh, persistence, device/all logout | Implemented and verified | Session/replay/version tests; real HTTPS cookie/socket/two-tab restoration/logout browser checks. Four-slot overload has explicit retry behavior. |
| Administrator MFA | Implemented and verified locally | TOTP/role tests and actual fixture MFA login through Caddy. Real enrollment/recovery still required. |
| Admin operator bootstrap | Implemented but partially verified | Mounted config/no-write subprocess test passes; interactive hidden password entry and real provisioning require operator verification. |
| Profile/settings and receiving preferences | Implemented and verified (API/components) | Scoped updates/preferences, session revocation on password change; all-device/manual browser variants remain external. |
| Donation create/edit/delete/cancel | Implemented and verified (API/components) | Current fields, owner guards, validation, image ownership and confirmation/error states. Browser suite does not fill every form. |
| Direct claim/pickup/completion | Implemented and verified | Atomic race, expiry/window/status/ownership, worker-independent expiry, disabled donor and integrated source/inbox facts. |
| Discovery/search/filter/maps | Implemented and verified locally | Query validation, coarse geo and explain, responsive pages; actual tile/provider/device behavior partly external. |
| Requests/commit/reopen/fulfillment | Implemented and verified (API) | Owned lifecycle, consistent inbox/outbox, structured measurements where available; no guessed conversion of legacy free text. |
| Organization/donor verification | Implemented and verified (API/components) | Restricted evidence, no self-review, retention and safe badge; local compliance/manual review procedures external. |
| Food safety and incidents | Implemented and verified (declared rules/API) | Deadlines, handling/storage/allergens, rejection/holds/investigation/disposition; not a guarantee of safe food. |
| Volunteer profile/approval/availability | Implemented and verified (API/components) | Independent role, evidence approval and valid requirements. Physical capacity remains a declaration. |
| Task acceptance/cancel/reassign/failure/history | Implemented and verified | Atomic competing acceptance, partial unique constraint, events/threads, collected-failure lock and direct/delivery race. |
| Handover codes | Implemented and verified | Authorized issuance, eight digits, bounded expiry/attempts, thread/purpose digest and replay prevention. |
| Live location and tracking map | Implemented but partially verified | Consent/auth/session/freshness/retention tests and rendered UI. Physical GPS permission/background/device reliability external; no fabricated movement. |
| Delivery chat/unread/reporting | Implemented and verified | Membership/thread restrictions, persistence/read state, report access and batched unread-count parity. |
| Matching/reasons/stale claims | Implemented and verified with mock roads | Mandatory constraints before scoring, fair-factor/tie behavior, bounded routing and revalidation. Approved live road service required. |
| Single-task route plan | Implemented but partially verified | Mock directed road geometry, legal two-stop order and deadline checks; public provider contract/traffic accuracy external. |
| Multi-donation vehicle optimization | Deferred | One active task per volunteer; no TSP/batching implementation is advertised. |
| Persistent notifications/unread/history | Implemented and verified | Durable inbox, counts/pagination/read state/navigation and socket restoration tests. |
| Email and optional SMS | Implemented but partially verified | Mocked failure/retry/consent and captured settings; real deliverability and sender configuration external. |
| Queue/cleanup/reminders | Implemented and verified locally | Leases/crashes/retries/dedup/outbox/retention tests; real service restart/outage and worker polling in containers. Provider send exactly-once is not guaranteed. |
| Admin management/moderation/exports | Implemented and verified (API/components) | Scoped users/donations/incidents, source statistics, safe CSV and real admin fixture pages. |
| Admin matching policy UI | Implemented/read-only | Displays configured weights. No misleading save control; deployment config changes weights. |
| Operational monitoring | Implemented and verified locally | Protected operations API, worker/queue health and fixed metrics/log fields. External collector/alerting blocked on operator setup. |
| Inactive-user campaigns | Incomplete, explicitly unsupported | Endpoint returns 501; no fabricated send success. Requires separate consent/product scope. |
| Analytics/event/replay | Implemented and verified | Scoped source totals, unit separation, safe exports, deterministic facts, rollback/replay and data-quality inspection. |
| Baseline forecasts | Implemented and verified (logic/fixtures) | Chronological splits, gates/reproducibility/metrics and production insufficient-data fallback. Real forecast suitability not established. |
| Advanced trained ML/artifacts | Deferred / artifact checks not applicable | No rich model service or executable downloaded artifact exists. |
| Responsive/accessibility | Implemented but partially verified | 72 Chrome/axe combinations and keyboard/control bounds pass. Human screen-reader/physical device and complete WCAG conformance unverified. |
| Density preference | Implemented and verified locally | Table density stored as a nonsensitive preference. Dark mode and push remain deferred. |
| Production containers/HTTPS/persistence | Implemented and verified locally | Caddy redirect/compression/socket/cookies, image restart persistence, readiness outage/reconnect and shutdown. Public deployment not performed. |
| Encrypted backup/restore | Implemented and verified on disposable data | GCM integrity, traversal/link/output guards; actual record counts and image bytes recovered to a new target. Offsite schedule/key recovery external. |
| Horizontal deployment / Redis | Deferred / not applicable to current runtime | Shared socket/limit/storage controls absent; Mongo queue requires no Redis. |
| Hosted CI / release | Blocked pending external execution/review | Local equivalent gates exercised; CodeQL/GitHub-hosted results require a push, and strict container gate is currently red. |

No feature is marked “broken” solely because live credentials or hardware are unavailable. Conversely, code/configuration alone is not marked fully verified for a live provider. [Final tests](14_FINAL_TEST_REPORT.md), [risks](14_FINAL_SECURITY_REPORT.md) and [release checklist](14_RELEASE_CHECKLIST.md) define the practical limits.
