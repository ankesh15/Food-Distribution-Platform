# Phase 1 implementation backlog

This is the execution order established in Phase 1. Severity and verification are recorded per issue in the [technical audit](01_PROJECT_AUDIT.md) and [security findings](01_SECURITY_FINDINGS.md). Priority accounts for launch risk, dependency order and the cost of changing contracts.

## Phase 2 status

| Status | Issue IDs | Outcome |
| --- | --- | --- |
| Resolved in this phase | SEC-01, AUD-01, AUD-02, AUD-03, AUD-06, AUD-07, AUD-09, AUD-10, AUD-15, AUD-19, AUD-20, AUD-21 | Patched deployed dependencies, unified expiry and validation, restored edit-time geocoding, separated account actions, added reopening and inbox pages, guarded overlapping reads, fixed navigation and updated current documentation. |
| Runtime portion resolved | SEC-02 | Both runtime audits report zero. CRA and Jest development tree findings remain tracked. |
| Functional portion resolved | AUD-04, AUD-05 | Radius discovery works and map failures have a feed fallback. Listing email honors distance when both points exist and streams opted-in recipients. Map provenance, broader map pagination and recipient-room alert preferences remain open. |
| Partial | AUD-08, AUD-13, AUD-14, AUD-17 | Atomic moderation and accurate per-channel reminder results are in place. The session restore, logout, retry and same-origin tab flows were fixed. Audit history, durable reminder deduplication, credential/device architecture and larger codebase cleanup remain open. |
| Open | SEC-03, SEC-04, SEC-05, SEC-06, SEC-07, SEC-08, SEC-09, SEC-10, AUD-11, AUD-12, AUD-16, AUD-18 | Location visibility, the dedicated security design and deployment, delivery durability and scaling work need separate decisions or a later phase. |

See [Phase 2 functional fixes](02_FUNCTIONAL_FIXES.md) for reproduction, verification and remaining work.

## Phase 4 status

| Status | Issue IDs | Outcome |
| --- | --- | --- |
| Modernization and local verification complete | AUD-18 | Vite and Vitest replaced CRA. CI includes both test suites and the Docker build, and its action references are pinned. A hosted workflow run remains a rollout check. |
| Frontend and runtime scopes clear | SEC-02 | Both runtime audits and the full frontend audit report zero. The backend Jest development tree retains 18 moderate advisory entries. |

See the [Phase 4 modernization report](04_TECHNOLOGY_MODERNIZATION.md) for tooling decisions, verification and remaining deployment work.

## Phase 5 status

| Status | Issue IDs | Outcome |
| --- | --- | --- |
| Domain and lifecycle refactor verified | AUD-01, AUD-17 | Donation transition predicates, business services and API routing are separated. Legacy expired claims keep their claimant history until owner cancellation. |
| Transactional inbox delivery on a replica set | AUD-08, AUD-12 | Donation, request and moderation changes commit with inbox records on transaction-capable MongoDB. Provider retries, moderation history retention and cross-process reliability remain open. |
| Index and query changes measured locally | AUD-04, AUD-16 | The inbox and request page indexes improved execution statistics on fixtures. Verify staging plans and privacy-preserving coarse discovery at scale. |

See the [Phase 5 architecture report](05_ARCHITECTURE.md) and [database design](05_DATABASE_DESIGN.md).

## Phase 6 status

| Status | Issue IDs | Outcome |
| --- | --- | --- |
| Durable provider and inbox processing verified locally | AUD-05, AUD-12, AUD-13 | MongoDB jobs cover nearby alerts, account email, pickup reminders, lifecycle maintenance and retries. Separate channel delivery rechecks consent and shares idempotency keys across manual and scheduled pickup reminders. |
| Managed image retention verified locally | SEC-09 | Old, unreferenced generated files are reclaimed with attach-time exclusion. Legacy assets still need operator review. |
| Staging and cross-process verification open | AUD-11, AUD-16, AUD-18 | Verify real provider behavior, backlog alerts, workload capacity and shared application infrastructure before broad rollout. |

See the [background jobs report](06_BACKGROUND_JOBS.md).

## P0 · Before public launch

| Order | Work | Issue IDs | Exit criteria and dependencies |
| --- | --- | --- | --- |
| 1 | Patch affected deployed dependencies, starting with the Express parser. Patch compatible transitive redirects and remaining runtime packages. | SEC-01, SEC-02 | Runtime advisories cleared or individually reviewed and time-bounded. Backend regression, mocked providers, uploads and image build pass. Record package changes and the reason for each exception. |
| 2 | Reject contradictory allergen declarations and handle invalid optional collections. | AUD-02, AUD-10 | Create and edit reject conflicts and malformed input clearly, accept valid existing data, and distinguish unknown from explicitly declared none. Inspect legacy data read-only before deciding on correction. |
| 3 | Set the visibility policy for precise pickup and recipient locations and enforce it across read surfaces. | SEC-03, SEC-04 | Product decision on public commercial locations and recipient consent. Public, participant, admin, email and map responses follow the policy, verified with synthetic role fixtures. |
| 4 | Resolve elapsed claims without allowing late pickups. | AUD-01 | Define the authoritative status and transition. Board, details, summaries and notifications agree at time boundaries. Any historical transition requires operator approval and a validated migration. |

## P1 · Reliability and operational controls

