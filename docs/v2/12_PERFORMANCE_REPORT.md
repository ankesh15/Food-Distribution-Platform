# Measured performance and database review

29 November 2026. Measurements use disposable local fixtures; other host workloads and scheduling affect absolute latency. No production indexes or records changed.

Delivery unread count: 30 rows, 10 repetitions, 30→1 queries, mean 4.813→2.942 ms in the final sample. Scope and parity asserted. Existing `unreadFor` multikey index reused; no speculative indexes added. Aggregation work is bounded by paginated delivery membership. End-to-end board performance depends on its other queries.

Forecast microbenchmark: [actual before/after](../verification/12-forecast-performance.json). Hoisting the fixed training mean removes repeated linear work within holdout evaluation. Existing baseline methods, chronological split, leakage protections and outputs preserved. This is a controlled CPU experiment, not a measured improvement in real demand accuracy.

Database inspection retained schema references, status guards, unique active assignment constraints, TTL policies, bounded pagination and query timeouts. Matching tests execute `explain('executionStats')` and assert the existing 2dsphere winning plan, returned record and examined counts. Architecture/analytics suites exercise indexed representative queries and transactional rollback; exact structured measurements appear in test logs. The load fixture reaches 101 Mongo connections with the driver's default pool: Phase 13 should configure a bounded pool. No new index is justified by the present evidence. Real-volume admin regex and historical aggregation costs require staging plans.

[Load measurements](12_LOAD_TEST_REPORT.md) include CPU, RSS, event-loop lag, payload sizes and queue throughput. bcrypt strength was preserved; burst admission now fails explicitly with a retry instruction.

The production Vite build succeeds but warns about a chunk above 500 kB after minification. Route splitting is already present. No warning threshold was raised to conceal this. MUI/map/shared runtime cost remains; compare real-device profiles before adding virtualization or caching. Current pages paginate data and preserve live eligibility checks rather than caching allocation decisions.

Browser instrumentation records local LCP, layout shifts, TTFB and available event durations in [browser evidence](../verification/12-browser-results.json). INP is not claimed: the scenario has insufficient representative interactions. Lighthouse is unavailable locally. No laboratory score or field Web Vitals result has been invented. Physical devices, slow CPU, remote networks and real tiles/fonts need separate verification.
