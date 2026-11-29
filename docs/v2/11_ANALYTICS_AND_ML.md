# Phase 11 analytics and baseline forecasting

29 November 2026. Source-backed analytics, sanitized event processing, protected exports and gated baseline forecasting are implemented. Conditional richer ML is deferred explicitly after feasibility review; it is not represented as a delivered AI feature.

## Implemented behavior

- Role-scoped donation, request, delivery, matching and administrator operational summaries, UTC range/group/category/unit filters and preceding-period listing comparison.
- Original-unit food totals, declared servings, ordered-time averages, current outcome rates, measured outstanding demand with a separate unknown-quantity bucket, private receipt-based matching outcomes and limited allocation fairness.
- Donor, recipient/owned organization, volunteer and administrator impact views using accessible data tables with bars, clear empty/unavailable states, scoped CSV and administrator sanitized event history.
- Deterministic retained domain facts, transactional integration for important existing mutations and bounded retry-safe source reconciliation through the existing queue.
- Baseline demand/surplus assessment, strict sufficient-history gates, chronology-preserving train/validation/test, MAE/RMSE and honestly labeled uncertainty. Synthetic experiment is isolated from operational data.
- Read-only isolated data-quality inspection, measured reporting index and regression coverage for accuracy, isolation, replay failure, exports, dates and model behavior.

## Files and decisions

Created: server/domains/analytics/{input,service,export,routes,events,predictions,forecast}.js; server/models/{DomainEvent,AnalyticsCursor}.js; server/test/{analytics,pwa}.test.js; client/src/pages/Analytics.test.jsx; scripts/{inspect-analytics,evaluate-forecasts}.js; seven Phase 11 reports and docs/learning/11_ANALYTICS.md. Replaced the existing Analytics page with the integrated reports. Modified existing donation/request/logistics transaction paths, Donation/Recommendation/BackgroundJob models, matching receipt metadata, worker/handlers, application mounting, OpenAPI, README, database/architecture/deployment documentation and progress reports. No files removed. No Phase 11 package added.

The current one-owner organization model defines access scope; multi-member access was not invented. Live metrics read authoritative sources rather than a lagging event copy. No warehouse, Python inference server or model-loading format is added. Recorded GPS distance, people-fed estimates and receiving-capacity turnover remain unavailable without trustworthy measurements. Classifiers and failure predictors remain deferred without reviewed historical labels/features.

## Security, migration and configuration

Bearer authentication, explicit role allowlists and server-derived predicates prevent arbitrary cross-account reports. Known query keys only; real dates; 366-day windows; five-second aggregation limits; 12 reports/minute/account; aggregate export cap 1,500 rows; no-store responses. CSV cells are escaped and formula-leading strings neutralized. Event endpoints omit source identifiers and all private document contents. Baselines accept only internal numeric series, not executable artifacts or user-supplied datasets.

Additive collections/indexes and optional fields require normal initialization; no data rewrite was executed. New cancellation time is recorded on future actions. Older receipt donor/unit metadata and missing legacy dates remain unknown. No new secrets or infrastructure services are required. Existing replica set, worker health, approved routing, production SMTP/MFA/evidence encryption and HTTPS still apply. See 11_DATA_ENGINEERING.md for backups, safe rollout, replay, retention and non-destructive rollback.

## Evidence and remaining work

The focused analytics suite verified real MongoDB aggregation, ownership, UTC boundaries, unit separation, winning receipt linkage, CSV safety, concurrent deduplication, failed replay, transaction rollback and forecast gating/evaluation. A 2,000-row explain fixture returned 10 rows using 10 keys/documents versus 2,000 natural-scan documents. The combined matching→courier→coded delivery→inbox→analytics workflow and direct pickup were executed. Final full suite, browser, build, Docker and audit results are recorded in 09_10_11_TEST_REPORT.md.

Synthetic model experiment: seasonal-naive-7 selected; holdout MAE 1.476190 and RMSE 1.812654 on the documented seeded fixture only. Production history was not accessed and no real-world accuracy claim is made. Operator staging, real providers, physical device geolocation, manual assistive-device review, backup restoration and sustained workload remain deployment gates.

Manual verification: compare known donor/recipient/volunteer/admin fixtures against date-filtered reports and CSV; attempt a different user selector; replay a failed analytics job; compare worker-down expiry with effective expired state; inspect unknown quantities; verify empty forecasts stay unavailable and adequate authorized history produces labeled estimates. Recommended next phase: Phase 12 readiness planning after authorization and resolution of the staging gates. No Phase 12–14 implementation or deployment was started.