| Order | Work | Issue IDs | Exit criteria and dependencies |
| --- | --- | --- | --- |
| 5 | Make both package trees and the delivery image part of CI. Track the separate CRA/Jest migration and advisories policy. | AUD-18, SEC-02 | CI runs approved package audit scopes, tests both apps and builds a version-controlled image. Pin supply-chain inputs and establish how updates are reviewed. Coordinate with P0 dependency patches. |
| 6 | Add durable, idempotent workflow and provider delivery. Include accurate reminder reporting, alert eligibility and bounded batches. | AUD-12, AUD-13, AUD-05 | Agree on MongoDB topology and worker ownership. Outbox/worker handles failure and restarts. Provider mocks verify eligibility, deduplication, recovery and channel outcomes. Resolve location policy first. |
| 7 | Preserve moderation evidence and fix mutation races. | AUD-08 | Approval of moderation retention and soft-removal rules. Record actor, reason and state, preserve completed history as agreed, and test concurrent actions and delivery. Use the delivery design from order 6. |
| 8 | Harden session UX and identity lifecycle. Establish transport and log policies. | SEC-05, SEC-06, SEC-07, SEC-08, SEC-10, AUD-14 | Design refresh, tabs/devices, recovery and MFA together. Test logout/revocation, recoverable failures, both socket transports and synthetic sensitive values in logs. Confirm secrets and ingress policy in staging. |
| 9 | Introduce owned image assets and controlled lifecycle. | SEC-09 | Approve third-party image policy and storage target. Test image safety, quotas, ownership and cleanup using fixtures, then review legacy paths before any migration. |
| 10 | Complete staging operations and multi-instance prerequisites. | AUD-11, AUD-16 | Verify production-like ingress, readiness, upload persistence, backup/restore and observability in a separately authorized staging environment. Characterize datastore plans and load. Enable replicas after shared-state tests. |

## P2 · Workflow completeness and maintainability

| Order | Work | Issue IDs | Exit criteria and dependencies |
| --- | --- | --- | --- |
| 11 | Finish geocoding edits, local discovery, fallback and provenance. | AUD-03, AUD-04 | Use the approved location projection and define a source of truth for coordinates. Confirm mock geocoding, radius queries, no-location behavior, map failures and address fallback. |
| 12 | Add request release and reopen, and paginate the inbox. | AUD-07, AUD-09 | Agree on ownership and request history. Test transition contention, unread pages and state under overlapping fetches. Reuse the durable notification work. |
| 13 | Separate profile and password feedback and fix read races. | AUD-06, AUD-15 | Independent actions have truthful outcomes. Deferred test responses prove latest filter, tab and page win. |
| 14 | Fix navigation and headings and align docs and shared code with the resulting product. | AUD-17, AUD-19, AUD-20, AUD-21 | Remove confirmed unused dependencies alongside verified code changes. Preserve interfaces, fix heading hierarchy and hash navigation, and update current docs while retaining historical reports. |

## Decisions that affect later changes

- Data migrations could be needed for stale claims, contradictory allergens, public location fields, image assets, moderation history, session/device design and new durable delivery records. Phase 1 only identified these candidates. Each migration needs a dry run, rollback plan and approval before affecting existing data.
- Pick public and participant location policies before changing map results, email data or the donor-only nearby recipient API. Agree on the privacy contract for existing clients.
- Select the supported production topology before promising horizontal scale or transaction-backed delivery. A single-instance launch needs a supported backup and restore process for MongoDB and uploads.
- Treat independent courier logistics, live GPS and inactive-user campaigns as separate product work. Their absence does not require reintroducing simulations or placeholder success responses.

## Phase 3 status

| Issue IDs | Outcome |
| --- | --- |
| SEC-03, SEC-04 | Public and participant donation views enforce separate location visibility. Nearby donor lookup requires opt-in and omits exact recipient locations and contact data. |
| SEC-05, SEC-06, SEC-07 | Browser cookie and access-memory migration, refresh replay defense, per-device revocation, generic account responses, mail verification/recovery and operator-managed admin MFA are implemented. Staging SMTP and administrator enrollment remain release gates. |
| SEC-08 | Exact WebSocket origins, authenticated rooms, connection limits, server-only application events and session revalidation are enforced. Shared multi-instance enforcement remains open. |
| SEC-09 | New files are decoded, re-encoded and bound to an uploader. Unpublished files are private and external image links are suppressed. Legacy image review and orphan cleanup remain open. |
| SEC-10, AUD-08 | Security events and sanitized error output are implemented. Durable moderation history and audit storage/retention remain operational follow-up. |
| SEC-01, SEC-02, AUD-18 | Runtime scopes remain clear and CI now checks both. Development advisories, release provenance and container checks in hosted CI remain open. |
| AUD-11, AUD-12, AUD-13, AUD-16 | Shared operational state, durable notification delivery, reminder deduplication and representative load verification remain open. |

See the [security hardening report](03_SECURITY_HARDENING.md) and [threat model](03_THREAT_MODEL.md). Recommended next phase is deployment readiness and operational reliability after authorization.

## Phases 12–14 final reconciliation · 29 November 2026

Historical rows above are preserved. Current verified functionality, retired CRA paths and later security/logistics work are reconciled in 14_FEATURE_VERIFICATION.md. Six input/safety/performance/resilience findings were fixed in Phase 12; production/recovery and verification-tool defects were fixed and tested during Phases 13–14. Current evidence: 184 backend, 52 frontend and 72 browser checks plus production/development/recovery smoke. Runtime/frontend npm audits are clear; root dev18 moderate and vendor-qualified container findings remain. Prioritize R14-001 image triage and the live operational gates, then supported compatibility updates/representative performance/accessibility checks. Richer ML, batching, partial quantities, push, dark mode and inactive campaigns remain explicit separate decisions. Do not treat old open/resolved rows as the final release verdict; see 14_RELEASE_CHECKLIST.md.
