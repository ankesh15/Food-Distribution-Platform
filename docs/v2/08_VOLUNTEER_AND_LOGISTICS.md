# Phase 8 · Volunteer and delivery logistics

FoodShare supports an independent volunteer role and an optional courier workflow for claimed donations. Existing donors and recipients can continue with direct pickup. When a recipient requests delivery, the donation and task are linked so only one collection workflow can advance.

## Volunteer enrollment and recommendations

Volunteers register with the new `volunteer` role and complete ordinary email verification. They submit identity evidence using the private verification workflow introduced in Phase 7. An administrator reviews and approves that application. Profile writes cannot grant roles or approval. Reopening verification or disabling the account prevents new assignments and stops active handover and tracking operations.

Volunteers supply their transportation type, carrying capacity, storage capability, service city, approximate service center, service radius and up to 24 non-overlapping availability windows. Recommendations use availability overlap with the pickup window, carrying capacity, declared storage needs, and distance from the service center. Pounds and kilograms support conversion. Other units must match. An unmapped pickup can match by city and is labeled as such. Available tasks expose city-level information. Assigned participants see exact handover addresses during an operational assignment.

## Data and consistency

| Record | Purpose and constraints |
| --- | --- |
| `VolunteerProfile` | One logistics profile per volunteer, with private center coordinates and bounded UTC availability windows. Private identity evidence and approval remain in the separate verification profile. |
| `Delivery` | One task per donation through a unique donation index. A partial unique index on `activeFor` gives each volunteer one active assignment. Task lists use participant/time indexes. Available tasks use status and pickup deadline. |
| `DeliveryEvent` | Append-only lifecycle transitions with server timestamps, actor, assignment thread and optional reason. The worker records expiry as a system event. Volunteers see events for their current assignment thread. |
| `DeliveryDecline` | Unique per volunteer, task and assignment thread. A decline hides that round’s recommendation. Reopening makes the task eligible for new offers. |
| `DeliveryLocation` | One latest fix per task with a TTL index. Fixes become inaccessible after 90 seconds even before MongoDB runs TTL deletion. Ending an assignment or revoking consent deletes its latest fix. |
| `DeliveryMessage` | Persistent plain-text messages with sequence, sender, assignment thread and per-member unread flags. Indexes support sequence pagination and unread counts. |
| Existing records | `Donation.delivery` is the optional collection lock and task reference. An `Incident` can reference a failed delivery or reported message. `Notification` can link to the delivery. |

A MongoDB replica set or sharded cluster is required for delivery coordination writes. Task creation, assignment and handover update the delivery, the linked donation and associated events and in-app notifications as applicable in one transaction. Moving the donation through the existing direct endpoints uses the same donation document, so a competing delivery request and direct pickup cannot both succeed. On standalone MongoDB, new delivery writes return 503 and direct pickup remains available.

No existing record rewrite, role migration or destructive schema change is required. Startup initializes the new collections and indexes. Keep existing Phase 7 encryption settings. Restrict and encrypt database storage and backups that contain drop-off addresses and chat text. The application currently retains delivery events and chat history. Set the deployment’s retention and incident hold policy before using real data.

## Delivery lifecycle

| Operation | Transition | Authorized actor and conditions |
| --- | --- | --- |
| Request delivery | Claimed donation → available task | The claimant provides a drop-off address. Donation, donor and recipient must pass current food safety and eligibility checks. |
| Accept or decline | Available → assigned, or available remains unchanged | An approved volunteer whose preferences and availability match. Declines are private and scoped to that round. |
| Confirm pickup | Assigned → picked up | Current approved volunteer uses the donor’s code during the pickup window. The donation becomes picked up. |
| Mark in transit | Picked up → in transit | Current approved volunteer. The donation must still be eligible. |
| Confirm delivery | Picked up or in transit → delivered | Current approved volunteer uses the claimant’s code before the safe consumption deadline. The donation becomes completed. |
| Cancel | Available, assigned or failed before pickup → cancelled | Donor, claimant or administrator records a reason. The donation becomes eligible for direct pickup again if its original deadline and safety checks still allow it. |
| Reassign | Assigned, failed before pickup or cancelled → available | Donor, claimant or administrator records a reason and reopens the task for another volunteer. Previous access is revoked and chat starts a new thread. |
| Report failure | Assigned, picked up or in transit → failed | The assigned volunteer, donor, claimant or administrator records a reason. A post-pickup failure keeps the donation locked, opens a food safety incident and requires operator follow-up for the food already in custody. |
| Expiry | Available or active → failed | The scheduled worker records missed pickup or consumption deadlines and releases volunteer capacity. Request-time checks independently prevent handovers and tracking while expired or under a safety hold. |

Codes contain eight randomly generated digits. Pickup codes are issued to the donor and delivery codes to the claimant, with a ten-minute maximum lifetime capped by the relevant deadline. The database stores a keyed digest tied to the task, assignment thread and handover type. The proof is consumed in the same transaction as its handover. Five incorrect attempts lock the current code, and only the corresponding handover participant can replace it. The API also rate-limits issuance and actions. Raw codes are absent from task details, logs, sockets and notifications.

## Tracking, routing and communication

