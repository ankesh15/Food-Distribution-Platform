# Matching algorithms

Eligible matches use S = 100 Σ(wᵢ fᵢ) / Σwᵢ, rounded to two decimals. Default weights are distance 25, outbound travel 25, expiry 20, active demand 20 and fairness 10. Set FOODSHARE_MATCH_WEIGHTS to a JSON object with nonnegative known keys and positive total weight. Startup validates it.

Distance uses Haversine miles and f = clamp(1 − distance/radius). Travel uses provider seconds and f = clamp(1 − seconds/maximum). Expiry uses f = clamp(1 − remaining seconds/86400). Demand contributes 1, .65 or .3 for a linked high, medium or low urgency request. No linked request contributes zero. Fairness is 1/(1+c), where c is the caller’s recorded claims in the previous 30 days. This is a preference for fewer allocations, evaluated only after hard eligibility, and is not a guaranteed quota. Ties use earlier expiry, then ascending donation ID.

Before ranking, require available unreserved food, active verified donor account, current donor/recipient eligibility, declared receiving and storage compatibility, known allergens when restricted, matching units and sufficient capacity. Both directed road journeys must exist. Arrival plus handling must precede pickup close. Return with food must precede the declared consumption deadline and linked request expiry. Travel is a provider estimate without live traffic.

Candidate reads cap at 21 and score the first 20 by expiry. Results disclose truncation. Route caching caps at 128 directed entries for 60 seconds and eight concurrent provider calls, without persistence. Sorting is O(k log k) and memory O(k), where k ≤ 20. External routing dominates latency. Cache lookup is O(1).

The one-active-assignment delivery model permits pickup followed by drop-off. Multi-donation batching needs a changed assignment/capacity model and is deferred. Nearest-neighbor, 2-opt and OR-Tools would add no useful alternative ordering for the current two-stop task. Partial donation fulfillment is deferred because it requires atomic quantity reservations.

Donor allocation suggestions compare consenting verified organizations through the same eligibility and score function. Suggestions never reserve food. Existing single-winner claims remain the reservation boundary. Volunteer road feasibility and coarse map queries reuse their existing domain boundaries. A fixture explain run used the existing geospatial index, examining one document and two keys for one result. No extra geospatial index was added.
