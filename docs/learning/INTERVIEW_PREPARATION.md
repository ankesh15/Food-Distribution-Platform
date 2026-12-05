# FoodShare interview preparation

Based on actual source and local verification, 29 November 2026. Read the final audit before quoting readiness or measurements. The 100 questions below include design decisions and follow-up scenarios; unimplemented capabilities are explicitly identified.

## 30-second introduction

FoodShare coordinates surplus-food donations between donors, recipients and approved volunteers. I worked on secure sessions, server-side ownership and atomic donation reservations, then connected direct pickup and verified volunteer delivery to durable notifications. Matching respects declared food requirements and real routing when configured. The project has local regression, browser and recovery evidence, while real-provider rollout and image-security review remain explicit launch gates.

## 1-minute introduction

FoodShare is a MERN modular monolith for time-sensitive food redistribution. Donors list food with pickup and handling constraints; recipients discover and reserve compatible listings, then collect directly or request an approved volunteer. Administrators review organizations, volunteers and safety incidents. The main engineering challenge is keeping those workflows consistent under concurrent requests and failures. Atomic MongoDB predicates prevent duplicate claims, transactions connect important state changes to notifications, and a durable worker retries failed delivery work. Authentication uses short-lived in-memory access credentials, HttpOnly rotating refresh cookies and stored session revocation. I also measured load, removed an unread-count N+1 pattern and tested encrypted backup recovery. I describe it as locally verified work with documented deployment limits, not as a platform with invented production users or guaranteed food safety.

## 2-minute explanation

The frontend uses React, Vite, React Router, MUI and gradual TypeScript contracts. Express domains separate validation, ownership, lifecycle rules and persistence. A food donation can move from available to claimed, picked-up and completed; cancellation, expiry and safety holds constrain those transitions. Direct pickup remains supported. A separate delivery state machine adds approved volunteers, scoped conversations, single-use handover codes and consent-based current location.

The most important correctness decision is to make the database enforce reservations. The update predicate includes current status, revision, recipient ownership and time checks. Losing concurrent requests receive a conflict rather than another success. Replica transactions commit domain changes with inbox/outbox records, while a leased Mongo queue provides bounded retries and cleanup. Socket.IO improves responsiveness, but persisted records remain authoritative.

Matching first applies eligibility constraints, then ranks a small shortlist using explainable factors and configured directed road estimates. Analytics keeps original units and source scopes. Forecasting is limited to transparent baselines and refuses insufficient real history. Testing combines backend/database/security races, component tests, real responsive browser checks, isolated load and production-container recovery. The final assessment keeps actual provider, device, operational and image-security gaps visible instead of claiming complete deployment readiness.

## 5-minute technical explanation

Begin with the problem: surplus food expires while donors and recipients struggle to coordinate reliable collection. A useful solution must represent deadlines and handling requirements, prevent double reservations and protect contact/location information. FoodShare supports individual recipients and organizations, plus independent volunteers and administrators; it does not require volunteers for every handover.

Explain the architecture next. React routes and contexts call an authenticated Axios client. Access credentials remain in memory; an HttpOnly refresh cookie restores a session. Express authenticates a stored session/account and applies role and object-level checks. Routes validate input, services enforce business rules, and Mongoose repositories perform bounded queries and atomic updates. Shared JSON/types keep lifecycle labels consistent without relying on the browser as the authority.

Use a competing claim as the main example. Both recipients may have loaded the same available listing. At mutation time the database predicate checks its status, revision, empty claimant and pickup/expiry conditions. Only one update can match. On a replica deployment, the service also commits related inbox/outbox/event work in a transaction. The synchronous condition still rejects expired food if the worker is unavailable. Later administrative disablement or safety holds are rechecked at handover.

