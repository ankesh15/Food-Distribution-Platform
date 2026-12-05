# FoodShare Phase 5 database design

28 November 2026. MongoDB and Mongoose remain the application data layer. This phase uses additive indexes, tightened validation on new writes, and database transactions for workflows that also write durable inbox events.

## Schema review

| Collection | Integrity and access rules | Phase 5 outcome |
| --- | --- | --- |
| Users | Unique normalized email, hashed password, role and active/verified state, optional profile locations and organization label. Session version is the immediate account-wide revoke boundary. | Retained credential projections and existing email, token and geospatial indexes. Nearby recipient reads still require opt-in and use coarse location. Organizations currently have no independent collection or verification workflow. |
| Donations | Required donor, description, quantity, dates and address. GeoJSON is longitude then latitude. `[0, 0]` is the existing unmapped sentinel. | Status is required with the existing available default. Complete-document validation requires a claimant for claimed, picked-up and completed states. Five images, ten tags and 40 characters per tag are now enforced at the schema level. Date and allergen rules still apply. Archive reads remain compatible with legacy states. |
| Food requests | Required recipient, title, quantity and collection location. Participant references authorize mutations. | Status is required with the existing open default. Mutations apply schema validators and compare actor and source state atomically. The global feed uses an indexed, deterministic sort and separates public from participant contact projections. |
| Notifications | Inbox records belong to a user. Donation and request references are optional. The 90-day TTL still governs retention. | Added an ordered inbox index. Claim, collection, request and moderation mutations can persist inbox records in the same transaction. Unread counts still cover the full retained inbox. |
| Sessions | Required user, credential hash, generation, account version and expiry. TTL removes expired devices eventually. | Retained the TTL and device listing indexes. Token verification independently checks expiry, ownership, current version and activity, so cleanup delay has no authority impact. |
| Upload assets | Unique generated filename and required owner. Only listed files are served by the published-image route. | Retained filename uniqueness and owner index. File presence and MongoDB asset metadata span different storage systems. Ownership checks and existing compensation remain the boundary. Legacy access and orphan cleanup require separate inventory and operator decisions. |

MongoDB reference fields identify other documents. On HTTP creation, the acting account supplies the owner reference through validated authentication. Atomic updates guard actor and source status. Older orphaned references remain readable where they did before. The inventory reports missing target documents without assigning replacement owners. Date and reference corrections require evidence from the operator and the affected workflow.

## Measured index changes

Executed the [benchmark script](../../scripts/explain-indexes.js) against MongoDB 8.2.6 on disposable data. Baselines used the existing declared indexes. Each planner chose its own index. The two pagination cases requested the second 20-row page, with tied timestamps in the fixtures.

| Query | Fixture size | Previous plan | Candidate plan |
| --- | --- | --- | --- |
| Inbox by user, sorted by `createdAt DESC, _id DESC` | 15,000 notifications across 30 users | `user_1` plus blocking sort, 500 keys and 500 documents examined, 20 returned | `{ user: 1, createdAt: -1, _id: -1 }`, 40 keys and 20 documents examined, 20 returned, no blocking sort |
| Global request list, sorted by `createdAt DESC, _id DESC` | 12,000 food requests | Collection scan and blocking sort, zero keys and 12,000 documents examined, 20 returned | `{ createdAt: -1, _id: -1 }`, 40 keys and 20 documents examined, 20 returned, no blocking sort |

