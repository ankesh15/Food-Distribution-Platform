# Matching engine

Implemented in server/domains/matching/{routes,service,scoring}.js. MatchingPreferences stores each recipient's collection point, capacity, restrictions and road calculation consent. Owner comes from the access token. Organization requirements remain additional server checks.

GET/PUT /api/matching/preferences reads/saves caller requirements. GET /api/matching accepts an optional requestId belonging to the caller. POST /api/matching/:id/claim recalculates eligibility then uses the existing atomic donation reservation. Existing manual claims remain available.

Responses contain scores, reasons, straight-line miles, provider travel seconds and coarse pickup area. They omit exact pickup addresses. A trusted configured road provider receives precise endpoints only after recipient consent. Matching failure excludes unchecked candidates. See 09_ALGORITHMS.md for the formula and bounded shortlist limitations.

Optional request structuredQuantity and expiresAt fields are additive. FulfilledAt records new fulfillment actions. Legacy free-text quantities remain readable and are not parsed into invented measurements.

The request form captures optional measured quantity, unit, declared people served, dietary restrictions, storage, excluded allergens, expiry and preferred start/end times. These additional restrictions are enforced during ranking and again at claim. Legacy requests keep their original free-text quantity.

GET /api/matching/allocations/:id is donor/admin-only, requires ownership for donors and returns at most five consenting verified organization candidates. It never assigns on their behalf. Recommendation receipts deduplicate a recipient/listing/preference/request revision tuple. A successful claim stores its receipt reference in the same donation update, so analytics can correlate actual reservations without interpreting a button click as success.

Viewport and distance queries use the existing 2dsphere index as an expanded-radius prefilter, then apply coarse-point predicates before results are counted or sorted. The 5-mile expansion covers worst-case rounding displacement. Public ranking never uses exact point order. Unsupported antimeridian-crossing viewports are rejected. Maps cluster the loaded bounded set on a zoom-dependent grid, offer an explicit search-area action and retain list links as an alternative.
