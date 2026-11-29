# FoodShare Phase 5 backend architecture

28 November 2026. FoodShare remains a MERN modular monolith. Express mounts six domain routers, and one process owns the HTTP server, Socket.IO connections and background provider jobs. MongoDB remains the system of record.

## Domain boundaries

| Domain | Responsibility and implementation |
| --- | --- |
| Authentication | `server/domains/auth/routes.js` owns validation, rate limits, and the exact-origin and CSRF checks. Its controller coordinates the existing session, recovery and MFA services. |
| Users | Profile and password operations remain in the user controller with their existing allowlists and session revocation. `history.js` handles role-scoped donation history, active pickups and the user summary. |
| Donations | Routes own role checks and upload middleware. The controller preserves the HTTP contract. Input validation, lifecycle rules, MongoDB queries and workflow orchestration have separate modules. The repository uses explicit public listing fields and the service applies coarse location and image policies. |
| Food requests | Route validation governs input and allowed actions. The service enforces owner and participant predicates for commit, reopen, fill and cancellation. Only participant and administrator rows populate contact phone numbers. |
| Notifications | The repository owns inbox queries and user-scoped mutations. The delivery module handles persistence, transaction boundaries and Socket.IO publication for donation and food-request changes and administrative removals. |
| Administration | Administrator-only routes call controllers for account operations and moderation. The stats service groups counts over stored records. |
| Organizations, logistics and matching | Organizations are profile fields today. Direct recipient pickup remains the fulfillment workflow. Future organization verification, delivery coordination and matching can use their own domain boundaries when their rules and data are defined. |

HTTP routing, validation and response presentation are separate from donation and food-request business operations. Auth and administration still use several small controller-level model calls where a separate abstraction would simply forward arguments. Shared helpers cover query parsing, data bounds, safe errors and operational logging. Phase 5 adds no package dependencies.

## Donation lifecycle

The [shared action rules](../../shared/donation-actions.json) supply the stored-state map for the server and the React action display. The [server lifecycle module](../../server/domains/donations/lifecycle.js) applies the authoritative ownership, revision and pickup-window checks. Roles listed here include administrators where the corresponding HTTP role guard permits them. Ownership and claimant conditions still apply to the ordinary endpoints.

| Operation | Eligible stored state | Actor and condition | Outcome |
| --- | --- | --- | --- |
| Edit | Available | Donor owner. Both deadlines remain open and the database revision must match. | Listing edited |
| Claim | Available | Recipient or administrator other than the donor. No claimant is present and both deadlines remain open. | Claimed |
| Pickup | Claimed | Current claimant. Collection has started and both deadlines remain open. | Picked up |
| Complete | Picked up | Current claimant. Completion remains available after the deadline once the food has been collected. | Completed |
| Cancel | Available or claimed, or legacy stored expired with a claimant | Donor owner. A missed pickup can be cancelled. | Cancelled |
| Delete | Available or expired without a claimant, or cancelled | Donor owner. An expired claim must first be resolved by cancellation. | Deleted |

Expiry is derived for available and claimed listings at the expiry timestamp or the pickup window end, whichever comes first. The API continues to read historical stored `expired` rows. Server mutations use conditional single-document writes and increment the revision where applicable. A competing claim, pickup, moderation action or edit can cause a 409 or a scoped 404. Route middleware enforces roles before resolving or modifying the document. Public discovery, participant details and moderation retain their distinct projections.

## Consistency and delivery

