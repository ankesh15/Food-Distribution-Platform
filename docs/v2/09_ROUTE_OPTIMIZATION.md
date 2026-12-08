# Road routing

server/domains/matching/routing.js provides bounded, directed OSRM requests, one retry on a transient read failure, a three-second timeout per attempt, an eight-call concurrency cap and 128-entry in-memory 60-second cache. Responses are limited to 256 KiB and validate distance, duration and geometry. Configuration accepts an operator-controlled HTTPS URL without embedded credentials or redirects.

Existing participant-only delivery routing reuses the service and returns durationSeconds. Matching obtains two independent directed journeys. It sends no raw address strings or live volunteer fixes. Confirm the chosen host's contractual usage and retention policy before rollout. No public demo host is configured automatically.

Official route contract reviewed at https://project-osrm.org/docs/v26.6.1/http.html. OSM tile attribution and usage requirements remain applicable at https://operations.osmfoundation.org/policies/tiles/.

Multi-donation optimization is deferred while one active assignment is supported. No route or arrival time is fabricated when the provider is unavailable.

GET /api/deliveries/:id/plan validates an active participant's remaining handovers against the current food deadline. It reports provider distance and duration, assumed five-minute handling per remaining stop, and an unavailable or infeasible state. In the current one-active-task model, pickup then drop-off is the only legal two-stop ordering. Nearest-neighbor or 2-opt would produce no alternative feasible ordering, so they were evaluated and not added. Independent multi-stop vehicle routing and quantity splitting remain deferred model extensions, as permitted by the request’s compatibility condition.

Tile images explicitly use Leaflet 1.9.4 referrerPolicy=origin so the provider receives the application origin while global no-referrer and private page-path protection remain. Official option reference: https://leafletjs.com/reference-1.9.4.html#tilelayer-referrerpolicy . The browser verifier blocks network tile requests and checks the rendered image option; live service delivery remains a staging check.