Describe logistics separately. Volunteers need reviewed evidence, availability, radius, transport and capacity. Acceptance is atomic and the partial unique activeFor index prevents two active assignments. Codes are HMAC-scoped to task/thread/purpose, expire and limit attempts. Only current participants can access messages and tracking. The browser must consent to geolocation, stale fixes are labeled and sharing stops at completion or withdrawal. Routing comes from configured road data. With only one active task, pickup-before-drop-off is the fixed legal order; global vehicle batching is not implemented.

Then discuss reliability and measurement. Mongo-backed jobs use deterministic keys, leases/heartbeats, bounded backoff and retained failures. External provider acceptance still has crash ambiguity, so exactly-once email is not claimed. A measured unread-count N+1 pattern was replaced by one scoped aggregation. Load tests exposed bcrypt contention, leading to bounded admission rather than weaker hashing. Reports keep local throughput and latency separate from production capacity.

Finish with data, operations and honest limits. Analytics derives role-scoped source aggregates, preserves units and escapes CSV formulas. Forecasting uses chronological validation and simple baselines, with real-history thresholds and explicit insufficient-data behavior. Docker/Caddy, mounted secrets, bounded resources, protected monitoring and encrypted empty-target recovery prepare deployment. The recovery exercise caught and fixed a command that could succeed while restoring zero records. Local tests and smoke evidence pass, but strict image/vendor review, live providers, physical devices, hosted CI and offsite recovery remain launch decisions. That distinction is part of the engineering, not a failure to market the project.

## React and UI

### 1. How is the frontend organized?

React Router owns pages, MUI supplies shared styling, and separate auth, notification and tracking contexts coordinate shared state. Domain pages retain local form state. App.jsx lazy-loads authenticated pages.

### 2. Why use lazy routes?

They defer page code until it is needed. Suspense supplies loading feedback and the outer error boundary supplies recovery if rendering fails. The build still has a large shared chunk; code splitting is not proof of a small initial download.

### 3. How do you prevent stale search responses?

useLatestRequest.js cancels or disregards superseded requests so a slower earlier search cannot overwrite the latest filters. Follow-up: server authorization and pagination still apply even when the browser cancels a request.

### 4. What belongs in a React context?

Session identity, shared socket connectivity and tracking consent need cross-page coordination. A single input field normally stays local. Oversized contexts can cause unnecessary rerenders and tightly couple unrelated views.

### 5. How is accessibility tested?

Component semantics plus real Chrome/axe checks cover 72 page/viewport combinations and keyboard controls. Incomplete axe rules, screen readers, touch devices and representative human workflows still require review; no full WCAG certification is claimed.

## TypeScript and frontend state

### 6. Where is TypeScript used?

Shared contracts, configuration, the session client and device session UI adopt TypeScript gradually. Existing JavaScript remains supported. This improves important interfaces without an unnecessary repository-wide rewrite.

### 7. Does TypeScript validate an API request at runtime?

No. Its types disappear at runtime. Express validators and Mongoose validation still enforce external input. A typed SessionResponse helps client maintenance but cannot make an untrusted server response intrinsically safe.

### 8. Why keep access tokens in memory?

It reduces persistence of bearer credentials in browser storage. Reload restores through the HttpOnly refresh cookie. An XSS attacker could still act within the current page, so CSP and safe rendering remain necessary.

### 9. How do tabs synchronize sessions?

The client uses a session marker and refresh coordination, while the server handles duplicate rotations with a short conflict window. Tests cover restoration and logout across tabs. The marker is not a bearer token.

### 10. What is the difference between loading, empty and error states?

Loading means a request is pending, empty means a successful query found no records, and error means data could not be obtained. FoodShare should not turn an API failure into a success message or fabricated zero impact.

## Node and Express

### 11. Why retain a modular monolith?

It keeps deployment, transactions and ownership rules understandable for current scale. Domains are separated in code, while shared infrastructure stays in one process. Splitting services would add distributed failure modes without measured need.

### 12. How does Express process a request?

Security headers/origin/body limits and request IDs run first, then authentication, validation and domain handlers. Unknown API routes return JSON 404; production SPA navigation serves index.html. Central errors sanitize internal failures.

