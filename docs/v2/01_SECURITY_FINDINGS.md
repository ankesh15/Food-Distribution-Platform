# Phase 1 security findings

Verification describes the evidence for the stated behavior. A confirmed lockfile advisory establishes an affected version. Application reachability and exploitability require separate evidence. Use only disposable fixtures for the verification steps below.

## SEC-01 · Affected backend runtime packages

- **Severity** high. **Verification** confirmed by npm audit and lockfile review. Route-specific exploitability was untested.
- **Evidence** The runtime tree reports four high and one moderate affected package entry. Express uses `body-parser@1.20.8` for public request parsing. The other entries are `mongoose@7.8.12`, `multer@2.4.0`, `follow-redirects@1.16.1` through Twilio and `nodemailer@10.1.2`. The current Multer filter completes synchronously, which narrows the reported asynchronous-filter path. The Mongoose and outbound provider advisory conditions were not established in FoodShare. [Server HTTP parser](../../server/index.js#L48-L55) · [Backend lockfile](../../package-lock.json#L2322) · [Upload filter](../../server/middleware/upload.js#L5-L10) · [Body-parser advisory](https://github.com/advisories/GHSA-27r3-jxmh-p828) · [Multer advisory](https://github.com/advisories/GHSA-q7qp-rjg7-q26m) · [Mongoose hydration advisory](https://github.com/advisories/GHSA-8332-j7wj-wjw4) · [Redirect advisory](https://github.com/advisories/GHSA-mrwp-f3q8-3g9p) · [Nodemailer advisory example](https://github.com/advisories/GHSA-8c8m-p3m8-cjg8)
- **Root cause** The backend lockfile pins affected versions. The public API accepts request bodies through Express's default parsers.
- **Reproduction** Run `npm audit --omit=dev` at the root and use `npm ls body-parser mongoose multer follow-redirects nodemailer` to identify the installed paths.
- **Expected** Deployed dependency paths use supported patched releases or have a documented and reviewed temporary exception.
- **Actual** The runtime audit exits 1 and reports five affected package entries. The body parser is on the public request path.
- **Recommended fix** Patch the parser via a compatible Express release or reviewed transitive update first. Update the remaining packages and assess each advisory against actual use before deciding on exceptions.
- **Acceptance criteria** The five entries are resolved or each retained entry has an owner, evidence and an expiry date. Re-run backend, upload and mock provider tests, the image build and the runtime audit, including safe compressed-request compatibility tests if compressed input is supported.

## SEC-02 · Frontend and development dependency advisories

- **Severity** medium. **Verification** confirmed by npm audit. Browser and tooling exploitability were untested.
- **Evidence** Frontend full tree reports 34 entries (19 high, six moderate, nine low) and root full tree reports 23 entries (four high, 19 moderate). The frontend runtime-scope audit reports one high entry for `follow-redirects@1.16.1` through Axios. The advisory affects a Node redirect path, so the npm runtime scope by itself does not establish use in the shipped browser bundle. CRA and Jest account for development findings. [Frontend lockfile](../../client/package-lock.json#L9376) · [CRA lockfile entry](../../client/package-lock.json#L15625) · [Redirect advisory](https://github.com/advisories/GHSA-mrwp-f3q8-3g9p)
- **Root cause** Browser package dependencies include a Node transport dependency, and CRA/Jest pull older build, test and development-server packages.
- **Reproduction** Run both full and runtime-only audits at the root and under `--prefix client`. Compare root dependency paths using `npm ls`.
- **Expected** Frozen builds use supported tooling and account for advisories in both package trees.
- **Actual** Both full and both runtime audit commands exit 1. Forced CRA or Jest changes proposed by npm would change the toolchain.
- **Recommended fix** Patch compatible redirect dependencies. Plan a supported CRA replacement and update test tooling as separate, verified changes.
- **Acceptance criteria** Both trees have repeatable advisory checks and an explicit policy for exceptions. Builds preserve deep links, API and socket URLs, tests, CSS and image handling through any toolchain migration.

## SEC-03 · Public listings include precise pickup details

- **Severity** high for private pickup sites. **Verification** confirmed with a synthetic listing and source review. Whether public business addresses are appropriate is a product decision.
- **Evidence** Both public read handlers serialize the full `location` object. Contact phone and claimant fields have distinct redaction. The detail page displays street and collection instructions. The discovery email contains the street address as well. A signed-out fixture read returned the full street and instructions. [Public list and detail](../../server/routes/donations.js#L43-L76) · [Donation location UI](../../client/src/pages/DonationDetail.js#L289-L304) · [Discovery email](../../server/services/emailService.js#L76-L91)
- **Root cause** Public disclosure uses a field blacklist for participant data, with no separate public and participant location representation.
- **Reproduction** Create a listing with a synthetic pickup address, instructions and known point. Compare its guest card/detail responses with the participant view. Inspect the mock discovery email.
- **Expected** Public discovery uses a product-approved location granularity. Private pickup points and access instructions are scoped to participants, with a clear rule for intentionally public sites.
- **Actual** Guest reads include the exact street, instructions and stored point even though telephone details are redacted. Public reads have no separate terminal-state retention policy.
- **Recommended fix** Define an explicit public projection, gate precise fields by participation and use approved location data in public map views and discovery emails.
- **Acceptance criteria** Synthetic guest, other-account, participant and admin tests cover available and terminal listings. Participants can still arrange pickup while public and email responses respect the chosen policy.

## SEC-04 · Nearby recipients API returns exact stored coordinates

- **Severity** medium. **Verification** confirmed with a synthetic recipient point and normal donor API use.
- **Evidence** A donor-role request can retrieve active recipients' names, organizations and exact `profile.location`. The synthetic point was returned verbatim. The selected fields omit email and phone. The profile UI offers no matching location visibility preference. [Location update and nearby route](../../server/routes/users.js#L182-L240) · [Profile preferences](../../client/src/pages/Profile.js#L430-L485)
- **Root cause** The lookup joins identity and precise location without a recipient-specific visibility rule.
- **Reproduction** With disposable donor and recipient accounts, set a synthetic recipient point in the supported location endpoint and call nearby discovery for that area as the donor.
- **Expected** Donor discovery returns only the location precision recipients have agreed to share, limited to the stated business purpose.
- **Actual** Every active recipient with a matching stored point can appear with exact coordinates and identifying profile fields.
- **Recommended fix** Define opt-in and a coarse location or distance representation. Review API clients before changing the contract.
- **Acceptance criteria** Tests cover opted-out and opted-in fixtures, role separation, exact-point redaction and users without geocoded locations.

## SEC-05 · Browser scripts can read both session tokens

- **Severity** medium. **Verification** confirmed by source. No XSS was demonstrated.
- **Evidence** The client persists 15-minute access and seven-day refresh credentials in `localStorage`. HTTP requests and socket handshakes read them directly. React text rendering and a restrictive production script policy reduce exposure. [Token storage](../../client/src/context/AuthContext.js#L16-L48) · [JWT creation](../../server/routes/auth.js#L11-L16) · [Socket client](../../client/src/context/NotificationContext.js#L39-L58) · [CSP](../../server/index.js#L38-L47)
- **Root cause** Persistent JavaScript-readable credentials are part of the current browser authentication design.
- **Reproduction** Sign in with a disposable account and check storage key names and flags in browser developer tools. Keep token values out of logs and screenshots.
- **Expected** A long-lived refresh credential is inaccessible to page JavaScript, with an explicit CSRF and cross-origin policy for any cookie-based design.
- **Actual** Both keys are readable by scripts running on the application's origin. Offline tabs can retain the keys until session handling runs.
- **Recommended fix** Design a compatible migration to an HttpOnly, Secure refresh cookie, short-lived in-memory access token and CSRF controls suited to the deployment topology. Preserve refresh replay detection and socket reauthentication.
- **Acceptance criteria** Same-origin and explicitly supported cross-origin deployments pass sign-in, rotation, logout, CSRF and socket reconnection tests. Browser storage no longer contains a long-lived refresh credential.

## SEC-06 · Authentication responses disclose account status

- **Severity** medium. **Verification** confirmed by source. Timing impact was untested.
- **Evidence** Existing registration emails return 409. Login distinguishes deactivated accounts before password verification and skips bcrypt for an unknown user. A dedicated rate limiter is present. [Registration conflicts](../../server/routes/auth.js#L59-L65) · [Login branches](../../server/routes/auth.js#L125-L141) · [Authentication rate limit](../../server/index.js#L48-L52)
- **Root cause** Account existence and activation checks have distinct externally visible outcomes.
- **Reproduction** Review the login outcomes in the handler using three synthetic fixture states, active, inactive and absent. Use only a small number of normal test requests if validating responses.
- **Expected** Unauthenticated sign-in does not disclose activation or existence. Registration and recovery disclosure follow an explicit privacy policy.
- **Actual** Inactive accounts have a distinctive response even with an unverified password. Registration explicitly reports duplicate email.
- **Recommended fix** Unify outward login failures and consider consistent work for failed verification. Design privacy-preserving duplicate registration and recovery feedback with appropriate throttling.
- **Acceptance criteria** Negative fixture tests compare response status and body for inactive, absent and wrong-password states. Operator logs preserve the needed diagnostics without sensitive values.

## SEC-07 · Account verification, recovery and admin MFA are absent

- **Severity** medium. **Verification** confirmed by route inventory and source.
- **Evidence** Registration issues usable credentials immediately. The welcome mail has no verification challenge. `isVerified` defaults to false and is unused as an authentication condition. The auth router has no recovery or MFA flow. The bootstrap command only provisions administrators. [Registration](../../server/routes/auth.js#L68-L93) · [User schema](../../server/models/User.js#L72-L86) · [Welcome email](../../server/services/emailService.js#L25-L59) · [Admin bootstrap](../../scripts/create-admin.js#L32-L45)
- **Root cause** Account lifecycle covers sign-in and authenticated password change. Recovery and stronger identity checks have not been designed.
- **Reproduction** Trace registration, verification of an existing JWT, sign-in and profile settings. Check the auth route inventory for identity verification, anonymous password recovery and admin MFA endpoints.
- **Expected** An approved verification and recovery policy and stronger protection for accounts with moderation privileges.
- **Actual** An unverified email can be registered and used immediately. A user without the current password has no supported self-service recovery. Admin login uses the same single factor.
- **Recommended fix** Add time-limited, single-use identity challenges and administrative MFA, with migration and recovery policies for existing accounts.
- **Acceptance criteria** Mock-provider tests cover expiry, replay, rate limits and enumeration. Admin MFA and a documented recovery path work without changing existing role boundaries.

## SEC-08 · WebSocket origin and connection controls are incomplete

- **Severity** medium. **Verification** confirmed by configuration and Socket.IO documentation. Production proxy behavior was untested.
- **Evidence** The server configures Socket.IO CORS and authenticates JWTs, but has no explicit handshake origin policy or application connection quota. Express middleware is mounted on API paths. Socket.IO documents that browser CORS applies to HTTP long-polling and that `allowRequest` can restrict handshakes. [Socket setup and API limiters](../../server/index.js#L14-L52) · [Socket.IO CORS documentation](https://socket.io/docs/v4/handling-cors/)
- **Root cause** HTTP CORS is used as the origin configuration for both Socket.IO transports, and HTTP request quotas do not establish a socket connection policy.
- **Reproduction** Compare configured transport handling to Socket.IO's documented `cors` and `allowRequest` semantics. Inspect the reverse proxy policy separately when available.
- **Expected** Both transports follow an explicit origin and rate policy, including a documented rule for trusted clients with no Origin header.
- **Actual** JWT authorization and room assignment are present. The application layer has no explicit WebSocket origin check or connection budget.
- **Recommended fix** Add an audited handshake policy and bounded connection/upgrade controls with proxy configuration that preserves legitimate clients.
- **Acceptance criteria** Approved-origin and valid-token clients can connect. Origin, missing-token, expiry and quota tests pass separately for polling and WebSocket. Role and user room isolation remains intact.

## SEC-09 · Uploads lack verified asset ownership and lifecycle

- **Severity** medium. **Verification** confirmed by source. Capacity and decoder behavior were untested.
- **Evidence** A signed-in donor uploads a bounded image to public disk storage before publishing. The returned URL is unbound to uploader, draft or database asset. Listing create/edit accept a matching local URL or any HTTPS URL. The upload validator checks a signature prefix. UI removal and listing deletion have no corresponding file cleanup. [Upload route and image URL validation](../../server/routes/donations.js#L14-L41) · [Storage and validation](../../server/middleware/upload.js#L5-L23) · [Client remove action](../../client/src/pages/CreateDonation.js#L165-L191) · [Deletion](../../server/routes/donations.js#L167-L175)
- **Root cause** Upload storage and listing references are independent, with no asset record, retention rule or full image decode. Third-party image hosts are permitted by the current policy.
- **Reproduction** Review the lifecycle using a synthetic image in an isolated upload directory. Upload it, remove it from a draft and check whether the returned URL still serves it. Inspect how a listing links a returned URL.
- **Expected** Uploads have validated image contents, ownership, storage quotas and a cleanup policy. Third-party image use follows an explicit privacy policy.
- **Actual** A published or abandoned public file can outlive its listing. References are checked for URL shape. Third-party image loading can expose the viewer's network address to the image host.
- **Recommended fix** Use owned asset identifiers, validate actual image format and dimensions, and expire unreferenced files after a grace period. Decide whether external image URLs remain supported.
- **Acceptance criteria** Fixtures cover missing and cross-owner assets, malformed images, draft cleanup and shared references. Storage is bounded and older legitimate image URLs have a migration path.

## SEC-10 · Error logs may expose provider or personal details

- **Severity** medium. **Verification** suspected for sensitive field disclosure. Raw logging paths are confirmed by source.
- **Evidence** Several auth, admin and SMS handlers log entire errors. The geocoder logs the full provider error, and mailer paths log provider message strings. The shared server error handler usually logs only the error class. Actual production log payloads and access were not reviewed. [Authentication catches](../../server/routes/auth.js#L95-L101) · [Admin reminder catch](../../server/routes/admin.js#L315-L340) · [SMS handler](../../server/services/smsService.js#L17-L35) · [Geocoder catch](../../server/utils/geocoder.js#L29-L31) · [Shared handler](../../server/index.js#L85-L92)
- **Root cause** Failure handling has no consistent allowlist for fields emitted to logs across routes and providers.
- **Reproduction** Inspect the logs from a mocked provider failure containing a synthetic marker in the error object or response string. Use a mock and never a real credential.
- **Expected** Logs keep a correlation ID and an approved error category while omitting credentials, connection strings, provider request data and personal information.
- **Actual** Some handlers log unfiltered error objects or messages. The presence of sensitive fields in deployed logs is unverified.
- **Recommended fix** Use a structured allowlisted logger and scrub provider and persistence errors at the boundary. Review deployment log access.
- **Acceptance criteria** Fault-injection tests assert that synthetic sensitive values never reach ordinary logs or HTTP responses and that operators can still trace failures.

## Controls checked

| Area | Current evidence |
| --- | --- |
| JWT, hashing and sessions | Separate signing keys, explicit HS256 verification, bcrypt cost 12, hashed refresh tokens, unique JWT IDs and atomic rotation. The backend suite passed tests for refresh replay, logout, password change and deactivation. A legacy plaintext refresh token can rotate into a hash. Compare client edge cases in [AUD-14](01_PROJECT_AUDIT.md#aud-14--multi-tab-and-offline-session-state-diverges). |
| Authorization, ownership and IDOR | Server loads active users and roles. Donation edits/deletes, pickups, requests and inbox mutations include ownership checks. Tests cover wrong roles and non-owners. Location visibility in SEC-03 and SEC-04 concerns response fields and policy. |
| Input, injection and mass assignment | Global Mongo sanitization, scalar checks and escaped search regexes, bounded IDs and explicit write allowlists are present. The suite passed representative validation and mass-assignment checks. [AUD-02](01_PROJECT_AUDIT.md#aud-02--conflicting-allergen-declarations-are-accepted) and [AUD-10](01_PROJECT_AUDIT.md#aud-10--null-image-input-returns-a-server-error) record observed validation gaps. |
| XSS and CSRF | React renders text, emails escape HTML, and Helmet applies script/frame policies. Searches found no `dangerouslySetInnerHTML` in app code. Current auth uses explicit bearer headers and refresh bodies without browser-auth cookies. No general XSS or cookie-auth CSRF finding was established. |
| CORS and rate limits | Express uses a configured origin array. Production requires values prefixed with HTTPS. Dedicated authentication and upload limits plus a global API limiter are present. Current counters and socket rooms are in-memory. See SEC-08 and [AUD-11](01_PROJECT_AUDIT.md#aud-11--stateful-infrastructure-is-process-local). |
| Secrets and disclosure | The checkout's `.env` is ignored. Example files only and no production secret values were inspected. Docker excludes env files. This was a configuration review, not a repository-history secret scan or deployed secret inventory. |
