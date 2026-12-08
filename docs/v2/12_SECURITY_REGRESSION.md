# Security regression review

29 November 2026. Controlled test infrastructure only. Reviewed [OWASP ASVS 5](https://asvs.owasp.org/) and [API Security Top 10 2023](https://api-security.owasp.org/editions/2023/en/0x11-t10/). This review is not an ASVS certification or a penetration test of a deployed system.

| Control | Executable evidence / inspection |
|---|---|
| JWT, revocation, disabled accounts, MFA | `securityPhase.test.js`, `platform.test.js`, `config.test.js`: expired/invalid credentials, stored-session checks, no self-admin registration, MFA requirements, password-change/session revocation. |
| Rotation/replay, tabs, cookies, CSRF | Security regressions plus real HTTPS browser restoration, Socket.IO auth, two-tab refresh/logout checks; exact Origin and custom CSRF header for cookie-authenticated mutations. |
| RBAC/BOLA/private data | Platform, safety, logistics, matching and analytics tests cover other-user edits, evidence downloads, membership, precise tracking and tenant reports. P12-003 additionally blocks disabled donor food at claim/handover. |
| Injection/mass assignment/XSS | Recursive unsafe-key guard now actually rejects nested dollar/dot/bracket keys (P12-001). Existing schema allowlists, escaped provider templates, React text rendering and CSP retained. No raw-query concatenation introduced. This does not prove every possible injection payload harmless. |
| Upload/path/SSRF | Signature/size/pixel limits and reencoding tests, owner publication and private encrypted evidence tests. Routing/geocoder URLs remain server configuration; no caller-supplied target URL. No real provider requests. |
| Resource limits | Bounded bodies, pagination, socket rate/payload limits, account limits and new four-slot account-work admission. Load retests report protective 429/503 separately. Limits remain process-local. |
| Reports/ML | Formula-safe CSV, scoped source data, bounded time windows, no artifact deserialization, missing/insufficient history fallback. |

Dependency audits executed for root full/runtime and client full/runtime. Runtime trees and client full tree: zero advisories at audit time. Root development tree: **18 moderate advisories** in Jest/glob/minimatch chain, zero high/critical. Automatic force upgrades were not used; suggested major downgrades are not compatible security remediation. Recheck before release and avoid untrusted glob patterns in test tooling. Base-image scan is Phase 13 work.

Remaining risks: single-process limits/socket fanout; standalone MongoDB weaker cross-document guarantees; provider deliverability, routing privacy contracts, DNS/TLS and actual MFA enrollment require deployment review. Existing precise tracking expires and is membership/consent restricted; local fixtures do not establish legal compliance. No real credentials, external database, email or SMS were used.