### 13. Why can bcrypt affect unrelated requests?

bcryptjs performs expensive CPU work in the process. Cooperative asynchronous steps still consume event-loop CPU. A measured burst led to a shared four-slot work budget and explicit 503 backoff; password strength was preserved.

### 14. What does HTTP requestTimeout protect?

It bounds receiving the request, not every downstream business operation. Database queries, provider calls and shutdown need independent deadlines. Treating a body timeout as universal cancellation would leave resource-exhaustion gaps.

### 15. How are internal exceptions handled?

Known domain errors return deliberate 4xx messages, malformed input is sanitized and unexpected failures return generic 500 messages with a request ID. Logs record an allowed error category instead of raw messages or bodies.

## MongoDB and DBMS

### 16. Why use Mongoose references?

They model relationships while preserving the existing MERN architecture. MongoDB does not automatically enforce foreign keys, so services check related accounts, assignments and safety state. Read-only legacy inspection helps identify orphaned records.

### 17. What is an atomic reservation?

A single findOneAndUpdate matches available status, revision, unclaimed state, actor and time predicates. Once one recipient changes that document, competing predicates no longer match. The losers receive 409.

### 18. When do you need a transaction?

When a domain change, inbox and outbox must commit together, or delivery operations update multiple dependent records. Transactions require a replica set/sharded deployment. Standalone fallback has explicitly weaker guarantees.

### 19. Why add a unique partial index on activeFor?

It prevents one volunteer holding multiple active assignments, even when concurrent requests race. The partial condition excludes nonactive records. The service must release this field only on valid terminal/reassignment paths.

### 20. How do you justify an index?

Match a real filter/sort shape and inspect executionStats on a representative fixture. Compare documents/keys examined and write/storage cost. A favorable tiny fixture plan still needs staging validation under realistic skew.

## REST APIs

### 21. Why is claiming a mutation rather than a GET?

It changes ownership/state and must be explicit, authenticated and auditable. A GET should not reserve food merely because a browser prefetches or follows a link. The documented action endpoint uses server lifecycle rules.

### 22. What do 401, 403 and 409 mean here?

401 means no valid session, 403 means a valid actor lacks permission, and 409 means current workflow state conflicts with the operation. A resource may deliberately return a scoped not-found response to avoid revealing its existence.

### 23. Why bound pagination?

Unlimited lists consume memory, database time and bandwidth. FoodShare validates pages/limits, projects allowed fields and uses deterministic sorting. Deep offset pages still have cost and may eventually warrant cursor pagination.

### 24. How do old clients remain compatible?

Existing resource envelopes and important routes are preserved while shared lifecycle/services improve internals. New monitoring endpoints are additive. Changes to unsupported states should be explicit errors, not silently repurposed fields.

### 25. Why maintain OpenAPI?

It gives roles, request shapes, responses and examples a reviewable contract. Documentation must match actual handlers; a valid YAML file alone does not prove every route behaves as described. Integration tests provide execution evidence.

## Authentication and account recovery

### 26. What is inside an access JWT?

Issuer/audience, user subject, session ID and expiration are signed with HS256. Roles and active state are checked from stored records, avoiding trust in stale or client-supplied role values.

### 27. Why validate a session if a JWT signature is valid?

A valid signature does not prove the session is still active, the password unchanged or the account enabled. Session/version checks permit prompt revocation and disabled-account enforcement.

### 28. How are refresh tokens stored?

The browser receives an HttpOnly cookie; the database stores hashes and rotation state. Raw refresh credentials are not persisted as ordinary user fields. Separate signing keys distinguish access and refresh purposes.

### 29. What prevents recovery token replay?

Verification and reset links use hashed, time-limited single-use tokens. Successful use consumes the stored challenge. Recovery responses are designed to avoid revealing whether a particular account exists.

### 30. How is administrator creation controlled?

Public registration never accepts admin. The operator bootstrap requires explicit database/MFA configuration, prompts for a hidden password and refuses overwriting an existing account. Its check-config mode reads configuration without connecting or writing.