Older indexes and TTL definitions stay in place. Production cardinality, write throughput and overlapping index costs need staging measurements before removing any index. The existing bounded offset pagination remains compatible with client pages. Deterministic `_id` tie-breakers stabilize the history, inbox and request sort for equal timestamps. Deep pages can still examine skipped keys. Counts and pages on mutable collections can reflect different instants. [MongoDB explain results](https://www.mongodb.com/docs/manual/reference/explain-results/) · [Compound indexes](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-compound/)

### Geospatial filtering and summaries

The existing 2dsphere keys index private exact points. Public nearby queries deliberately calculate distance from the same rounded points displayed to public users. In the 3,000-listing fixture, the planner used `status_1_expiryDate_1_createdAt_-1` and a blocking sort, examining 2,000 keys and documents to return 20 listings. The 2dsphere key was not used for the rounded expression. A future measured improvement can materialize privacy-safe public points and add a separate public index. That design needs safe backfill, parity at rounding boundaries, and verification for missing and sentinel points. The Phase 5 change retains the current coarse behavior and existing indexes.

Donor and claimant history share pagination code and execute the bounded page and matching count together. The account summary uses one scope match followed by bounded aggregation outputs for states, monthly activity and quantities. Administration groups overview counts in one aggregation per collection and keeps the response shape. Broad searches and summaries still need workload measurements. No new text or geospatial index was added without an observed plan benefit.

## Legacy inventory and data migrations

Phase 5 does not require a record rewrite. Legacy stored expired claims remain valid, owner-authorized cancellation works, and an expired claim cannot be directly deleted. The inventory checks unsupported statuses or image paths, invalid date ordering or types, contradictory allergen declarations, inconsistent claims or commitments, and missing referenced users. Some reported categories, such as stored expired claims with a claimant, are legacy shapes rather than records requiring correction.

Run the inventory against a disposable restore first. Pass an explicit read-only URI and database name through your secret manager. The tool reads no project dotenv file, reports counts only, and fails without an explicit dry-run invocation.

```bash
node scripts/audit-legacy-data.js --dry-run
```

The tool expects `FOODSHARE_AUDIT_URI` and `FOODSHARE_AUDIT_DB`. These variables apply to this operator tool and are optional for the application. There is no apply mode. The isolated integration suite verified that the inventory reports incompatible fixtures and leaves their stored contents intact. Production data has yet to be inventoried. Do not infer missing donors, claimants, dates or allergen declarations from counts.

## Rollout and rollback

1. Confirm the intended database and operator authorization. Take an encrypted MongoDB snapshot or a verified backup using the database provider or MongoDB backup tooling. Preserve the upload volume with the backup. Record the database version, time, index list and deployed application revision. Restore to an isolated environment and test that it starts.
2. Run the legacy dry run on the approved restore. Review any nonzero counts with the owner of the data before designing a record change. A later correction should compare original values on write, capture affected IDs and before-values in a restricted audit manifest, and include a reversible inverse update for rows untouched since the migration.
3. Verify sufficient space and observe index build time in staging. The app uses existing Mongoose model initialization to add the two declared indexes. For a large deployment, schedule or prebuild the exact keys under operator control, then review `listIndexes`, readiness and representative `explain('executionStats')` output. Production startup continues to wait for index initialization.
4. Verify conditional claim, pickup and request operations against the intended database topology. Replica-set tests covered transactional rollback and contention. Standalone MongoDB retains best-effort inbox writes. No mail, SMS or socket delivery guarantee depends on extending the transaction beyond its database work.
5. For rollback, redeploy the previous application revision and leave the additive indexes in place until their removal is separately approved. The older release can read persisted statuses, references and inbox rows. If a separately approved data repair later needs reversal, use its inverse updates or the verified backup in an isolated recovery instance and reconcile legitimate writes made after the backup before restoring any production data.

[Backend architecture](05_ARCHITECTURE.md) · [Deployment guide](../DEPLOYMENT.md)

## 2026-11-29 additive schema and reporting changes

MatchingPreferences has private owner uniqueness; Recommendation receipts retain 90 days and link the winning claim. Optional request measurements/restrictions/expiry and volunteer route consent preserve legacy records. DomainEvent records sanitized deterministic facts for 400 days; AnalyticsCursor maintains bounded replay. Donation adds optional cancelledAt and a measured analytics_creation index on createdAt/_id. The isolated 2,000-row explain fixture examined 10 documents and 10 keys for 10 selected records, versus 2,000 documents under a natural scan. Existing geospatial index now supplies a conservative prefilter followed by coarse privacy checks; the focused fixture examined one document/two keys for one result. No production indexes were altered in this session. See 11_DATA_ENGINEERING.md for backups, additive rollout, missing legacy fields, replay and non-destructive rollback.
