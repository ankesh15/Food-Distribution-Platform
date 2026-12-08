# Data engineering and operational facts

New DomainEvent has a deterministic string primary key, allowlisted kind, source ObjectId, UTC occurrence time, optional category/unit/amount and occurrence+400-day TTL. No user identifiers, contact data, messages, code, raw token or precise location is copied into payloads. Source IDs stay internal; event API projections omit them. AnalyticsCursor stores one ObjectId checkpoint per source stream. Date ordering index supports the bounded admin history. Existing model startup initializes both collections.

Donation create/claim/pickup/complete/cancel, request creation/fulfillment and supported delivery state events write facts within their existing transaction where one exists. Donation cancellation gains an explicit cancelledAt; no timestamp is inferred from unrelated updatedAt. The donation reservation metadata links recommendation acceptance in the same atomic update. Background expiry already records expiredAt. Missing legacy timestamps remain missing.

A new `analytics-maintenance` job runs every five minutes using the existing leased durable queue. Each source stream reads at most 500 IDs, in ID order, projects only required fields, validates facts and upserts using deterministic source keys. It advances the cursor **after the whole batch succeeds**. On failure, retry repeats the batch without counting duplicates. After a scan reaches its end it starts a new cycle, capturing updates to older IDs. Replay uses existing 5-attempt exponential backoff, leases, failed-job health and graceful worker shutdown. No Redis/Kafka dependency was added.

The periodic scan also reconstructs known request, receipt, organization review and persisted-inbox facts. Provider terminal jobs are bounded to the latest 500 retained records per reconciliation; this event feed is observational and must not be used as a complete provider-accounting ledger at larger volume. Job aggregates read the authoritative retained job collection. Provider completion is accurately named accepted, not delivered. Rejection events are not inferred. DeliveryEvent already preserves the authorized actor/thread; the extra sanitized event is for cross-domain history, not a second custody authority.

Replica-set transactions roll back both domain and fact on failure. Standalone MongoDB cannot offer cross-collection atomicity; reconciliation repairs surviving timestamped source evidence. Deleting a record while the worker is down cannot reconstruct facts absent from the source; donation deletion explicitly records known facts before deletion, transactionally where supported. Strong delivery workflows already require a replica set. Important hosted deployments should use that configuration.

## Data quality and reprocessing

`NODE_ENV=development MONGODB_URI=<isolated-loopback-uri> node scripts/inspect-analytics.js` performs read-only counts, timestamp coverage and missing-measurement checks. It refuses non-local URIs and production mode, reads no dotenv and prints no raw records or URI. No apply mode exists. Tests confirm source records remain unchanged.

For reconciliation, use the scheduled worker or call the handler against an explicitly isolated restore. A completed cycle repeats automatically; no production cursor reset, delete or backfill is required. Missing source facts older than 400 days are deliberately not resurrected. Retention is currently a code policy; change it only with privacy review and an additive migration plan.

## Migration and rollback

Changes are additive: DomainEvent, AnalyticsCursor, optional cancelledAt and receipt donor/unit metadata, plus the measured Donation date index. No legacy rewrite or production operation was executed. Back up the MongoDB database and private upload/evidence volumes before rollout, restore and rehearse in isolation, initialize indexes under an operator-reviewed maintenance window, then compare metrics to known source fixtures. Do not fill historical missing timestamps or infer accepted matches. Old receipts lack donor/unit metadata and are excluded from those filters until they age out.

Rollback deploys the prior application and disables the new worker with the existing worker configuration if necessary. Leave additive collections and fields in place; deleting them or removing indexes requires a separately reviewed operator action. Preserve audit records and backups. No destructive rollback script is provided.