## Authorization and privacy

### 31. What is BOLA or IDOR?

It is access to another person’s object by changing an identifier. A valid login is insufficient: FoodShare checks donor ownership, claimant identity and delivery/chat/tracking membership on the server.

### 32. Can a donor approve its own organization?

No. Review is administrator-controlled and self-verification is rejected. Evidence access is restricted independently of any public verification badge. The badge must not expose document bytes or reviewer details.

### 33. Why round public coordinates?

Exact homes or pickup addresses can be sensitive. Public discovery uses coarse points; authorized coordination can obtain necessary details. Privacy reduces precision, so nearby filters deliberately account for the coarse representation.

### 34. Who can see volunteer location?

Only authorized participants in an active assignment, under current volunteer consent and session rules. Latest fixes have freshness/retention checks. Sharing stops when consent is withdrawn or the delivery ends.

### 35. How are analytics scoped?

The server derives recipient, donor, volunteer or organization scope from authenticated records. The browser cannot request another user’s private report by supplying a user ID. Exports apply the same scope and safe CSV encoding.

## Application security

### 36. How is CSRF handled?

Cookie-authenticated operations require an exact allowed Origin and X-FoodShare-CSRF header; unapproved origins are rejected. SameSite cookies add protection. Bearer ownership checks still apply to protected APIs.

### 37. What was wrong with the input guard?

Its original regex did not actually reject dollar/dot/bracket keys. Controlled tests reproduced the gap; the corrected recursive guard rejects unsafe keys while allowing ordinary string values. Other allowlists mean this was not automatically proof of exploitable NoSQL injection.

### 38. How do you prevent mass assignment?

Validate input and construct allowed field objects instead of applying req.body directly to a model. Account role, verification status and resource ownership must not become writable merely because a JSON property is present.

### 39. What prevents unsafe image uploads?

Actual signatures, size/pixel/frame limits, generated names and reencoding restrict content. Owner-linked publication prevents attaching another user’s asset. Verification documents are private and encrypted rather than exposed through the public image route.

### 40. How is CSV formula injection addressed?

Untrusted cells that could start spreadsheet formulas are encoded safely before export. Quoting CSV syntax alone does not neutralize a formula. Report authorization and aggregate-only fields are separate privacy controls.

## Networking and browser security

### 41. Why deploy frontend and API on one origin?

It simplifies cookie scope, CSRF/origin reasoning and WebSocket routing. Cross-origin deployments are possible only with carefully matched origins/cookie policy; permissive CORS is not a troubleshooting shortcut.

### 42. What does HttpOnly protect?

It prevents JavaScript from reading the cookie value. It does not prevent the browser sending it or an XSS payload issuing authenticated actions. Secure transport, CSRF protections and safe rendering remain required.

### 43. What does Caddy contribute?

HTTPS/redirects, compression, request limits, proxy timeouts and WebSocket forwarding. Express continues authentication, authorization and application headers. Public DNS/certificate renewal still need real deployment verification.

### 44. Why is trust proxy security-sensitive?

It changes how Express interprets forwarded client information and therefore rate-limit identity/protocol. FoodShare expects one known proxy hop; adding a CDN or bypass path requires reviewing that assumption.

### 45. Why distinguish road distance from straight-line distance?

Roads may be one-way or disconnected, and round-trip legs can differ. Haversine proximity only filters candidates. FoodShare uses directed provider estimates and never invents travel times during provider failure.

## Operating-system concepts

### 46. What happens on SIGTERM?

The app marks itself stopping, closes listener/sockets, drains its worker and disconnects MongoDB with a hard deadline. Compose grants a longer stop grace period. Abrupt termination would increase in-flight work and send ambiguity.

### 47. Why run the API as a non-root user?

It limits the consequences of application compromise and reduces accidental filesystem changes. A read-only root, dropped capabilities, limited temporary storage and persistent writable uploads further narrow the process’s access.

