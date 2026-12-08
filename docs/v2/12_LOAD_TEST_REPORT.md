# Controlled load verification

29 November 2026. Command: `env -i PATH="$PATH" CI=true npm run test:load`. Script `scripts/benchmark-platform.js` creates its own MongoDB 8.2.6 replica set and ephemeral loopback HTTP listener; it cannot target an external URL. 100 fixture recipients, one donor, 2,000 donation records (mostly expired), fresh signing secrets and consented fixture routing. Routing is mocked; no email/SMS sends. Ordinary application authorization, safety checks and IP limits stay enabled. Measurements are short sequential bursts, not a sustained production capacity claim.

| Concurrent clients | HTTP operations | Requests/s | Discovery p95 ms | Inbox p95 ms | Analytics p95 ms | Matching p95 ms | Peak process MiB | Event-loop p95 ms | Mongo connections |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 50 | 75.6 | 151.74 | 64.93 | 68.04 | 178.01 | 176.63 | 33.91 | 25 |
| 50 | 250 | 131.78 | 261.02 | 199.49 | 223.91 | 689.88 | 202.73 | 52.79 | 53 |
| 100 | 500 | 185.48 | 404.59 | 274.02 | 328.1 | 929.15 | 212.98 | 68.62 | 101 |

All four read endpoints returned 200 in every stage. Competing claims returned exactly one 200 and N−1 expected 409 conflicts for each stage. Expected conflicts are reported separately, not hidden as transport failures. JSON artifacts include mean, p50, p95, p99, payload bytes and CPU milliseconds; use them for full detail.

| Sign-in concurrency | Result statuses after bounded admission | p95 ms |
|---|---|---|
| 10 | {'200': 4, '503': 6} | 1216.42 |
| 50 | {'200': 4, '429': 26, '503': 20} | 1204.81 |
| 100 | {'429': 100} | 59.52 |

The same client IP is reused across stages: the final login stage hits the accumulated 15-minute failed/overflow request budget. Its low latency is rejection speed, **not successful-login throughput**. Before the bound, login p95 was ~2.7/13.2/26.5 seconds and all attempts completed. Afterward, only four expensive operations may run concurrently; callers must honor backoff. Distributed IP attacks still need ingress/shared controls before horizontal scaling.

50 actual persistent inbox jobs completed without external providers; rate and exact elapsed time in [raw results](../verification/12-load-results.json). Retry/crash/lease/outage behavior is tested separately in background job suites, not implied by this throughput sample. Browser TLS, sockets, wide-area network, database volume I/O and sustained soak were not load tested. No test above 100 clients or production traffic was attempted.

Artifacts: [before admission](../verification/12-load-before-auth-budget.json), [after admission](../verification/12-load-results.json). Repeat on intended staging hardware before setting capacity or SLOs.
