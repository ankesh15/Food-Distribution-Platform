# FoodShare Phase 6 background jobs and notification delivery

28 November 2026. FoodShare uses a durable MongoDB queue inside its existing Express process. Producers store jobs before acknowledging accepted account-link requests. The worker recovers unfinished work from MongoDB after process restarts.

## Queue choice

BullMQ provides built-in retries, delayed jobs and stalled-worker recovery. Using it here would also require Redis operations, and a MongoDB-to-Redis relay would still be needed to commit domain changes and queued events atomically. FoodShare already uses MongoDB for workflows and inbox data. A MongoDB queue lets the application commit those writes together on replica sets and sharded deployments while preserving the existing single-process deployment. It adds a collection and indexes, with no new npm package or infrastructure service. [BullMQ connections](https://docs.bullmq.io/guide/connections) · [BullMQ retries](https://docs.bullmq.io/guide/retrying-failing-jobs) · [MongoDB atomicity and transactions](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)

## Event flow and consistency

```mermaid
flowchart LR
    A[HTTP workflow] --> B[(MongoDB mutation and outbox)]
    T[Due maintenance] --> B
    B --> C[Worker leases a due job]
    C --> D[Recheck eligibility and consent]
    D --> E[(Private inbox)]
    E --> F[Authenticated user room]
    D --> G[Email or optional SMS]
    C --> H[(Retry or terminal state)]
```

- **Replica sets and sharded deployments** use a transaction for a listing and its fan-out event, for registration and its verification job, and for a claim, its inbox records and provider work. The transaction keeps outside network actions out of retryable callbacks. Ordinary request updates and moderation retain the existing transaction with inbox writes.
- **Standalone MongoDB** stores provider delivery intent on the donation in the same single-document write as creation or claim. The worker reconciles any intent that failed to enqueue. An ordinary inbox insert is attempted immediately. If it fails, the API schedules per-user inbox retries when the database accepts the job write. A simultaneous failure of both standalone inbox and queue writes is logged. Use a replica set for atomic inbox guarantees.
- **In-app and Socket.IO** persist inbox rows before pushing to authenticated user rooms. Scheduled deliveries use deterministic inbox IDs. A replay finds the same row without sending another push. The normal inbox query, unread counts, mark-as-read, pagination and history remain available across reconnects. The worker publishes no role-wide nearby alerts.

## Scheduled and event-driven work

| Job | Trigger and behavior |
| --- | --- |
| Donation expiration | The minute sweep conditionally materializes `expired` for available or claimed donations once either deadline closes. It retains claimant history. Claim and pickup always enforce the original dates in their atomic write predicates, including while the worker is stopped. |
| Upcoming expiry | The minute sweep queues an in-app reminder within two hours of the earlier of expiry and pickup-window end. It uses the current owner and claimant, where present. A changed deadline receives its own reminder key. |
| Pickup reminder | A still-claimed listing can receive a reminder within 24 hours of pickup start. The claimant gets an inbox entry and any permitted configured email or SMS. Automatic and administrator-triggered reminders share one key per listing, claimant, pickup start and channel. The administrator response reports provider acceptance during that request, with a separate count of newly queued or deferred attempts. |
| Overdue pickup | Expired, uncollected claims receive one private notice per participant. The sweep considers deadlines closed during the preceding seven days to avoid sending stale alerts after an extended outage. |
| Nearby donation alerts | A newly saved listing fans out to active, verified recipients who opted in and have a saved point inside their radius. It compares rounded points, skips unknown locations, and queues an inbox event and permitted email separately per user. An unavailable or no-longer-eligible listing is skipped at delivery. |
| Verification and recovery | Each valid email request queues the same generic operation regardless of account existence. The worker applies account eligibility, cooldown and expiry. The same job retries the same single-use link. |
| Failed inbox and provider deliveries | Jobs retry with bounded backoff. Standalone inbox retries retain only approved event labels and identifiers. |
| Notification retention | The worker removes up to 200 expired inbox rows per hourly sweep. MongoDB's existing 90-day TTL remains the durable retention policy even when the worker is stopped. |
| Orphaned image cleanup | The hourly sweep removes old, unreferenced generated uploads after a seven-day grace period. Attachments touch a usage timestamp and cannot acquire an asset being cleaned. Cleanup claims can be recovered after interruption. The worker leaves referenced files, recent uploads, legacy filenames and symlinks in place. It also handles generated files left behind before metadata could be saved. |

## Retry, duplicate prevention and shutdown

- Stable queue keys prevent duplicate scheduling. MongoDB grants one worker a due job using an atomic claim. A running job has a 90-second lease, renewed every 30 seconds. Another worker can reclaim a job after an unrenewed lease expires. The original lease holder cannot overwrite the replacement's result.
- A job gets up to five attempts. Exponential retry intervals are 30, 60, 120 and 240 seconds. A job whose deadline has passed is skipped. A failed attempt that cannot be retried before its deadline becomes terminal. Exhausted leases also become terminal.
- Retries, terminal failures and polling failures use fixed structured log fields. Completed, skipped and failed job metadata is kept for 30 days. The queue removes account input from terminal records. Unprocessed account input also has a TTL one hour past its delivery deadline.
- Worker shutdown stops scheduling and claiming new work and waits for the active operation. The existing application shutdown deadline still applies. A forced exit leaves the job recoverable when its lease expires.
- Delivery to outside providers is at least once up to the retry limit. Email retries use a stable Message-ID. If a provider accepts an email or SMS immediately before a crash or a lost response, it can receive the same message again. SMTP and Twilio do not provide a universal exactly-once guarantee. Stable job state and inbox IDs prevent ordinary application-side duplicates.

## Consent and security

Nearby alerts have a dedicated, default-off preference in the recipient profile. It is separate from visibility in nearby donor searches. The worker rechecks the current account, location, radius and preference immediately before each delivery. Email and SMS also honor the existing channel preferences. Verification and password recovery are account messages explicitly requested by the user.

The queue stores IDs and fixed event metadata in ordinary jobs. Account jobs store the submitted address encrypted with authenticated encryption and a key derived under a separate context from the existing refresh secret. Link strings are derived under a separate context from the random job identifier. The user record stores only the link hash. A per-purpose request timestamp stops an already-consumed link from being reissued by its old job. Account-link emails still use the trusted configured frontend origin. Queue status responses and logs omit recipient addresses, phone numbers, link credentials and job payloads. External templates omit exact pickup addresses, instructions and participant names. [Phase 3 security controls](03_SECURITY_HARDENING.md)

## Deployment and operations

- The existing app container runs the worker by default. `BACKGROUND_WORKER_ENABLED=false` pauses automatic processing while preserving queued jobs. Administrator-triggered pickup reminders may still attempt their bounded inline sends. Configure the existing stable `JWT_REFRESH_SECRET` in every worker process so it can resume encrypted account jobs after a restart.
- MongoDB initializes the new `backgroundjobs` collection, its claim index and its TTL index. No existing records require a rewrite. The new optional user and donation metadata applies as workflows run. Use a replica set when atomic guarantees are required. Redis and separate worker services are unnecessary for this configuration.
- Control staging SMTP and SMS through a local sink or mock providers. Confirm registration, link resend and recovery. Stop and restart the app with jobs pending, then inspect whether they resume. Review the saved-area opt-in and channel preferences using synthetic recipient accounts.
- Monitor `GET /api/admin/jobs/health` using administrator access. Alert on old due jobs, expired leases, rising failed counts and a stale last poll time. HTTP readiness remains separate so worker unavailability does not change API eligibility enforcement. Inspect failed-job metadata by kind, attempts, failure category and finish time when diagnosing a backlog. Request a fresh verification or recovery link through the existing user flow after fixing a permanent provider fault.
- Keep the upload volume backed up and owned by the app user. Use the same persistent volume during upgrades. Roll back by pausing automatic processing and redeploying the previous revision. Pending jobs remain in MongoDB for the next compatible release subject to their deadlines and TTL. Retain the new indexes until any removal is independently authorized.

## File inventory

- Added `server/jobs/`, the `BackgroundJob` model, the shared MongoDB transaction helper and the shared inbox retention constant. Retired the in-memory scheduler.
- Updated the job producers, donation and user schemas, upload reservation, inbox delivery, provider templates and app startup and shutdown.
- Added protected queue health, updated as-needed reminder reporting, and added the recipient preference, API schema, Docker environment and setup example.
- Added queue, worker startup and provider regression coverage. Updated previous tests for durable workflows and the narrowed email payloads.

## Verification

| Command or check | Result |
| --- | --- |
| `env -i PATH="$PATH" CI=true npm run test:all` | **109 backend tests across nine suites and 32 frontend tests across six suites passed.** The runs used disposable MongoDB and mock providers. Backend coverage includes retry timing and exhaustion, an expired worker lease, duplicate execution, Mongo polling interruption, application worker startup, partial inbox failure, transaction rollback, account link single use, expiry while the worker is stopped, consent, and retention. |
| `npm run check:server`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `CI=true npm run build`, `git diff --check` | Syntax, quality checks and production build pass. The previous large Vite chunk warning remains. |
| `docker build -t foodshare:phase6 .` and offline image inspection | Passed. The image loads the registered worker handlers and defaults to worker-enabled configuration under the existing non-root app user. The application startup integration test separately exercised live polling and a mock verification send. |
| OpenAPI schema and mounted-route verification | The specification matches all 55 route operations and validates against the official OpenAPI 3.1 schema. |
| Redis outage simulation | Worker integration sets an unavailable local Redis URL and continues using the real disposable MongoDB queue. A simulated MongoDB operation failure also exercises poll recovery. The worker's queue connection uses MongoDB. |

Real provider delivery, production data, capacity under sustained load, and a hosted staging deployment remain unverified. The app still uses process-local Socket.IO rooms and rate limits plus a local upload volume. The next recommended phase is staging deployment and operational verification after authorization.