### 48. How do CPU and I/O bottlenecks differ?

bcrypt consumes CPU; MongoDB/provider calls mostly wait for I/O. Increasing connection pools cannot solve saturated CPU. Measurements of event-loop delay, CPU time and query latency help choose the right fix.

### 49. What is a file descriptor limit relevant to?

HTTP sockets, WebSocket connections and file operations consume descriptors. Load, graceful shutdown and leak investigation must consider those resources, not just JavaScript heap. The local burst test is not a descriptor exhaustion certification.

### 50. Why separate persistent volumes from containers?

A container filesystem can disappear on replacement. Images and database state must survive independently. Persistence is not backup: accidental deletion or corrupted records can still affect the retained volume.

## Queues and Redis

### 51. Does FoodShare currently use Redis?

No. Durable jobs are stored in MongoDB. Redis failure tests are not applicable, and the documentation says so. Redis becomes relevant if measured needs justify shared limits, socket adapters or a different queue.

### 52. How does a worker claim ownership?

A conditional database update sets running state, an availability/lease deadline and a random lease token. Heartbeats renew only the same ownership predicate; completion cannot overwrite a newer worker’s lease.

### 53. Why use exponential backoff?

Repeated immediate retries can amplify a provider outage. The bounded five-attempt schedule spaces retries and retains terminal failures. Backoff alone does not guarantee provider recovery or delivery.

### 54. What does idempotency mean for notifications?

Repeated processing of the same event should not create extra inbox entries or work keys. External sends still have a crash window after provider acceptance; stable message IDs and receipts mitigate but do not prove exactly-once delivery.

### 55. What would a BullMQ migration require?

Durable event transfer, job-key compatibility, retries/deadlines, monitoring, Redis persistence/availability and staged rollback. It should not be described as a drop-in architectural upgrade without testing those behaviors.

## WebSockets and communication

### 56. How are sockets authenticated?

The handshake token resolves to a live account/session. Sensitive events and rooms then check current membership. A client-provided user ID is not accepted as proof of authority.

### 57. Why persist chat messages?

Sockets can disconnect and clients can miss events. MongoDB holds messages and unread state; scoped pagination restores history. A realtime toast alone would not provide reliable communication.

### 58. How does reassignment affect chat?

The delivery thread/membership changes so former volunteers cannot read a later assignment’s conversation. Unread counts must scope both delivery and current thread, not merely match a delivery ID.

### 59. What was the delivery-board N+1 issue?

The board counted unread messages once per row. A participant/thread-scoped aggregation now returns all counts with one query. Tests verify identical counts and outsiders receiving none.

### 60. What is needed for multiple socket servers?

A shared adapter, room/event propagation, revocation fanout, shared rate limiting and a tested ingress strategy. Running a second instance without these would create inconsistent notifications and session behavior.

## Food safety and lifecycle

### 61. Which donation statuses are supported?

available, claimed, picked-up, completed, expired and cancelled. Shared JSON supplies consistent definitions, while server predicates decide legal actions. A label in the frontend is not permission to change state.

### 62. Can expired food be claimed if the worker is stopped?

No. Claim and handover predicates check deadlines in the request/database path. The worker updates records and sends reminders but is not the sole enforcement of food eligibility.

### 63. Why check donor state at handover?

An administrator may disable an account after a listing was created. P12 verifies active/verified donor state again, with a revision guard during supported transactions. Old listing visibility must not authorize unsafe handover.

### 64. Does validation guarantee food safety?

No. It enforces declared time, storage, allergen and packaging constraints. Real handling, inspection and local legal obligations remain human responsibilities. The application does not claim image analysis certifies food.

### 65. What happens after a food-safety complaint?

Authorized incident workflows can restrict a listing/handover and record investigation/disposition. Reports and evidence stay scoped. A collected failed delivery must not be casually reopened as fresh available food.

## Delivery logistics

### 66. How is accepting an assignment protected?

