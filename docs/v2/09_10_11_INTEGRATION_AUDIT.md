# Combined integration and independent source review

29 November 2026. Reviewed the actual working tree carried forward from the Phase 9 checkpoint, not just prior completion reports. Baseline commit ffe6eb1 remains unchanged; current changes are local. Existing phases' security, role/session, food-safety and direct-pickup controls were retained. Earlier incomplete-checkpoint entries are historical and superseded by the completion entries.

## Confirmed findings resolved during this implementation

| ID / severity | Evidence and root cause | Reproduction, expected/actual and resolution | Verification |
| --- | --- | --- | --- |
| INT-901 / high | server/domains/matching/routes.js: allocation was accidentally behind both donor and recipient middleware during implementation. | Donor owner GET allocations returned 403 instead of authorized suggestions. Auth now applies first, donor allocation before recipient-only routes. Donor-owner/nonowner regressions verify the boundary. | Confirmed, fixed and tested. |
| INT-902 / medium | server/domains/donations/repository.js and utils/locationPrivacy.js: coarse-only distance predicates could not benefit from the exact geospatial index. | Nearby discovery required a coarse predicate scan. Added conservative exact-index prefilter and retained the coarse final predicate, count/order and public serialization. The fixture uses the existing index without exposing exact distance/order. | Confirmed measured improvement: 1 document/2 keys for 1 result. |
| INT-1001 / medium | Dashboard action, listing metadata, disabled profile helper and map prose link styles had insufficient distinction/contrast. | axe identified failures at phone/desktop widths; users should read and distinguish controls. Corrected concrete colors and helper/inline-link styles, keeping rules enabled. | Confirmed fixed by repeated real-browser scans. |
| INT-1002 / medium | client/src/pages/Analytics.jsx: new narrow tables scrolled without focusable content. | Keyboard users could not focus horizontal data regions. Added labeled focusable regions, preserving table semantics and numeric alternatives. | Confirmed fixed; final 72 screen/viewport scans have no reported violations. |
| INT-1003 / medium | Navbar and Donations filter styles: visible controls extended beyond 320px despite clipped document overflow. | Real-browser control bounds caught the menu and status filter; narrower gutters and responsive filter/form stacking preserve 44px actions. | Confirmed fixed, verified by control-bound regression. |
| INT-1004 / low | Global no-referrer policy conflicted with standard tile provider identification. | Tile images now explicitly use origin-only referrer policy; global no-referrer and private path protection stay unchanged. No external tiles are cached. | Confirmed by official Leaflet/OSMF documentation and actual image-property browser check. |
| INT-1101 / medium | server/domains/analytics/service.js: an early implementation joined stored outcome status rather than effective expiry. | A matched claim with elapsed deadline and stopped worker could be reported unexpired. Lookup now uses shared statusExpression, with a regression aging a real linked receipt's donation. | Confirmed fixed and tested. |
| INT-1102 / medium | Earlier reporting architecture had only account donation totals and no reliable recommendation outcome/event foundation. | Request/unit/export/volunteer/operational reporting was absent. Added server scopes, bounded facets, winning receipt joins, deterministic facts and gated baselines. | Implemented and verified by isolated database, browser and regression suites. |

Finding locations refer to current named modules; line numbers can change during final documentation edits. No additional vulnerability was invented from a hypothetical attack. Test-harness failures included a fixture using an unsupported unit, the wrong task-response property, a shared fixture exhausting its booking limit, offline emulation not affecting the worker, and Chrome profile cleanup racing process exit. These were corrected in the test infrastructure; security controls were not relaxed. Offline verification now actually stops the isolated HTTPS server, and Chrome cleanup waits/retries.

## Executed integrated workflow

The logistics regression creates an eligible donation through its API, sets receiving preferences, obtains a real service recommendation with a mocked road provider, claims through the matching API, creates a delivery, obtains volunteer suggestions, accepts atomically, checks legal pickup/drop-off plan, enables device-bound tracking, publishes a controlled fix, redeems donor pickup and recipient delivery codes, and confirms delivery/donation completion. It checks persisted notifications, sanitized completion facts and updated donor/recipient/volunteer/admin analytics. A separate claim is picked up and completed directly. Existing concurrency, expired codes, invalid transitions, location/chat authorization, session/CSRF/upload/security and provider-failure suites also run.

The browser uses the production build and actual isolated backend, with no mocked screens. It checks authentication/cookies, Socket.IO delivery, two-tab restore/revocation, role-specific pages, responsive width, accessibility, maps with synthetic stored coordinates and unavailable external tiles, plus static offline fallback. Physical movement, real mail/SMS and the approved hosted routing provider remain untested.

## Architecture, integrity and security review

- MERN modular monolith retained. Literal local require scan: 119 backend JavaScript files, 500 edges, no detected cycles. Computed module resolution is outside that scan.
- Reservation and one-active-assignment constraints retained. Food deadlines remain synchronous even with the worker stopped. Private preference/demand revisions are rechecked at claim.
- Account identity supplies scopes; no arbitrary user/org report selector. CSV is aggregate-only and formula-safe. Event history omits source identifiers/private contents.
- No API, image, private HTML or location data is stored in the public offline cache. No offline action is represented as successful.
- New schemas are additive. No production database or destructive migration was executed. Transaction/replay/retention limitations are documented.
- Full dependency audits: no runtime findings; backend development tree has 18 moderate entries through Jest/glob/minimatch. npm offers a major Jest downgrade, so no blind force operation was performed.

## Remaining deployment gates

Hosted TLS/proxy/cookie settings, approved SMTP/SMS/routing and consent behavior, backup restoration, replica-set operational rehearsal, queue failure alerting, physical device geolocation and manual assistive-technology review need staging. Multi-instance adapters, shared limits/storage and sustained load remain earlier documented scaling requirements. Current live-data forecast suitability is unknown until authorized real history meets the quality gates. Richer ML, multi-donation batching, partial quantity fulfillment, dark theme and push are explicit deferrals, not hidden incomplete buttons.

See the test report and implementation summary for final counts, command results and capability status. No Phase 12 implementation, commit, push or deployment occurred.

## Verified current code anchors

| Finding | Current implementation anchor |
| --- | --- |
| INT-901 | server/domains/matching/routes.js:12 |
| INT-902 | server/domains/donations/repository.js:25 |
| INT-1002 | client/src/pages/Analytics.jsx:12 |
| INT-1003 | client/src/components/Navbar.jsx:20 and client/src/pages/Donations.jsx filter form |
| INT-1004 | client/src/pages/MapPage.jsx:94 and client/src/pages/logistics/DeliveryTracking.jsx:38 |
| INT-1101 | server/domains/analytics/service.js:62 |
