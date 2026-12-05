# Deployment guide

Release remains blocked by the findings in [final security review](14_FINAL_SECURITY_REPORT.md). These are preparation commands, not approval to deploy.

Prerequisites: supported Node 22 (22.13+), npm, Git, Docker Engine/Compose, a domain under your control, HTTPS reachability, protected MongoDB replica set, enrolled per-admin TOTP keys and persistent disk. Verify provider contracts, data location and local food-safety obligations.

```sh
git clone https://github.com/ankesh15/Food-Distribution-Platform.git
cd Food-Distribution-Platform
git switch codex/foodshare-modernization
npm ci
npm ci --prefix client
npm run test:all
npm run lint
npm run typecheck
npm run format:check
npm run build
```

Use an operator-owned directory outside Git. Copy `.env.production.example` there, set the domain and secret directory. Create the five required files named `access`, `refresh`, `database`, `mfa` and `documents`. Access/refresh must be independent random strings of at least 32 characters; documents is 32 random bytes encoded as 64 hex characters; mfa is the enrolled admin-email→Base32-key JSON map; database is an explicit TLS application-database replica URI with least-privilege credentials. SMTP recovery and verification are optional. Add `smtp` and the SMTP override only when configuring email. Generate secrets with a trusted password manager or `openssl rand -hex 48` (document key: `openssl rand -hex 32`), redirect directly into newly created protected files without printing them. Do not overwrite existing files or keys. Keep document and backup key recovery copies separately offline. Set owner/read permissions so only the operator and runtime UID 1000 can read mounted files; Compose file secrets are filesystem mounts, not encrypted secret storage.

```sh
# Review the rendered configuration locally; never paste it into public issues.
docker compose --env-file /secure/foodshare.env -f compose.production.yaml config --quiet
docker build -t foodshare:release .
# After scan, backup, staging verification and explicit deployment approval:
docker compose --env-file /secure/foodshare.env -f compose.production.yaml up -d
```

Before opening traffic on an existing database, rehearse and apply the [account index migration](AUTHENTICATION_SIMPLIFICATION.md). For optional email, set the three SMTP environment variables, mount the protected SMTP password file, and configure the worker:

```sh
docker compose --env-file /secure/foodshare.env -f compose.production.yaml -f ops/compose.smtp.example.yaml config --quiet
```

Use both Compose files in the launch command when enabling mail. Keep the email verification policy off for username-only onboarding.

Only ports 80/443 are exposed by production Compose; API and database are not published. Configure firewall/SSH, outbound SMTP/database/routing access and DNS before requesting public certificates. The proxy forwards WebSocket upgrades and compresses responses. Same-origin HTTPS uses secure host-only HttpOnly refresh cookies; exact CLIENT_URL, proxy hop count 1 and CSRF custom header remain required. A managed proxy in front changes the trusted-hop model and requires review. Do not set blanket `trust proxy` or loosen CORS to solve configuration errors.

Provision an administrator using `node scripts/create-admin.js` in a controlled environment with the same mounted secret settings; use the documented protected credential input, never command-line passwords. Enroll its authenticator before access. No self-admin registration exists. Strict food-safety flags default false for legacy compatibility: audit existing records and choose explicit policies before public launch.

On staging verify DNS/TLS, valid sender delivery, MFA/recovery, cookies across supported browsers, donor/recipient/volunteer handovers, live GPS consent and authorized road routing. Real external provider credentials and domain certificates were not used in local verification.

Deployment choices: a portfolio demonstration may use development Compose with synthetic data on loopback; a VPS uses persistent disk, Caddy, supervised containers and operator-managed database/backups; managed application/database/storage/monitoring services reduce some operations but add provider policies, egress, replica, backup and alerting cost categories. No claim of a permanently free tier, fixed price or purchased service. See [infrastructure](13_INFRASTRUCTURE.md) and [operations](13_OPERATIONS_RUNBOOK.md).