The server rechecks volunteer approval, availability, requirements and current task state. Atomic assignment updates and the activeFor unique constraint prevent duplicate winners or multiple active tasks for one volunteer.

### 67. How do handover codes work?

The authorized donor/recipient issues an eight-digit code, scoped to delivery/thread/purpose, with a short deadline. The server stores an HMAC digest, limits attempts and consumes valid proof once.

### 68. Why include an assignment thread in the code digest?

A code from a previous assignment must not confirm a later reassignment. Binding proof to task, thread and purpose prevents cross-stage or prior-assignment replay.

### 69. What is location freshness?

A last known point is not necessarily current. The API/UI distinguish stale fixes and retention from active sharing. No synthetic movement or ETA is generated when the browser is offline or permission is denied.

### 70. How is direct pickup preserved?

Recipients can still claim, pick up and complete without a delivery task. Once a volunteer delivery exists, the direct action path refuses competing updates and directs participants to the delivery workflow.

## DSA and matching

### 71. How is a match score computed?

Normalized distance, directed travel, expiry urgency, demand and recent-allocation fairness factors are weighted and normalized to a score. Mandatory safety/compatibility constraints filter candidates before ranking.

### 72. What is the ranking complexity?

Scoring k eligible candidates is O(k), sorting O(k log k), and output space O(k). Road-evaluated candidates are bounded at 20; provider calls and database filtering are separate costs.

### 73. Why use deterministic tie-breaks?

Equal scores sort by expiry then ID. This makes repeated results and tests understandable and reduces arbitrary reorderings. It does not guarantee fair global allocation across all actors.

### 74. What does fairness mean here?

A recent-allocation factor reduces preference for accounts with more recorded recent claims. It is a transparent heuristic, not a proven ethical optimization or guarantee that every recipient receives food.

### 75. How are stale recommendations handled?

The server revalidates listing revision, receiving preferences, request and safety/window eligibility immediately before an atomic claim. A cached score never overrides current availability or authorization.

## Geospatial and routing algorithms

### 76. Why are longitude and latitude easy to mix up?

GeoJSON uses longitude first; map widgets often use latitude first. Explicit conversion and bounds checking are essential. Valid numeric pairs can still produce incorrect locations if their order is reversed.

### 77. Is FoodShare solving TSP?

No. Only one active task is permitted, with pickup before drop-off, so its legal stop order is fixed. Multi-donation batching and global vehicle-routing optimization remain deferred.

### 78. What if the routing provider is unavailable?

The API provides an explicit unavailable/failure state with bounded retries and concurrency. Direct discovery/pickup remains usable. The system does not substitute a fabricated road route or arrival time.

### 79. How is provider usage bounded?

The routing adapter has request timeouts, a small concurrency bound, short cache and duplicate-request coalescing. Eligibility is rechecked independently. These controls reduce outbound work but do not replace a provider contract/quota.

### 80. What does the route estimate assume?

The current plan starts at the pickup location and includes documented fixed handling time. It excludes live traffic and is not a measured volunteer-to-pickup journey. The API returns those assumptions with the plan.

## Data engineering and analytics

### 81. What is the analytics source of truth?

Stored domain records, scoped on the server. Retained events help reconcile facts but do not silently redefine report totals. Missing historic fields remain unknown instead of being backfilled with guessed values.

### 82. How are duplicate events avoided?

A deterministic kind/source/generation key is upserted. Replayed source batches advance a cursor only after successful processing, so failure can retry without creating duplicate facts.

### 83. Why not report a single total food quantity?

Kilograms, items and servings are incompatible units. Combining them without measured conversion is misleading. Reports retain each unit and avoid inventing meals or people served.

### 84. What is a creation-cohort metric?

It groups listings created in a window and reports their current states. That differs from counting all completions occurring in the window. Metric definitions must state which question is answered.

### 85. How is historical growth controlled?

Bounded query dates, pagination and retained-event/job/notification policies limit operational work. Backups must also respect approved retention. TTL expiry is asynchronous and does not replace access-time eligibility checks.