- Browser geolocation is opt-in for each active assignment. FoodShare uses the latest browser device reading and reports its age and accuracy. Device samples are claims from the device. Separate handover codes confirm physical pickup and receipt. A server-generated consent ID ties uploads to the authenticated device. Withdrawal clears the browser watcher, revokes consent and deletes the latest fix. The UI stops its watcher when its assignment is no longer operational. If the browser closes without contacting the server, the last fix still expires. HTTPS is required for hosted browser geolocation. [Geolocation watch and permissions](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/watchPosition)
- The map shows stored pickup and drop-off pins, and a sampled volunteer marker when authorized and fresh. `FOODSHARE_OSRM_URL` enables a real road route between stored pins for car and van tasks. The server uses the trusted HTTPS base, sends only the two handover pins, disables redirects, and bounds the response and timeout. The app displays the provider’s route and road distance without an ETA. When the existing Google geocoder is configured, it can resolve the claimant’s drop-off address if the claimant supplies no pin. The volunteer can also choose to open a stop in Google Maps. [OSRM HTTP route service](https://project-osrm.org/docs/v5.15.2/api/) · [Google Maps directions links](https://developers.google.com/maps/documentation/urls/get-started#directions-action)
- Donor, claimant and the current assigned volunteer can view their delivery conversation. They can post during an operational assignment and report another member’s message. Reports surface in the safety and moderation queue. An administrator can inspect the single reported message with an audit event and cannot open the entire conversation. Reporting accounts and reported users cannot act as the reviewing administrator for that message.
- Socket.IO remains push-only. The server sends delivery IDs to private user rooms and clients retrieve details through authenticated HTTP. Messages, codes and coordinates are absent from logistics socket payloads. Authorization is enforced upon every retrieval. Reassignment invalidates the old volunteer’s membership, including their message and tracking APIs. Existing multi-instance socket and rate-limit operational considerations still apply.

## API surface

The [OpenAPI specification](../api/openapi.yaml) contains schemas, response codes and examples. All routes require a bearer token.

| Route | Purpose |
| --- | --- |
| `GET/PUT /api/deliveries/volunteer/profile` | Read and update the caller’s availability and volunteer preferences |
| `GET /api/deliveries/recommendations` | Return matching tasks for an approved volunteer |
| `GET/POST /api/deliveries` | List scoped tasks or request delivery for the current claim |
| `GET /api/deliveries/{id}` | Read authorized task status, handover details and events |
| `POST /api/deliveries/{id}/actions/{action}` | Accept, decline, confirm pickup, record transit, deliver, fail, cancel or reassign |
| `POST /api/deliveries/{id}/proof/{kind}` | Issue a handover code to its authorized holder |
| `GET/PUT /api/deliveries/{id}/tracking`, `PUT .../tracking/consent`, `GET .../route` | Read and update the latest location, toggle device consent, and request an authorized road route |
| `GET/POST /api/deliveries/{id}/messages`, `POST .../messages/read`, `POST .../messages/{messageId}/report` | Read, send, acknowledge and report delivery messages |
| `GET /api/admin/incidents/{id}/reported-message` | Read the specific reported message as an authorized moderator |

## Deployment and manual verification

1. Set the staging URI to an isolated replica set and verify collection and index initialization. Rehearse authenticated account creation, volunteer approval and the first claim with disposable evidence. Review operating rules for volunteer approval, background screening where applicable and handover accountability.
2. Create donor, recipient, two volunteer and admin sessions. Check task visibility before approval and recommendation results across service areas. Accept with one volunteer, reassign before pickup, and confirm the former volunteer loses access.
3. Complete a delivery on HTTPS with a mobile browser. Check the two code holders, map and directions, location permission denial, successful consent, pause or terminal cleanup, and safe fallback when routes are unavailable. Verify the routing endpoint with its actual deployment credentials and approved data policy.
4. Mark a delivery failed after pickup and follow the resulting safety case. Verify disposal or escalation arrangements, chat reporting, and direct pickup after pre-pickup cancellation. Review retention, provider access, volunteer insurance and local transport and food handling procedures before production use.

For rollback, stop creating new deliveries and reconcile open tasks by cancelling eligible pre-pickup assignments or following incident procedures for collected food. Returning to a build that ignores the donation lock while these tasks remain open would let direct pickup bypass coordination.

## Files and verification

- Added the logistics domain under `server/domains/logistics/`, six models, shared logistics rules, backend integration tests and volunteer, detail, tracking and chat pages and tests under `client/src/pages/logistics/`.
- Updated auth role validation, volunteer verification, donation lifecycle and pickup lists, notifications, background maintenance and admin incident access. Updated navigation, dashboard and donation pages, API and deployment docs, and `.env.example`. Removed no files or dependencies.

| Command or check | Observed result |
| --- | --- |
| `env -i PATH="$PATH" CI=true npm run test:all` | **131 backend tests across 11 suites and 41 frontend tests across eight suites passed.** The backend used disposable standalone and replica-set MongoDB. Tests exercised conflicting acceptance, assignment capacity, direct-pickup contention, standalone compatibility, cancellation and reassignment, expired and replayed codes, unauthorized tracking, device consent, food safety holds, scoped chat and reports, and failed deliveries. The routing provider used a mocked HTTP response. |
| `env -i PATH="$PATH" CI=true npm run test:client` | **41 tests across eight suites passed** on the final frontend revision. Component tests exercised the volunteer board, code display, unread messages, location consent and watch cleanup, failure reporting and the direct-pickup guard. |
| `npm run lint`, `npm run typecheck`, `npm run check:server`, `npm run format:check`, `git diff --check` | Passed. |
| `env -i PATH="$PATH" CI=true npm run build` | Passed. Delivery pages load as separate route chunks. Vite still reports its existing main-bundle size warning. |
| `docker build -t foodshare:phase8-verification .` and offline container module smoke | Passed. The production modules and optional OSRM configuration loaded with synthetic secrets and networking disabled. |
| OpenAPI 3.1 validation with Python `yaml` and `jsonschema` | Schema, local references, operation IDs and logistics route coverage passed. |

The Node test runner emitted its existing `punycode` deprecation warning. Automated tests used synthetic accounts and coordinates. Hosted staging, physical mobile tracking and the live routing provider remain to be verified. The next phase should rehearse the logistics rollout in staging with volunteer and operator sign-off after authorization.
