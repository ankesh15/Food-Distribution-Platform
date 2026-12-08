# Release checklist

29 November 2026. Local implementation is complete; **do not deploy publicly yet**. This checklist is an approval input, not deployment authorization.

## Ready with local evidence

- [x] Core donor/recipient/admin and volunteer lifecycles, including direct pickup.
- [x] Session/auth/role/ownership/safety regressions and database races.
- [x] Component, responsive/axe/browser, lint/type/format/syntax and production build checks.
- [x] Local 10/50/100-client load with explicit rejection/conflict counts, measured query batching and bounded pools.
- [x] Durable notification/outbox/lease/retry/retention and scoped socket/chat/tracking logic.
- [x] Production Compose/Caddy HTTPS, redirects/compression, secure cookies/socket, persistence, outage/reconnect and graceful stop.
- [x] Encrypted dry-run/empty-target restore, source count validation and exact fixture image bytes.
- [x] Current documentation, OpenAPI, learning guide/100 interview answers, progress and risk assessment.

## Requires configuration

- [ ] Protected TLS MongoDB replica URI and least-privilege application/operator credentials.
- [ ] Independent access/refresh/evidence keys, enrolled administrator TOTP and protected recovery material.
- [ ] SMTP sender/credentials; optional consented SMS and approved road provider.
- [ ] Exact domain/origin, DNS, firewall/proxy topology and certificate renewal ownership.
- [ ] Persistent volume capacity/permissions, approved retention and explicit food-safety/verification policies.
- [ ] Off-host encrypted backup scheduler/retention, separately recoverable keys, alerting and on-call owner.

## Requires external verification

- [ ] GitHub-hosted CI and CodeQL results after pushing reviewed changes.
- [ ] Public/staging HTTPS/cookies/reconnect behavior and real email/SMS receipt/recovery links.
- [ ] Live routing/privacy contract and physical GPS permission/consent/freshness behavior.
- [ ] Keyboard/screen-reader/zoom/touch checks and real mobile network performance.
- [ ] Sustained staging load, actual query plans, quotas and operational alarms.
- [ ] Offsite backup download/key recovery/restore drill and realistic RPO/RTO.
- [ ] Approved post-restore session/recovery-challenge invalidation, signing-key/job reconciliation and TTL review before exposing recovered data.

## Requires remediation or explicit release-risk decision

- [x] R14-001 locally resolved on 8 December 2026. The rebuilt release image passed the unchanged strict Trivy gate with zero HIGH or CRITICAL findings. Confirm the hosted runs for the reviewed commit before merging. [Container security verification](13_DOCKER_GUIDE.md#release-image-security-verification)
- [ ] R14-002: compatible development-tool advisory plan (18 moderate).
- [ ] Review legacy records before enabling strict policy; do not guess missing measurements/allergens or run an unapproved rewrite.
- [ ] Keep a single app instance until shared limits, sockets/revocation and storage are implemented/tested.
- [ ] Address the large shared bundle/diagnostic admin layout shift using representative device evidence.

## Deferred capabilities

Multi-donation vehicle batching, partial-quantity fulfillment, advanced learned models, push, dark mode and inactive-user campaigns remain separate product/development decisions. Redis/Kubernetes/microservices are not necessary current services. These are not silently disabled implemented features.

No production migration, real message send, cloud purchase, deployment, commit or push occurred in this task. The responsible operator must authorize a concrete reviewed deployment after gates are satisfied.