## Machine learning and evaluation

### 86. What forecasting methods are implemented?

Historical-average, moving-average-7 and seasonal-naive-7. They are deterministic baselines over stored activity. No neural model, artifact download or dedicated inference microservice is implemented.

### 87. How is data leakage prevented?

The series is split chronologically into training, validation and held-out test. Method selection uses validation; one-step evaluation only incorporates already observed values. Future data is not inserted into training features.

### 88. What do MAE and RMSE tell you?

MAE describes average absolute error, while RMSE penalizes large misses more. Both are tied to a dataset and measurement unit. Synthetic-fixture metrics cannot establish real production forecast accuracy.

### 89. When is a prediction unavailable?

History must have at least 84 complete days, 50 nonzero days and 200 source records. Insufficient history returns an explicit status. Synthetic experiments cannot bypass operational account-data gates.

### 90. What are the uncertainty limits?

The reported range uses empirical held-out one-step absolute errors, not a calibrated seven-day confidence interval. Sparse/shifted real demand, holidays and missing observations require additional evaluation before relying on forecasts.

## Testing and performance

### 91. How do you test real races?

Use separate authenticated fixture accounts and concurrent promises against MongoDB, then assert one winning claim/assignment and valid final records. Sequential requests would not reproduce the race reliably.

### 92. How do provider-failure tests stay safe?

They mock email/SMS/routing providers and use isolated databases. Production smoke uses internal fixtures/captured SMTP settings. Real deliverability is a separate authorized external check.

### 93. Why is a passing build insufficient?

It checks bundling/compilation, not ownership, food safety, database atomicity, live provider configuration or backup integrity. FoodShare runs separate integration, security, browser and recovery checks.

### 94. What did the load test prove?

Controlled 10/50/100-client bursts exercised discovery, inbox, matching, analytics and competing claims. It measured latency/resource behavior and found bcrypt contention. It does not prove sustained production user capacity.

### 95. How was recovery verified?

A disposable production stack stopped writers, encrypted a snapshot, verified a dry run and restored to a new database/volume. Counts, exact image bytes and nonempty-target rejection were asserted. A reproduced zero-record restore bug was fixed before claiming success.

## DevOps and release decisions

### 96. Why pin image/action versions?

Immutable digests/SHAs make supply-chain review and rollback clearer. They still need periodic review and rescanning; a pinned old image can remain vulnerable. Compatible distribution updates are applied during the build.

### 97. What is the current release verdict?

Local core workflows and production/recovery smoke are verified, while strict image scan/vendor review and live operational gates remain unresolved. It would be inaccurate to label the project unconditionally production-ready.

### 98. How are secrets configured?

Production supports allowlisted NAME_FILE mounted files and rejects conflicts/empty/unreadable files. Signing/MFA/document/SMTP values are not committed. Host permissions and backup-key recovery still require operator controls.

### 99. What are RPO and RTO here?

They are agreed data-loss and recovery-time targets, proposed initially as 24 hours and four hours. The small disposable restore time is measured evidence only; it does not prove those targets for a real dataset or offsite incident.

### 100. What would you improve next?

Resolve vendor/container findings, verify hosted CI and real providers/devices, exercise offsite backup/alerts and run sustained staging workloads. Richer ML, batching and shared multi-instance controls need justified scope rather than claims of completion.

## Challenges, alternatives and honest discussion

The hardest problems were concurrent state changes, session rotation across tabs, privacy during reassignment, durable work under provider failure, and proving recovery rather than trusting exit codes. The implemented solutions are conditional writes/transactions, stored session versions, membership/thread scopes, leased idempotent jobs and count/byte-verified restore tests.

Alternatives include native password worker pools, BullMQ/Redis, managed object storage and richer forecasting. Each introduces migration, operations and testing obligations; none is already present merely because it was evaluated. Discuss the source-specific trade-offs and final release checklist. Avoid claims of public scale, real-user impact, guaranteed food safety, TSP optimization or synthetic model accuracy.
