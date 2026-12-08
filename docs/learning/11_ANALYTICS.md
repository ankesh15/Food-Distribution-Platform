# Analytics and baseline forecasting explained

The problem is useful reporting without fabricated impact numbers or unauthorized cross-account access. Each report starts with server identity, validated dates and a role scope. MongoDB computes current outcomes for the selected creation cohort. Original units remain separate. The existing worker also reconciles sanitized source facts into a deduplicated operational history.

```mermaid
flowchart LR
  Identity[Authenticated account] --> Scope[Scope + UTC date validation]
  Scope --> Aggregate[Source aggregations]
  Aggregate --> View[Tables / bars / formula-safe CSV]
  Aggregate --> Series[Complete daily source series]
  Series --> Gate[Sufficiency gate]
  Gate --> Baseline[Chronological baseline evaluation]
  Gate --> Missing[Insufficient history message]
  Source[Transactional changes] --> Ledger[Deterministic facts]
  Worker[Bounded replay] --> Ledger
```

Files: server/domains/analytics contains input, service, export, routes, events, predictions and forecast modules. DomainEvent and AnalyticsCursor implement retained facts/checkpoints. The Analytics page renders the response. The read-only inspector reports data quality; evaluate-forecasts.js is an explicitly synthetic experiment. Existing Donation, FoodRequest, Delivery/DeliveryEvent, Recommendation, Organization, BackgroundJob and Incident remain authoritative.

Actual formula example:

```js
const rate = (numerator, denominator) => denominator
  ? Math.round(numerator / denominator * 10000) / 100 : null;
```

Request example: GET /api/analytics/summary?from=2026-11-01&to=2026-11-29&interval=week. The authenticated donor receives their scope, UTC period, source-backed states/trends/quantities and definitions; never another donor's private data. A guest receives 401. The event API requires admin and excludes source IDs. CSV quotes every cell and neutralizes leading formula characters.

Database relationships: Donation donor/claimant scope the food cohort. Delivery links one Donation and stores donor/recipient/volunteer references. Recommendation receipt ID is linked only by the winning claim. DomainEvent keys combine source ID, kind and optional generation, so worker retries do not duplicate facts. Source IDs are not exposed in event history.

Aggregation scans matching records with indexed scope/date prefixes and bounded outputs; the fixture proves the global date index benefit. It is O(m) in matching source rows, with additional bounded grouping/lookup cost. Replay reads at most 500 documents per stream, so each batch is O(batch size) with a fixed number of facts per source. Forecast evaluation is O(n) for three fixed baselines, O(n) memory, n≤366. Export is bounded to 1,500 rows.

Trade-offs: source aggregates remain current even if the worker is off, but creation-cohort outcomes change over time and are not historical snapshots. A retained fact feed cannot reconstruct unknown legacy timestamps or deleted evidence. Replica sets provide cross-document transactions; standalone consistency is weaker. No warehouse, external inference service or unsafe serialized model artifact was justified. Richer classifiers/risk models remain deferred without audited labels/history.

Tests cover units, date boundaries, ownership, empty data, effective expiry, actual winning receipt, formula injection, concurrent duplicate facts, worker write failure/retry, transaction rollback, sufficient/insufficient forecasts and chronological leakage. The seeded synthetic experiment reports real experiment errors, never production accuracy.

## Twenty interview questions and answers

1. **What is a creation cohort?** Records created in selected UTC dates, evaluated using their current outcomes.
2. **Why return null for an empty rate?** There is no valid denominator; zero would imply a measured result.
3. **How are quantities combined?** Only within the same stored unit; no kilogram/serving conversion is invented.
4. **Does a serving equal a person fed?** No. It is a donor-declared quantity.
5. **How is account isolation enforced?** The server derives donor, claimant or volunteer predicates from the authenticated user.
6. **How is organization membership represented?** Current organizations have one owner; their owner account is the access boundary.
7. **What prevents a userId override?** Unknown query keys are rejected and no owner selector is accepted.
8. **How is date work bounded?** Strict real UTC dates, maximum 366 days, five-second aggregation limits and account rate limits.
9. **Why reuse the source collections?** They remain authoritative even when event processing is delayed.
10. **What makes event writes idempotent?** Deterministic primary keys and setOnInsert upserts.
11. **What happens if replay fails halfway?** The cursor stays before that batch; retry repeats it without duplicate facts.
12. **What protects transactional changes?** The domain mutation and corresponding fact share the existing replica-set transaction.
13. **Can standalone MongoDB offer the same guarantee?** No; timestamped source reconciliation repairs surviving evidence but cannot reconstruct everything.
14. **How is a recommendation accepted?** The actual winning donation claim references its receipt and recipient.
15. **What does provider accepted mean?** The email/SMS provider accepted a submission, not that a user received or read it.
16. **How is CSV injection prevented?** Quote/escape cells and prefix formula-leading content with an apostrophe.
17. **Why baseline models first?** They are explainable, measurable and require no extra service or untrusted model artifact.
18. **How is future leakage prevented?** Time splits are chronological, model choice uses validation only and each prediction uses earlier observations.
19. **What does the uncertainty band mean?** Empirical holdout absolute error, explicitly not a calibrated seven-day confidence interval.
20. **Why defer text classification and failure prediction?** No reviewed labeled corpus or representative historical predictive feature snapshots were available.

## Request/response example

For an empty authorized source cohort, the summary includes `donations: {states: {}, total: 0, completionRate: null, ...}` and no measured travel total. The forecast endpoint instead returns `status: "insufficient-data"`, `experimental: false`, coverage and a reason, without predictions. These are partial contract examples from controlled empty fixtures; synthetic evaluation results never populate the operational response.
