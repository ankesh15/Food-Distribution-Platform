# Explainable collection matching

The matching page helps recipients find food that fits their receiving requirements and an estimated car round trip. The server filters incompatible listings before scoring. Road estimates come from the configured provider.

```mermaid
flowchart LR
  UI[Recommendations page] --> P[Private receiving preferences]
  UI --> API[Authenticated matching API]
  API --> D[(Available donation shortlist)]
  API --> S[Food safety and organization rules]
  API --> R[Directed OSRM road estimates]
  API --> E[Window feasibility and weighted score]
  E --> UI
  UI --> C[Revalidate and atomically claim]
```

Routes are in server/domains/matching/routes.js. The service owns candidate filtering and private projections. scoring.js implements the formula and deterministic ties. routing.js owns provider access, cache and response validation. MatchingPreferences belongs to one User. FoodRequest can optionally supply a category, measured quantity and expiry. Donation remains the only reservation authority.

Example private preferences contain origin [73.85,18.52], radiusMiles 10, maxTravelMinutes 30, handlingMinutes 5, capacity {amount:4,unit:"servings"}, storage ["refrigerated"], categories ["prepared"], excludedAllergens ["nuts"], vegetarianOnly true, and routeConsent true. Send them to PUT /api/matching/preferences with a bearer token. GET /api/matching returns only a coarse location and score reasons. Never place bearer tokens into a URL.

The pure evaluation entry point is `evaluate(donation, preferences, outboundSeconds, demand, now, weights)`. Explicit now and weights make test fixtures reproducible. The runtime shortlist is bounded to 20, and sorting costs O(k log k). A 10,000-record pure benchmark measures scoring only and excludes database and provider latency.

## Interview questions

1. What does the engine optimize? It ranks eligible collection options by distance, travel time, expiry, linked demand and recent-allocation fairness.
2. Why deterministic scoring? Each result can explain its factors without requiring historical training data.
3. What is the score range? Normalized factors and nonnegative weights produce a score between zero and 100.
4. How are ties resolved? Earlier expiry, then ascending donation ID.
5. How are allergens treated? Restricted recipients require known declarations without an excluded allergen.
6. What does an empty allergen list mean? Unknown information.
7. Does ranking replace claiming? The existing atomic donation reservation performs the claim.
8. How does it reject stale results? Listing revision and private requirements are checked again before the reservation.
9. Why two road requests? Road direction can change distance and duration.
10. How is pickup feasibility calculated? Estimated arrival waits for pickup opening, adds handling, and must finish before the closing time.
11. What protects the consumption deadline? Estimated return must finish before the declared deadline.
12. What happens on provider failure? Unchecked candidates are excluded and the UI explains availability.
13. How is route traffic limited? A bounded per-user endpoint, concurrency cap, response size limit, timeout, shortlist and cache.
14. What is cached? Directed provider results, in process, for 60 seconds.
15. Does the cache persist personal positions? It has no disk persistence, but its in-memory endpoint keys contain coordinates.
16. What location does a match return? The existing coarse public area.
17. Can users match another recipient's request? The query requires the current account as recipient.
18. How do legacy requests behave? Free text remains readable and no measurements are invented from it.
19. Why defer batch delivery? The current database enforces one active assignment per volunteer.
20. What tests provide evidence? matching.test.js covers constraints, provider behavior, privacy, stale claims and ranking performance, and logistics.test.js checks route integration and courier workflows.

Allocation suggestions now compare opted-in verified organizations using the same constraints. Fairness uses 1/(1+recent recorded allocations). Volunteer ranking checks arrival plus carrying route against availability and deadlines. Public nearby queries use a conservative exact-index prefilter followed by coarse distance/viewport predicates; markers cluster on a zoom-dependent grid. The measured geo fixture examined one document and two keys for one result. Multi-donation batching and partial fulfillment remain deferred because custody and quantity reservations do not support them.

## Request/response example

For an authenticated recipient with valid saved preferences and no configured routing host, `GET /api/matching` returns this honest configuration state (illustrative excerpt matching the implementation):

```json
{"recommendations":[],"unavailable":"routing-not-configured","truncated":false}
```

Scoring code uses `fairness: 1 / (1 + (preferences.recentAllocations || 0))`. It is a bounded ranking preference, not a guaranteed allocation quota. The reservation still belongs to Donation; a matching receipt never owns food.