On a replica set or sharded deployment, a donation claim, pickup, completion, cancellation, food-request transition or administrative donation removal commits with its inbox records. The MongoDB session covers the conditional domain mutation and the inbox insert. MongoDB can rerun the transaction callback, so websocket pushes and optional provider work begin after the database commit. The inbox is the durable source for notifications. On standalone MongoDB, domain writes remain atomic and inbox writes retain their previous best-effort behavior. Topology is detected per database connection on first use. Restart services after changing deployment topology and rehearse that change in staging. [Mongoose 7 transactions](https://mongoosejs.com/docs/7.x/docs/transactions.html) · [MongoDB production transaction considerations](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

Provider mail and SMS, live role broadcasts, and background work remain best effort. A process exit after commit can interrupt a websocket push or provider action. Clients can reload the stored inbox on reconnect. A durable provider outbox with idempotency and retry remains future work. Existing single-process rate limits, socket rooms and upload storage still govern multi-instance rollout.

## API compatibility and reliability

The [OpenAPI 3.1 document](../api/openapi.yaml) covers 54 mounted operations with role requirements, cookie and bearer authentication, request schemas, responses, and examples. Success envelopes remain resource-specific. Expected errors retain a JSON `message` and validation details where applicable. The centralized mapper sanitizes unexpected errors and keeps contextual messages used by existing clients. The refresh rate limiter now returns the same JSON message shape as the other rate limiters.

API responses carry a server-generated `X-Request-Id`. Request-completion events carry method, status, duration and that identifier. Operational errors record fixed events and allowlisted error classes. Logs omit bodies, raw paths and query strings, headers, passwords, tokens and provider error text. Security audit events retain internal IDs and outcomes for operator correlation. Infrastructure log access and retention remain deployment responsibilities. [Express error handling](https://expressjs.com/en/guide/error-handling/)

Shutdown is idempotent. Readiness becomes unavailable as draining starts. The application closes socket connections and the listener, waits for outstanding HTTP work and scheduled provider jobs, and then disconnects MongoDB. The command-line entry point applies a ten-second shutdown deadline. Startup waits for MongoDB and declared indexes, and reports a listener error instead of leaving startup apparently successful.

## Change inventory

- Created `server/domains/{auth,users,donations,requests,notifications,admin}/` and retired their six monolithic files under `server/routes/`. Kept the separate published-image route.
- Replaced `server/services/notificationService.js` with domain delivery, and updated server startup, validation, upload middleware, provider services, logging, query helpers and models.
- Added the shared donation action rules and React helper. Updated the donation detail, discovery and dashboard action controls.
- Added replica-set, HTTP infrastructure and client action tests. Extended platform regressions and adapted the background-job log test to assert redaction and structured output.
- Added the index measurement and read-only legacy inventory tools, OpenAPI, this report and the [database design report](05_DATABASE_DESIGN.md). Updated the deployment guide, backlog and cumulative report.

## Verification and follow-up

| Command or check | Result |
| --- | --- |
| `env -i PATH="$PATH" CI=true npm run test:all` | **99 backend tests across eight suites and 32 frontend tests across six suites passed.** Tests include MongoDB replica-set rollback and contention, standalone fallback, legacy expired claims, protected transitions, request ID and log redaction, graceful shutdown, and shared action controls. |
| `npm run check:server`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `CI=true npm run build`, `git diff --check` | Passed. Vite retains the existing large-chunk warning. |
| `MONGOMS_DOWNLOAD_IGNORE_MISSING_HEADER=true node scripts/explain-indexes.js` | Passed using synthetic data and MongoDB 8.2.6. See the [execution statistics](05_DATABASE_DESIGN.md#measured-index-changes). |
| Python with PyYAML and JSON Schema | Validated the document against the official OpenAPI 3.1 schema, resolved its local references, and matched all 54 documented methods and paths to the mounted routes. |
| Legacy audit preflight and static checks | Dry-run mode refused to connect without explicit settings. Report links resolved, and the literal relative `require` graph had no cycles across 48 backend modules. |

The local verification used disposable databases and synthetic accounts. The Phase 5 release needs no new server environment setting and no required record migration. Hosted staging, real mail and SMS, production query plans, and sharded cluster behavior remain unverified.

For staging, repeat donor listing, recipient claim, pickup and completion, donor cancellation of an elapsed claim, and participant-only request details. Inspect the inbox after refresh and turn the process off cleanly with a pending fixture job. Verify the two index plans against sanitized staging data and review the legacy inventory before deployment. The next recommended phase is deployment readiness and durable provider delivery after authorization. [Deployment guide](../DEPLOYMENT.md) · [MongoDB rollout procedure](05_DATABASE_DESIGN.md#rollout-and-rollback)

## 2026-11-29 additive matching and analytics domains

Phases 9–11 add modular matching and analytics domains while retaining this monolith, server authorization, notification transaction boundary, direct pickup and single-active courier assignment. Matching reuses food safety and atomic reservations; analytics reuses authoritative source aggregates and durable worker leases. No microservices, queue infrastructure replacement or warehouse was added. See 09_MATCHING_ENGINE.md, 10_FRONTEND_ARCHITECTURE.md, 11_ANALYTICS_ARCHITECTURE.md and 11_DATA_ENGINEERING.md for current boundaries and retention. Historical phase verification above remains historical.

## 29 November 2026 operational follow-up

Phase 12 adds scoped batched unread counts, active donor handover guards and bounded expensive account work. Phase 13 adds mounted secret files, explicit connection/request/shutdown limits, route-template structured logs, fixed process metrics and admin-only operations monitoring. See [current infrastructure](13_INFRASTRUCTURE.md), [monitoring](13_MONITORING.md) and [API specification](../api/openapi.yaml). The domain modular-monolith structure and direct pickup remain unchanged. Historical verification counts above are superseded by the final reports.
