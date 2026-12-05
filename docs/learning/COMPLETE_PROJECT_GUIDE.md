# Complete FoodShare project guide

Source-based learning guide, 29 November 2026. Historical phase guides remain useful; current behavior and release gates are described here and in docs/v2/14_FINAL_AUDIT.md.

## 1. Project overview

FoodShare connects donors, recipients, organizations and approved volunteers. A donor publishes a time-sensitive food listing; a recipient reserves it and either collects directly or requests a volunteer. Administrators review organizations, volunteers and incidents. The system tracks records and declared safety constraints; it does not guarantee that food is safe to eat. Start with `client/src/App.jsx`, `server/index.js` and `shared/donation-actions.json`.

## 2. Why it was built

Redistribution needs coordination, not simply a map of markers. Food has deadlines, storage requirements, uncertain quantities and access-sensitive contact details. The project brings discovery, reservation, handover and accountable moderation into one workflow. Actual users served or production impact have not been established; do not describe local fixtures as a deployed social-impact result.

## 3. Problems solved

Atomic reservations prevent two recipients taking the same listing. Explicit lifecycle rules reject stale actions. Scoped delivery/chat/tracking restrict who sees private coordination. Durable jobs keep notification failures recoverable. Real record-based analytics preserve original measurement units. These are verified engineering behaviors; routing deliverability, physical handover and local legal compliance still need operational validation.

## 4. Frontend architecture

React Router renders lazy pages inside MUI theme, providers and a protected dashboard layout. `client/src/App.jsx` preserves redirects and a missing-route experience; `AppErrorBoundary.jsx` catches render failures without exposing exception details. Auth, notifications and tracking have separate contexts. `useLatestRequest.js` cancels or ignores stale responses. Local component state owns forms; shared contexts own session/socket state. Component tests use Vitest and React Testing Library.

## 5. Backend architecture

Express routes live in domain directories: auth, users, donations, requests, notifications, organizations, incidents, logistics, matching, analytics and admin. A route validates and authorizes; a service applies business rules; repositories/models perform database work. Small domains sometimes keep a handler in the router rather than adding empty layers. This is a modular monolith, not microservices. Inspect `server/domains/donations/{routes,controller,service,repository,lifecycle}.js` for a complete example.

## 6. Database design

Mongoose models reference User from Donation, Session, Organization and VolunteerProfile. Delivery connects a donation, donor, recipient and assigned volunteer. DeliveryEvent records authorized lifecycle facts; DeliveryMessage belongs to a delivery/thread. BackgroundJob and Notification separate durable work from a user inbox. DomainEvent/AnalyticsCursor support deterministic replay. UploadAsset tracks image ownership; VerificationDocument stores encrypted evidence and retention. References are not SQL foreign keys: services must check related state.

## 7. API request-response flow

For a claim, the page calls the authenticated Axios client, Express verifies the session and role, input validation rejects malformed values, the donation service checks ownership/safety/time and a conditional database update reserves it. On a replica set, inbox/outbox/event changes commit with the reservation. The response updates the client; sockets can invalidate related views. A 409 means the user must reload current state, not retry the same action indefinitely. OpenAPI is in `docs/api/openapi.yaml`.

## 8. Authentication and security

Registration permits donor, recipient or volunteer, never admin. Email verification and password reset use hashed, time-limited single-use tokens. Passwords use bcrypt with UTF-8 length limits. Administrators require configured TOTP. HTTPS refresh cookies are HttpOnly, Secure and host-only. Cookie-authenticated mutations validate exact Origin and X-FoodShare-CSRF. Bearer APIs still require roles and resource ownership. CSP, request limits, signature-based image processing and sanitized errors add independent controls.

## 9. JWT and sessions

`server/services/sessions.js` signs HS256 access tokens for at most ten minutes with issuer, audience, subject and session ID. Every protected request also checks the stored session and active verified account. Refresh tokens have a seven-day absolute session lifetime, hashed storage, rotation and retired-token replay checks. A ten-second duplicate window returns conflict without issuing a second credential. `client/src/context/sessionClient.ts` holds access credentials in memory; local storage holds a session marker, not tokens. Cross-tab restoration/logout is tested.

## 10. Roles and resource ownership

