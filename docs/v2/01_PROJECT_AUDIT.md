# FoodShare Phase 1 technical audit

Audit date 26 November 2026. Reviewed checkout baseline `1d15a09` with the existing development instructions and progress report. Source checks and local tests covered the React client, Express API, Mongoose models, Socket.IO, provider adapters, build and deployment configuration and documentation. Local runtime checks used synthetic accounts, disposable MongoDB and temporary upload storage. No production service or real messaging provider was used.

Start remediation with the runtime dependencies, location disclosure, allergen declarations and expired claims. The tested core workflows are operational, but these issues affect the safety or reliability of collection. See the [security findings](01_SECURITY_FINDINGS.md), [workflow traces](01_FEATURE_INVENTORY.md), [prioritized backlog](01_IMPLEMENTATION_BACKLOG.md) and [verification results](PROGRESS.md).

## Architecture and data

- React Router guards pages and uses Axios helpers and three contexts for authentication, the inbox and pickup coordination. Express is the authorization boundary and serves the built SPA in production. The API mounts auth, users, donations, requests, notifications and admin routes. The app bootstrap also owns HTTP, Socket.IO, health and shutdown. [Client routes](../../client/src/App.js#L160-L300) · [Server bootstrap](../../server/index.js#L12-L112)
- `User` has a unique normalized email, bcrypt password, role, activation and token state, notification preferences and a GeoJSON point. `Donation` references donor and optional claimant and stores dates, workflow state, allergens, address/point and image URLs. `FoodRequest` records recipient, optional donor and a four-state lifecycle. `Notification` uses a user reference, optional donation reference and 90-day TTL. MongoDB does not enforce relational foreign keys. The app treats pointers as document references. [User](../../server/models/User.js#L4-L114) · [Donation](../../server/models/Donation.js#L3-L165) · [Food request](../../server/models/FoodRequest.js#L2-L15) · [Notification](../../server/models/Notification.js#L2-L12)
- Donation claim, edit, cancellation, pickup, completion and donor deletion use conditional MongoDB operations. Full-document validation runs before edits, with update validators where selected. Requests commit and transition with state and ownership predicates. The current suites cover competing claims, claim versus edit, pickup versus cancellation and request commitment. Cross-document delivery and moderation lack a transaction or durable event record. [Donation operations](../../server/routes/donations.js#L100-L175) · [Request transitions](../../server/routes/requests.js#L29-L42) · [Integration tests](../../server/test/platform.test.js#L90-L207)
- Both user and donation geospatial fields have 2dsphere indexes and a legacy `[0, 0]` sentinel. Donation discovery uses a radius filter with count support and configured sort, while nearby recipients use `$near`. User and donation text indexes coexist with literal, case-insensitive substring searches. Requests and notifications index owner/history patterns, and discovery and operations still have query-plan work for large data volumes. [User indexes](../../server/models/User.js#L46-L96) · [Donation indexes](../../server/models/Donation.js#L157-L168) · [Radius and count](../../server/routes/donations.js#L43-L63) · [Nearby recipients](../../server/routes/users.js#L217-L240)
- Nodemailer, Twilio and Google Geocoding are optional. OpenStreetMap supplies tiles and Google supplies custom fonts. In-app inbox records are durable after a successful write, whereas provider jobs live in process memory. Docker builds the client and runs a non-root Node runtime with a readiness check. GitHub Actions installs from both locks, runs lint, tests and build and checks backend runtime advisories. No release or deploy workflow is checked in. [Background jobs](../../server/services/backgroundJobs.js#L1-L9) · [Dockerfile](../../Dockerfile#L1-L20) · [CI workflow](../../.github/workflows/ci.yml#L5-L28)

## Historical reconciliation

| Historical finding | Current baseline |
| --- | --- |
| Mass assignment and donor mutation races | Explicit write allowlists and atomic filters are present. Existing contention and field-injection regression tests passed. The admin removal path is a separate current issue in AUD-08. |
| Tests using project `.env` and broad cleanup | Backend setup assigns synthetic keys, clears provider settings and uses temporary uploads and disposable MongoDB. A loopback-enabled rerun passed all 71 tests. |
| Anonymous socket room joins and public phones | JWT handshakes, assigned rooms and participant phone redaction exist and are covered by tests. See [SEC-03](01_SECURITY_FINDINGS.md#sec-03--public-listings-include-precise-pickup-details) for precise pickup details and [SEC-08](01_SECURITY_FINDINGS.md#sec-08--websocket-origin-and-connection-controls-are-incomplete) for transport policy. |
| Plaintext refresh storage and replay | Legacy plaintext values migrate to hashes on use. Current refresh tokens are hashed, rotated and tied to session versions, with replay and revocation tests. Browser storage and multi-tab state remain separate follow-ups. |
| Spoofed uploads allowed active extensions | MIME/signature checks, generated filenames and static response restrictions exist. The spoofing regression test passed. See [SEC-09](01_SECURITY_FINDINGS.md#sec-09--uploads-lack-verified-asset-ownership-and-lifecycle) for asset lifecycle and validation depth. |
| Fabricated tracking, requests and metrics | Persistent requests and inbox, real pickup state and stored analytics are present. The map uses stored points. GPS logistics and independent courier accounts are unsupported. |
| Unbounded discovery, fake map fallback and always-ready health | Bounded validated queries, escaped search and count-compatible radius queries are present. No fixed city fallback is in the create path. Startup waits for MongoDB and readiness reflects connection state. |
| Broken client layout and missing 404 route | MUI Grid uses `size`, mobile menu and recovery route are present. The frontend suite passed. Phase 1 browser coverage is recorded in [PROGRESS.md](PROGRESS.md). |
| October dependency and deployment conclusions | October counts in [the implementation report](../IMPLEMENTATION_REPORT.md) are historical. Both current runtime-scope audits report affected entries. Current local image build passed. Hosted deployment remains unverified. |

Historical sources include the [October pre-fix audit](../PROJECT_AUDIT.md), [implementation report](../IMPLEMENTATION_REPORT.md), [deployment runbook](../DEPLOYMENT.md) and [historical verification metadata](../verification/results.json). The older root reports and guide available in this checkout were used for historical context. Current source and Phase 1 executions determine current status.

## Findings

A source-confirmed behavior is labeled confirmed even when its failure mode has not been exercised at scale. Dynamic checks are identified individually.

### AUD-01 · Expired claims stay active

- **Severity** high. **Verification** confirmed with a disposable API fixture.
- **Evidence** The pickup predicate correctly rejects expired or out-of-window food. The board selects every `claimed` and `picked-up` record without time predicates. Effective expiry in API serialization applies only to records stored as available. A synthetic closed claim returned 409 on pickup and still appeared as claimed on the board. [Pickup predicate](../../server/routes/donations.js#L137-L151) · [Pickup board query](../../server/routes/users.js#L168-L179) · [Status transform](../../server/models/Donation.js#L214-L226)
- **Root cause** The state model lacks a missed-pickup transition or a separate late-claim view.
- **Reproduction** Claim a synthetic listing in its valid window, advance a test clock past the window, then view the board and try pickup. The Phase 1 probe aged the fixture in its isolated database.
- **Expected** Closed claims leave the active pickup list or are clearly shown as expired with a supported resolution. Food safety time checks remain enforced.
- **Actual** The listing remains an active claim indefinitely unless the donor cancels it. The recipient has no resolution action.
- **Recommended fix** Define a missed-pickup transition and consistent summary, board, detail and notification behavior. Review legacy stale claims before migration.
- **Acceptance criteria** Boundary-time tests cover early, open, closed and expired windows. Late claims receive consistent state across pages, concurrent cancellation remains safe, and physical pickup of expired food remains blocked.

### AUD-02 · Conflicting allergen declarations are accepted

- **Severity** high. **Verification** confirmed with the normal create API and source review.
- **Evidence** The UI independently toggles every allergen. The schema validates values individually and accepts `none` with a named allergen. A synthetic create request containing both returned 201. [Form selection](../../client/src/pages/CreateDonation.js#L104-L145) · [Allergen schema](../../server/models/Donation.js#L38-L41) · [Create route](../../server/routes/donations.js#L79-L90)
- **Root cause** The UI and schema have no mutually exclusive rule or distinction between unknown and explicitly declared none.
- **Reproduction** As a disposable donor, select both None and Nuts for a synthetic listing and submit.
- **Expected** A listing gives an unambiguous declaration. Unknown is distinct from an explicit no-allergens declaration.
- **Actual** The API accepts and stores contradictory declarations.
- **Recommended fix** Make None mutually exclusive in the editor and enforce the rule server-side on create and edit. Agree on user-facing terminology for unknown and legacy declarations.
- **Acceptance criteria** Create/edit regressions cover conflicts, duplicates, a valid multi-allergen list and unknown. A read-only data review identifies conflicted legacy listings before any change.

### AUD-03 · Address edits discard map points without replacing them

- **Severity** medium. **Verification** confirmed by source. Live geocoding was untested.
- **Evidence** Address changes replace coordinates with `[0, 0]` in the form, and the server also clears unchanged points when an API client changes the address. Only creation attempts Google geocoding. The map filters out the sentinel. [Client edit handler](../../client/src/pages/CreateDonation.js#L125-L137) · [Create and edit routes](../../server/routes/donations.js#L79-L115) · [Map point handling](../../client/src/pages/MapPage.js#L8-L10)
- **Root cause** Edit invalidation and create-only geocoding are implemented independently.
- **Reproduction** With a synthetic mapped listing and a mocked geocoder, edit the address and reload the map and listing.
- **Expected** An accepted address change obtains a new point when geocoding is configured or reports that the location remains unmapped.
- **Actual** The listing can disappear from the map after an address change even when a geocoder is configured.
- **Recommended fix** Share address normalization and point resolution between create and edit, with a bounded timeout or asynchronous status and stale-result protection.
- **Acceptance criteria** Mocked success, failure, configuration absence and two successive address edits cover point replacement without restoring stale coordinates.

### AUD-04 · The map does not do nearby discovery

- **Severity** medium. **Verification** confirmed by source and map shell inspection. External tile loading was untested.
- **Evidence** The map requests the newest 100 available listings, then merges the current page of pickups and centers on the first valid point. It sends no coordinates or radius and does not read the profile distance setting. It has no Leaflet tile-error handling or independent pickup-load feedback. A range check alone is used for the empty view's claim of verified coordinates. [Map query and rendering](../../client/src/pages/MapPage.js#L8-L37) · [Server radius support](../../server/routes/donations.js#L43-L63) · [Pickup context](../../client/src/context/TrackingContext.js#L12-L34)
- **Root cause** The map is a fixed list projection with no location selection, viewport query or verification metadata.
- **Reproduction** Use fixtures in far-apart locations, sign in and open the map. Compare its request parameters and first center with the API's explicit nearby query.
- **Expected** A view presented as nearby uses a user-selected area/radius or clearly describes a general platform map. Missing tiles, data or coordinates have accurate fallback states.
- **Actual** Results are recency-ranked and may be far away. Only the loaded pickup page is included. The view's wording can overstate coordinate quality.
- **Recommended fix** Add privacy-preserving location selection and server-backed radius or viewport discovery, or change the product framing. Track geocoding provenance and model unknown points explicitly. Preserve a usable list fallback.
- **Acceptance criteria** Near/far and unknown-point fixtures prove scope and ordering. Denied location access, failed requests and unavailable tiles retain useful address-based navigation.

### AUD-05 · Listing alerts ignore radius preferences

- **Severity** medium. **Verification** confirmed by source. Real delivery was untested.
- **Evidence** Profiles persist `maxDistance`. Listing creation queries at most 100 active opted-in recipients with no distance selection or continuation. The email says the listing is in the recipient's area. The live event is sent to the full recipient role room. [Preference persistence](../../server/routes/users.js#L33-L42) · [Listing fan-out](../../server/routes/donations.js#L90-L96) · [Email wording](../../server/services/emailService.js#L67-L92)
- **Root cause** Notification subscription data is separate from fan-out eligibility, and there is no batch cursor or durable delivery record.
- **Reproduction** Use near and distant synthetic recipients with different saved radii and stub the mail adapter. Inspect recipients passed to the adapter for a new listing. Review the 100-result limit.
- **Expected** Alerts respect stated preferences and distance rules, with explicit behavior for users without coordinates and clear coverage across batches.
- **Actual** A distant subscribed recipient can be picked, and eligible subscribers beyond the first batch can be omitted. The live alert does not apply radius.
- **Recommended fix** Define channel-specific eligibility and unknown-location behavior, process all eligible recipients in bounded batches and align copy with actual selection.
- **Acceptance criteria** Stub-provider tests cover near, far, unknown, unsubscribed and more-than-100 cases. No recipient address is exposed to other recipients.

### AUD-06 · Profile changes commit before password validation

- **Severity** medium. **Verification** confirmed by source. Full submit flow was untested in Phase 1 browser smoke.
- **Evidence** The form awaits profile and preference save before checking the new password fields or calling the password endpoint. The profile endpoint persists changes immediately. [Combined submit](../../client/src/pages/Profile.js#L103-L156) · [Profile persistence](../../server/routes/users.js#L22-L43)
- **Root cause** One Save action performs two independent mutations and presents a single result.
- **Reproduction** Edit a disposable profile and enter non-matching new passwords. Submit, then reload the profile and compare the persisted settings with the displayed error.
- **Expected** Password validation precedes writes, or profile and password operations have clearly separate outcomes.
- **Actual** Profile edits can persist while the only outcome shown is a password error.
- **Recommended fix** Separate the profile and password actions. Validate locally before mutations and preserve the server's password-change revocation.
- **Acceptance criteria** Invalid confirmation leaves the unrelated action untouched. A failed current-password check preserves unsaved edits and shows the correct failure. Each successful action receives distinct feedback.

### AUD-07 · Donor commitments have no release or reopen step

- **Severity** medium. **Verification** confirmed by source and route inventory.
- **Evidence** A donor can commit an open request. Only its recipient can then fill or cancel it, with cancellation terminal. The management UI mirrors those transitions. [Request mutation routes](../../server/routes/requests.js#L29-L42) · [Request actions](../../client/src/pages/Requests.js#L29-L46)
- **Root cause** The request state model has no release, availability timeout or reopen transition.
- **Reproduction** Submit and commit a synthetic request using separate fixture accounts. Then inspect the committer and recipient action sets when the donor can no longer fulfill it.
- **Expected** Participants can back out and reopen an unfulfilled request with clear contact and notification behavior.
- **Actual** The recipient can cancel and create a separate request, or confirm receipt. The committed donor has no supported reversal.
- **Recommended fix** Agree on release and reopen ownership and atomic predicates, including behavior when an account is deactivated.
- **Acceptance criteria** Only authorized actors may release or reopen. Simultaneous release and receipt produce one valid transition. Original history survives and both participants receive durable updates.

### AUD-08 · Administrative removal can lose history and report a stale outcome

- **Severity** medium. **Verification** confirmed by source. The narrow concurrency window was untested.
- **Evidence** Admin removal reads a donation, hard-deletes it by ID, does not inspect the delete result, and notifies participants from the first read. There is no stored moderator, reason or previous state. The UI advertises participant notification. Donor deletion has a separate conditional implementation. [Admin removal](../../server/routes/admin.js#L275-L292) · [Admin UI](../../client/src/pages/AdminPanel.js#L35-L37) · [Conditional donor delete](../../server/routes/donations.js#L167-L175)
- **Root cause** Moderation is implemented as physical removal with a separate non-atomic pre-read and best-effort side effects.
- **Reproduction** Review the admin handler with a controlled test double that returns a fixture for the first read and no record for the mutation. Review the resulting response and recipient selection without deleting data.
- **Expected** Moderation records actor, reason and outcome and atomically identifies the affected listing and participants under concurrent changes.
- **Actual** A request can report success after a competing deletion and can notify based on stale participants. A completed record can be removed from historical totals without a durable moderation record.
- **Recommended fix** Define soft removal and audit retention, use the updated atomic record for side effects and publish an event to the pickup view.
- **Acceptance criteria** Tests cover concurrent admins, admin versus claim, completed history, idempotency and participant notifications. Audit records attribute the action and preserve the permitted history.

### AUD-09 · The inbox hides older unread items

- **Severity** medium. **Verification** confirmed with disposable inbox data.
- **Evidence** The endpoint returns at most 100 newest rows and an unread count over all retained records. There is no cursor or unread-only view. With 101 inserted fixtures and one workflow notice, the API returned 100 items and an unread count of 102. [Inbox query](../../server/routes/notifications.js#L7-L14) · [Inbox UI](../../client/src/pages/Notifications.js#L6-L9)
- **Root cause** An uncapped unread count is paired with a fixed-size, non-paginated list.
- **Reproduction** Seed more than 100 synthetic unread records for one disposable user and open the inbox.
- **Expected** Every retained unread record can be reached individually, and ordering is stable.
- **Actual** Older retained unread items count toward the badge and cannot be opened from the inbox.
- **Recommended fix** Add stable pagination and optionally an unread view. Reconcile duplicate real-time events and concurrent refreshes with the returned cursor and count.
- **Acceptance criteria** A fixture above 100 can page to the oldest retained unread item. Duplicate socket delivery and overlapping fetches do not overcount. Existing owner scoping and retention are preserved.

### AUD-10 · Null image input returns a server error

- **Severity** medium. **Verification** confirmed with the normal create API and an isolated listing fixture.
- **Evidence** The donation schema's image array accepts null through current validation, then the route reads `images.length`. A normal create with an explicitly null images field returned 500 with a server-side TypeError. Tags have a similar unchecked access and should be covered in regression tests. [Image schema](../../server/models/Donation.js#L120-L132) · [Donation validation](../../server/routes/donations.js#L18-L32)
- **Root cause** Post-schema validation assumes that optional collections are arrays.
- **Reproduction** Submit a valid synthetic donation through the API and set its optional images field to null.
- **Expected** Invalid input receives a useful 4xx, or supported empty values are normalized.
- **Actual** The request fails with a generic 500.
- **Recommended fix** Establish an explicit collection contract and validate it before collection operations on create and edit.
- **Acceptance criteria** Invalid shapes return 4xx. Missing values, supported empty arrays and valid attachments still work. Neither create nor edit commits on invalid input.

### AUD-11 · Stateful infrastructure is process-local

- **Severity** medium. **Verification** confirmed by source and configuration. Multi-instance behavior was untested.
- **Evidence** Rate limiting uses default in-memory stores, Socket.IO has no shared adapter, uploads use local disk and provider jobs are tracked in an in-memory Set. The runbook already discloses process-local limits. [Server infrastructure](../../server/index.js#L21-L56) · [File storage](../../server/middleware/upload.js#L5-L23) · [Background jobs](../../server/services/backgroundJobs.js#L1-L9) · [Deployment runbook](../DEPLOYMENT.md#production)
- **Root cause** The deployment design assumes one application process for mutable infrastructure.
- **Reproduction** Review store and adapter initialization. In a future isolated two-instance test, alternate requests and sockets across instances and compare quotas, notifications and image reads.
- **Expected** A supported multi-instance deployment shares relevant state, or the runbook and infrastructure enforce a single instance.
- **Actual** The source has no cross-instance limit, room or file sharing. Session revocation in MongoDB does not broadcast an immediate disconnect to sockets on other instances.
- **Recommended fix** Document the supported topology and gate replica rollout on shared rate limiting, cross-node socket revocation, compatible load balancing and shared asset storage.
- **Acceptance criteria** Two-instance fixture tests prove consistent quotas, socket updates, revocation and image reads before enabling replicas.

### AUD-12 · Notification delivery has no durable retry

- **Severity** high when a workflow depends on notifications. **Verification** confirmed by source and best-effort job tests. Crash recovery was untested.
- **Evidence** Mutations commit before `notify()`, which catches inbox write failures. Provider jobs run in a process-local Set. Batches and post-commit side effects lack a durable event and retry state. [Claim and side effects](../../server/routes/donations.js#L124-L134) · [Inbox writes](../../server/services/notificationService.js#L1-L9) · [Provider jobs](../../server/services/backgroundJobs.js#L1-L9)
- **Root cause** Delivery is performed separately from the domain write with no transaction, outbox or retry guarantee.
- **Reproduction** In an isolated test inject an inbox persistence failure or simulate stopping the worker after a domain commit. Inspect the persisted listing and absence of a recoverable delivery task.
- **Expected** The domain action and a durable event are committed together or reconciled, and failed deliveries can be retried idempotently.
- **Actual** A claim, request transition or cancellation can be successful without a recoverable inbox or provider message.
- **Recommended fix** Select an outbox design compatible with the MongoDB topology. Define channel-specific delivery outcomes, retries, deduplication and metrics.
- **Acceptance criteria** Injected persistence and provider failures plus process restart recover the event without duplicate user notifications. Document transaction/topology requirements.

### AUD-13 · Pickup reminder reporting omits SMS and allows repeat dispatch

- **Severity** medium. **Verification** confirmed by source. Provider behavior was untested.
- **Evidence** The manual admin endpoint scans every claim starting in a rolling day. It waits for sends sequentially and only counts accepted email. The SMS adapter catches failures without returning a usable outcome. Repeating the request evaluates the same claims again. The dashboard has no reminder action. [Reminder endpoint](../../server/routes/admin.js#L298-L340) · [SMS send adapter](../../server/services/smsService.js#L17-L35) · [Admin UI](../../client/src/pages/AdminPanel.js#L29-L40)
- **Root cause** The endpoint is a synchronous dispatch loop without per-channel, per-window delivery state.
- **Reproduction** With fixture claims and mock adapters, compare an SMS-only recipient's accepted delivery with the returned count. Repeat the same window and inspect calls.
- **Expected** The operation reports actual queued, accepted and failed results by channel and avoids duplicate sends for a reminder window.
- **Actual** The response counts only email while describing general pickup reminders. Repeated invocations have no deduplication.
- **Recommended fix** Track per-channel outcomes and idempotency keys in the durable delivery design. Decide whether a scheduled job or manual action is supported and document it.
- **Acceptance criteria** SMS-only, email-only, provider failure, repeated requests and expired claims have accurate results with zero real provider traffic in tests.

### AUD-14 · Multi-tab and offline session state diverges

- **Severity** medium. **Verification** confirmed by source. The full two-tab and offline scenarios were untested.
- **Evidence** The server stores one rotating refresh hash per account. The client coalesces requests per JavaScript context and listens to custom local events, with no browser storage listener or cross-tab coordination. On startup verification error, loading stops without a recovery action for the stored session. Logout clears local state even when server revocation fails. [Refresh interceptor](../../client/src/context/AuthContext.js#L25-L57) · [Startup and logout handling](../../client/src/context/AuthContext.js#L245-L329) · [Refresh and logout writes](../../server/routes/auth.js#L147-L196)
- **Root cause** Client auth state and server revocation status have no explicit coordination across tabs, devices and temporarily unavailable networks.
- **Reproduction** Using a disposable account, open two same-origin tabs and review sign-in or sign-out state in both. Separately simulate a network error on verify or logout and inspect the visible state.
- **Expected** Session state across tabs remains coherent, network failures are recoverable, and the UI distinguishes local sign-out from confirmed server revocation.
- **Actual** A second tab can retain outdated user state until another request or reload. A startup failure leaves the protected route appearing signed out, and a failed logout still navigates as signed out locally.
- **Recommended fix** Define a supported session model for tabs and devices, synchronize auth state, retry temporary bootstrap failure and make network failure semantics explicit.
- **Acceptance criteria** Browser tests cover two-tab account switching, overlapping refresh, startup recovery, offline sign-out and confirmed revocation, without exposing token values.

### AUD-15 · Overlapping reads can replace newer search or tab data

- **Severity** medium. **Verification** confirmed by source. Timing-dependent browser outcome was untested.
- **Evidence** Discovery and admin clear debounce timers before dispatch only. An already-started request still updates state when it resolves. Discovery Submit calls fetch before the page state update takes effect. Several views use independent data and loading flags without response ordering. [Discovery loader and submit](../../client/src/pages/Donations.js#L48-L84) · [Admin loader](../../client/src/pages/AdminPanel.js#L16-L27) · [Pickup context](../../client/src/context/TrackingContext.js#L17-L33)
- **Root cause** Request identity and cancellation are not tied to page, filter or account scope for every read.
- **Reproduction** In a controlled client test, defer the first fixture response, switch the filter or admin tab, resolve the new response, then resolve the old one.
- **Expected** The current selection controls available rows, pagination, loading and retry feedback.
- **Actual** Late results can write stale data and clear loading. A search submitted from a later page can also issue a redundant request for that page.
- **Recommended fix** Abort superseded calls or discard older responses by request identity. Tie each state update to its owning query and avoid duplicate submit calls.
- **Acceptance criteria** Delayed-response tests cover filter, page and tab changes. Older success and failure results no longer replace the latest state.

### AUD-16 · Operational queries lack scale verification

- **Severity** medium. **Verification** suspected for production performance. Query and index shapes were confirmed by source.
- **Evidence** Public stats scan count queries per uncached request. Public and admin listing routes use offset pagination and total counts. Literal substring filters differ from the text indexes in the schemas. Summary aggregates all matching history. No representative-sized explain plan, load report or production index inventory was available. [Public stats](../../server/index.js#L69-L77) · [Donation query](../../server/routes/donations.js#L43-L63) · [Account aggregates](../../server/routes/users.js#L153-L166) · [Donation indexes](../../server/models/Donation.js#L157-L168)
- **Root cause** Correctness and bounded response sizes were implemented without a workload-based indexing, caching and pagination design.
- **Reproduction** Seed representative synthetic listing, request and user volumes. Collect explain plans and timings for public stats, late pages, geospatial search, summaries and counts.
- **Expected** Representative routes stay within agreed latency and scanned-document budgets, with predictable pagination and planned index deployment.
- **Actual** Deep offset and substring search can require substantial work. The size at which it becomes material is unmeasured.
- **Recommended fix** Benchmark first. Add keyset pagination, suitable compound/search indexes or cached aggregates where measured. Review how production creates indexes and how missing or sentinel geo points affect query results.
- **Acceptance criteria** Store repeatable explain baselines and load results. Meet agreed latency and correctness thresholds with an operator-reviewed migration plan if indexes or data change.

### AUD-17 · Domain logic and client data access are duplicated

- **Severity** low. **Verification** confirmed by source.
- **Evidence** `CreateDonation.js` is about 690 lines and combines fetching, form modeling, dates and uploads with markup. `AuthContext.js` also wraps unrelated donation and admin API calls, while dashboard and admin views independently call the same routes. Donation status and food types appear in model, validation and UI mappings. `framer-motion` and `@mui/lab` are declared with no current source imports. [Donation form](../../client/src/pages/CreateDonation.js#L39-L254) · [Auth helper exports](../../client/src/context/AuthContext.js#L348-L392) · [Admin API calls](../../client/src/pages/AdminPanel.js#L16-L27) · [Client dependencies](../../client/package.json#L5-L23)
- **Root cause** Workflow assembly, request ownership and presentation have grown inside shared contexts and page files.
- **Reproduction** Compare the admin call sites against the auth-provided helpers and compare donation state maps with the model. Search for the two declared packages in imported source.
- **Expected** A feature has clear ownership for data contracts and reusable rules, with a small dependency surface.
- **Actual** Multiple implementations can drift. The main route tree imports all views eagerly and the built main bundle is about 339 kB gzip locally. No local import cycle was found by the static relative-import scan.
- **Recommended fix** Consolidate pure domain rules and feature API calls as those features are changed. Remove confirmed unused dependencies after build verification and measure route splitting before adopting it.
- **Acceptance criteria** Existing routes, form values and status labels work through normal entry points. Tests pin shared state behavior and build reports show the effect of dependency changes.

### AUD-18 · CI does not cover both dependency trees or the image

- **Severity** medium. **Verification** confirmed by workflow and Dockerfile review. Remote CI and release configuration were untested.
- **Evidence** GitHub Actions runs root runtime audit only. There is no frontend audit, image stage in CI or image deployment workflow in the repository. Docker base and action tags are mutable references. [CI workflow](../../.github/workflows/ci.yml#L1-L28) · [Docker stages](../../Dockerfile#L1-L20)
- **Root cause** CI verifies source, but the checked-in release gate does not cover both package trees and the artifact used to deploy.
- **Reproduction** Compare the checked-in workflow with the runtime and full npm checks and the locally built Dockerfile.
- **Expected** CI evaluates both package trees, builds the deployment artifact and records a reproducible provenance and exception policy.
- **Actual** Frontend dependency and container regressions can escape the checked-in CI checks. The existing backend audit itself reports affected packages in this run.
- **Recommended fix** Gate changes on both runtime audits, record dev-tool findings and build the local release image in CI. Pin approved actions/base images and set a review cadence for updates.
- **Acceptance criteria** A PR runs both scopes according to policy and builds the production image using fixed inputs. Published/deployed artifacts, when authorized, are traceable to the reviewed build.

### AUD-19 · Some current capability descriptions exceed the implementation

- **Severity** low. **Verification** confirmed by documentation and source.
- **Evidence** README describes Google/OpenStreetMap geocoding, radius discovery from the map and scheduled reminders. The active geocoder uses Google only, Leaflet uses OpenStreetMap tiles, the map requests a fixed list and pickup reminders require a manual API call. New listing email, donor claim SMS and manual pickup reminder SMS are distinct capabilities. [README capabilities](../../README.md#L48-L72) · [Provider initialization](../../server/utils/geocoder.js#L1-L25) · [Map load](../../client/src/pages/MapPage.js#L19-L34) · [Manual reminder route](../../server/routes/admin.js#L298-L340)
- **Root cause** User-facing capabilities mix intended and currently implemented behavior.
- **Reproduction** Read the README feature summary, then compare the runnable routes, clients and provider initialization to each claim.
- **Expected** Documentation accurately states what operates, which credentials it needs and which features require future development.
- **Actual** The API and known limitations sections are more precise than some of the feature-summary text.
- **Recommended fix** Update the capability summary alongside affected remediation, preserving dated historical documents.
- **Acceptance criteria** Each reported capability maps to an actual entry point and any runtime or operator prerequisites are clear.

### AUD-20 · Profile heading structure is incomplete

- **Severity** low. **Verification** confirmed in the local browser and source.
- **Evidence** The Profile Settings title uses MUI `variant="h4"` without a semantic override. The rendered page has no main h1. Other portal pages such as Requests provide an explicit h1. [Profile title](../../client/src/pages/Profile.js#L204-L213) · [Requests title](../../client/src/pages/Requests.js#L37-L39)
- **Root cause** The title's visual size is also used as its document heading level.
- **Reproduction** Open the profile with a disposable account and inspect headings inside the main landmark using browser accessibility tools or the DOM.
- **Expected** The profile has a single semantic h1 and a coherent section heading order at all supported widths.
- **Actual** Profile renders without an h1 even though the title and form are present.
- **Recommended fix** Set semantic heading levels independently of the visual typography and review grouping of form sections.
- **Acceptance criteria** An accessible DOM test finds a unique Profile Settings h1 and ordered section headings. Existing visual styling and mobile controls remain usable.

### AUD-21 · How it works does not scroll to its destination

- **Severity** low. **Verification** confirmed in the 390×844 Chrome smoke check.
- **Evidence** Guest navigation uses a React Router link to `/#features`. The target exists on Home. Clicking from discovery set `#features` in the URL while scroll position remained zero and the section was 944 pixels from the viewport top. [Navigation items](../../client/src/components/Navbar.js#L15-L26) · [Home target](../../client/src/pages/Home.js#L271) · [Browser route tree](../../client/src/App.js#L195-L208)
- **Root cause** Client-side hash navigation changes the route without scrolling or focusing the newly rendered target.
- **Reproduction** As a guest on the food feed at phone width, open the navigation menu and select How it works.
- **Expected** The home page opens at its features section and keyboard focus has a clear destination.
- **Actual** The URL indicates the features section while that section remains below the fold.
- **Recommended fix** Handle hash navigation after the destination renders or use anchor navigation that reaches and focuses the target. Account for the sticky header.
- **Acceptance criteria** Browser checks cover the link from the home page and another route, direct hash navigation and keyboard use at phone and desktop widths.
