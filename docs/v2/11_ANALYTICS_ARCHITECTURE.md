# Analytics architecture

29 November 2026. A modular monolith using the existing Express, MongoDB/Mongoose, worker and React stack. No warehouse, Python service or external inference provider was justified.

```mermaid
flowchart LR
  UI[Role workspace] --> API[Authenticated analytics routes]
  API --> Scope[Server-owned account scope and bounded UTC filters]
  Scope --> Sources[Donation / Request / Delivery / Recommendation / Operations]
  Sources --> Facets[MongoDB aggregation facets]
  Facets --> Reports[Accessible tables and bars / CSV / baselines]
  Changes[Transactional domain changes] --> Facts[Sanitized deterministic domain facts]
  Sources --> Replay[Leased reconciliation worker]
  Replay --> Facts
  Facts --> History[Administrator event history]
```

`server/domains/analytics/input.js` validates only known query keys, real calendar dates, supported categories/units, day/week/month and at most 366 inclusive days ending today or earlier. `service.js` owns role scope, aggregation and formulas. `export.js` owns spreadsheet-safe serialization. `events.js` owns deduplication/replay. `forecast.js` is a pure deterministic baseline pipeline; `predictions.js` obtains only authenticated source series. `routes.js` applies bearer authentication and account-level 12/minute report limits. All analytical API responses use no-store.

Donors see their donated listings, delivery tasks, committed requests and owned receipt recommendations. Recipients see their claims, requests, deliveries and receipts. Volunteers see their current/final assigned delivery tasks and acceptance events. Administrators see platform aggregates and sanitized event history. An organization has one owner in the current data model; owner scope is its member boundary. There is no arbitrary organization/user ID selector and no self-declared member access. Geographic summaries are administrator-only declared public areas, never GPS points or addresses.

Aggregation reads authoritative source records, so worker downtime cannot make live state totals depend on delayed event ingestion. Time-series charts are creation cohorts with current outcomes; they do not falsely reconstruct historical snapshots. Matching receipt retention is 90 days, jobs 30 days, operational facts 400 days. Historical deletion/import limits are explicit. Multi-document domain/fact writes use the existing transaction boundary on replica sets, with bounded reconciliation of surviving source evidence on standalone deployments.

API: GET `/api/analytics/summary`, `/export`, `/forecast/:kind`, `/events` (admin). Full filters, schemas, authorization and failures are in docs/api/openapi.yaml. Example: `/api/analytics/summary?from=2026-11-01&to=2026-11-29&interval=week&unit=servings`. A request with `userId`, a malformed date or a range above 366 days receives 400. A guest receives 401 and a donor reading `/events` receives 403.

A reproducible 2,000-row fixture justified Donation's `analytics_creation` createdAt/_id index: 10 results, 10 keys and 10 documents examined compared with 2,000 documents for a natural scan. Existing role/date/request/receipt and delivery indexes are retained; no indexes were removed blindly. Queries have five-second server limits. Pre-aggregation is deferred until real workload measurements warrant its complexity; analytics currently joins receipts through the donation primary key and projects minimal fields.