RBAC answers whether a role may perform an operation. Ownership/membership answers whether that role may act on this specific record. An approved volunteer cannot read every delivery. A recipient cannot change another recipient’s reservation. An organization cannot review itself. The admin router applies requireAdmin before handlers; logistics access helpers scope task/chat/tracking membership. Hiding a button is useful presentation but cannot substitute for these server checks.

## 11. MongoDB atomic operations

`lifecycle.condition` includes current status, version, actor and time predicates; `repository.modify` calls findOneAndUpdate with that predicate. Only one request matches the available unclaimed document. `requireChange` turns a missing match into 409. A single-document conditional update is atomic; an earlier read followed by an unconditional save is not an equivalent reservation. Delivery active-assignment indexes provide additional cross-record constraints.

## 12. Race condition prevention

Concurrent recipients compete on the same atomic condition. Volunteers compete on assignment state and a partial unique activeFor index. Replica transactions keep domain changes, inbox and outbox consistent. P12 adds a donor account revision guard so administrative disablement conflicts with handover checks. Standalone MongoDB has weaker cross-document guarantees; volunteer workflows require transaction support. The tests use Promise.all for real contention, not sequential assertions disguised as concurrency.

## 13. Indexes and query plans

An index costs storage and write work, so justify it with real query shapes and executionStats. Existing 2dsphere indexes support nearby filtering; matching tests report one returned document, one examined document and two examined keys on a controlled fixture. Analytics tests compare an indexed cohort with a natural scan over 2,000 fixture rows. That does not guarantee the same plan under production density. Deterministic secondary sorting helps pagination; offset pagination still costs more at deep pages.

## 14. Background jobs

The embedded worker polls MongoDB and claims jobs using an expiring ownership lease. Processing renews a 90-second lease every 30 seconds. A bounded retry sequence uses 30/60/120/240-second delays up to five attempts. Deterministic job keys, conditional completion and persisted receipts reduce duplicates. Failed jobs remain observable for 30 days. Expiry, reminders, cleanup, account email and analytics maintenance run independently of HTTP requests. Safety eligibility is also checked synchronously.

## 15. Redis and queue choice

Redis and BullMQ were evaluated but are not installed. The current queue reuses MongoDB for atomic outbox/lease operations and keeps operations smaller. There is no Redis connection failure to simulate in this implementation. A future move would need queue migration, shared rate limits, Socket.IO adapter behavior and additional backup/alert ownership. Do not tell an interviewer that FoodShare already runs Redis just because it appears in a proposed roadmap.

## 16. WebSockets

Socket.IO connections authenticate a real access token and stored session. Server-created rooms and sensitive events enforce membership; client-supplied user IDs/roles are not authority. Payload size/frequency and token expiration/revocation are handled. Notifications persist before a socket push, so reconnect can reload missed history. A socket push is an optimization, not the durable source. Multiple API instances would require an adapter and cross-process revocation fanout before deployment.

## 17. Food matching

`matching/service.js` selects a bounded shortlist, checks active donor, declaration compatibility, storage/allergens/capacity/category and pickup deadlines, then asks an approved provider for directed road durations. `scoring.js` normalizes distance, travel, urgency, demand and recent-allocation fairness. Sort by score, expiry and ID for deterministic ties. A maximum of 20 evaluated candidates limits provider work. This is explainable constrained ranking, not a learned allocation model or global optimum.

## 18. Volunteer recommendations

Approved volunteers supply availability, origin/service radius, transport, storage capability and carrying capacity. Recommendations only consider compatible available tasks; acceptance revalidates current state. One active assignment per volunteer is enforced in MongoDB. Declining a task is separate from cancelling an assignment. A collected failed delivery remains restricted until an authorized safe disposition. Read `server/domains/logistics/volunteers.js`, `workflow.js` and matching volunteer helpers.

## 19. Geospatial queries

GeoJSON coordinates are [longitude, latitude]; Leaflet displays [latitude, longitude]. Conversion must be explicit. Radius queries use a 2dsphere prefilter and privacy-aware coarse location math. Public discovery intentionally rounds points rather than publishing exact addresses. Haversine distance gives great-circle proximity, not road travel time. Invalid coordinates are rejected; missing coordinates remain unknown rather than receiving fabricated pins.

## 20. Route optimization

`server/domains/matching/plan.js` supports the legal order of one active task: pickup before drop-off, or only drop-off after pickup. It uses configured road geometry/duration and checks the remaining deadline. The stated assumption begins at the pickup location with fixed handling time; it is not a live volunteer-to-pickup ETA. Multi-donation TSP/vehicle routing is deferred. No traffic model, moving simulated coordinate or invented route fallback exists.

## 21. Data engineering

`analytics/events.js` upserts deterministic source keys; reprocessing does not create duplicate facts. Replay scans 500 source records per stream and advances its cursor only after success. Events retain only approved category/unit/amount metadata and expire after 400 days. Source records remain authoritative for reports; event delivery failure cannot silently redefine totals. Read-only quality inspection reports missing legacy fields and orphans without inventing their values.

## 22. Analytics

Server scopes reports by authenticated role/organization. Counts and quantities come from stored donations, requests and deliveries; quantities stay separated by unit. Creation-cohort status totals answer a particular question, not necessarily throughput at the completion timestamp. Empty/unavailable values are explicit. CSV cells are protected from formula execution. No guessed people fed, environmental savings or synthetic operational success rates are shown.

## 23. Machine learning and forecasts

Implemented methods are historical average, moving-average-7 and seasonal-naive-7. A chronological 70/15/15 split chooses on validation MAE, evaluates on held-out test and labels uncertainty honestly. Operational gates require 84 complete UTC days, 50 nonzero days and 200 source records. Synthetic experiments are labeled and never qualify real accounts. There is no rich trained artifact or inference service; insufficient data produces a safe unavailable response. Forecasts never override food eligibility.

## 24. Testing

Jest/Supertest exercise backend, standalone and replica MongoDB, security, concurrency, provider failures, jobs, sockets, matching and analytics. Vitest/Testing Library cover components/forms/session synchronization. Chrome DevTools and axe exercise real HTTPS sessions, role pages, viewports and offline behavior. A custom local harness measures 10/50/100 clients with mock routing and real atomic claims. Test fixtures cannot target a production URI. Coverage numbers and skipped/external checks are in final reports.

## 25. Docker

A multi-stage build separates Vite build, production runtime, optional development and operator backup tooling. The API runs as UID 1000 with a read-only root filesystem and persistent images. Development Compose includes a private local replica and captured SMTP; production Compose expects independently secured MongoDB and real SMTP configuration. Neither publishes a database port. Images and workflow tools are pinned; release artifacts must be scanned and retained by digest.

## 26. Continuous integration

GitHub Actions installs lockfiles, lints frontend/backend, checks types/format/syntax, runs unit/integration/browser/forecast checks, audits dependencies, scans redacted history, builds containers, runs production/recovery smoke and applies a strict container gate. CodeQL is a separate security-analysis job. Production secrets and automatic deployment are absent. Hosted CI/CodeQL results must be checked after pushing; local equivalents do not prove a GitHub run passed.

## 27. Production architecture

Caddy supplies same-origin HTTPS, redirects, compression and WebSocket forwarding to one application process. A MongoDB replica supplies transactional domain/outbox changes; a named volume supplies image persistence. Private evidence is encrypted in the database. SMTP and optional routing/SMS remain external contracts. Mounted secret files prevent values appearing in Compose environment listings, but host administrators still control those files. Readiness, admin monitoring, rotated logs and encrypted backups support operations.

## 28. Scalability

The measured bursts do not establish a production user count. First inspect latency, CPU, memory, connection pool, queue age and query plans. Before multiple app instances, introduce shared limits, socket/revocation fanout, distributed storage and aggregate monitoring. Keep allocation decisions uncached. Do not introduce Kubernetes or sharding to solve an unmeasured problem. The four-slot bcrypt work bound protects the event loop by rejecting excess work rather than weakening password hashing.

## 29. Architectural trade-offs

Modular monolith reduces deployment complexity but shares CPU/process limits. Mongo-backed jobs simplify transactional outbox but still need operational ownership. Per-request session validation permits quick revocation at the cost of database reads. Coarse public coordinates protect privacy but reduce discovery precision. A local persistent volume is practical for one instance but blocks easy horizontal scaling. Baseline forecasts are transparent but data-limited. Explicit compromises are more credible than claims of universal scalability.

## 30. Remaining limitations

The final release checklist retains image scanner/vendor review, real domain/provider/MFA enrollment, hosted CI results, off-host backup/key recovery, alerting, physical GPS and assistive-device review. Richer ML, multi-donation batching, partial quantities, push and dark mode remain deferred. Inactive-user campaigns explicitly return unsupported. Local declarations and checks do not replace professional food handling/compliance. Present the project as locally verified engineering work awaiting its external launch gates.

## System and data relationships

```mermaid
flowchart LR
  React -->|Axios / in-memory access token| API[Express domains]
  React <-->|authenticated Socket.IO| API
  API --> Mongo[(MongoDB replica)]
  API --> Jobs[Mongo durable worker]
  Jobs --> Inbox[Persistent notifications]
  Jobs --> Providers[Mocked in tests / configured in production]
  API --> Images[Persistent image volume]
```

```mermaid
erDiagram
  USER ||--o{ DONATION : donates
  USER ||--o{ SESSION : owns
  USER ||--o| ORGANIZATION : represents
  USER ||--o| VOLUNTEER_PROFILE : volunteers
  DONATION ||--o| DELIVERY : coordinates
  DELIVERY ||--o{ DELIVERY_EVENT : records
  DELIVERY ||--o{ DELIVERY_MESSAGE : scopes
  USER ||--o{ NOTIFICATION : receives
```

## Actual code examples

The reservation condition in `server/domains/donations/lifecycle.js` includes the current revision and unclaimed state:

```js
case 'claim':
  return { ...scope, ...version, donor: { $ne: actor._id },
    'claimedBy.recipient': null, ...handoverWindow };
```

The repository applies that predicate atomically rather than relying on a browser check:

```js
return Donation.findOneAndUpdate(filter,
  { $set: values, $inc: { __v: 1 } },
  { new: true, session, runValidators: true });
```

The queue's retry delay is a bounded-attempt exponential schedule:

```js
const retryDelay = attempt => 30_000 * 2 ** (attempt - 1);
```

A real response contract is shared gradually through TypeScript:

```ts
export type DonationStatus = keyof typeof statuses;
export type AccountRole = "donor" | "recipient" | "volunteer" | "admin";
```

## Request examples

Use the normal client to obtain a verified session; never paste real credentials or bearer tokens into a public command transcript. Authenticated discovery is `GET /api/donations?status=available&limit=10`; matching preferences are `PUT /api/matching/preferences`; a direct claim is `POST /api/donations/{id}/claim`; administrator aggregate monitoring is `GET /api/admin/operations`. Consult OpenAPI for bodies, roles and error cases. Cookie mutations require exact Origin and `X-FoodShare-CSRF: 1`.

A conceptual stored quantity is `{amount:4, unit:"kilograms"}`. Never sum that value with `4 items` as though they were the same measurement. A GeoJSON point such as `[73.85,18.52]` means longitude then latitude and is only a synthetic example here.

## Complexity and evidence

| Operation | Time / space and practical bound |
|---|---|
| One conditional reservation | Indexed lookup/update; database contention and transaction cost dominate. Application predicate construction uses constant space. No universal O(1) database guarantee. |
| Ranking k eligible candidates | O(k) scoring, O(k log k) sort, O(k) output; k≤20 for road-evaluated shortlist, provider/network work separately bounded. |
| Haversine distance | O(1) arithmetic and space per pair; does not model roads. |
| One-task route plan | Constant number of stops/legs, O(g) returned geometry points; not an exponential TSP solver. |
| Delivery unread counts | One scoped aggregation over matching unread messages, O(m) grouping work/O(d) groups for d paginated deliveries; replaced d separate queries. |
| Baseline forecast | O(n) bounded-history evaluation and O(n) history/errors, n≤366; the fixed training mean is hoisted outside holdout loops. |
| Replay | Bounded batch of 500 source records per stream; retained storage grows with recorded activity and TTL policy, not an unbounded in-memory log. |

Measured examples are in docs/verification: 30→1 unread queries; 1,000 synthetic forecast fits 548.74→66.99 ms in one controlled experiment; separate 10/50/100-client bursts and exactly one successful claim per race. These are fixture results, not production traffic or operational prediction accuracy. The release verdict remains configuration/external-verification dependent.
