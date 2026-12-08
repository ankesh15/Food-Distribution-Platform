# Email or username authentication

29 November 2026. FoodShare supports username-only, email-only and dual-identifier accounts. Normal registration creates an account and immediately establishes the existing device session. Donors and recipients reach their dashboard or the requested protected page. Volunteer and NGO signup choices open the existing verification workflow. NGO accounts retain the recipient role. Administrator provisioning and authenticator MFA use the existing operator workflow.

## API and security

- `POST /api/auth/register` accepts `username`, `email` or both, plus `password`. The optional role defaults to donor and can be donor, recipient or volunteer. It accepts the previous optional profile fields. It returns 201 with the session response and HttpOnly refresh cookie under the default policy. A duplicate identifier returns a generic 409. In strict mode it requires email and returns 202 after creating a pending account.
- `POST /api/auth/login` accepts a single `identifier` with the password. The old `email` field and a standalone `username` field are accepted as aliases for that field. Input is trimmed and lowercased. Usernames use 3–32 letters, digits, periods, underscores or hyphens, beginning with a letter or digit. The `@` delimiter identifies email input and is excluded from usernames. Both aliases of one account share its login attempt limit. Invalid credential attempts return a generic response.
- `POST /api/auth/email` accepts an authenticated normal account, exact origin, CSRF header, current password and email address. It adds an email when the account has none or requests verification for its current unverified address. The response says whether a request was queued. Replacing an existing address requires a separate account-change design. Verified email enables password recovery when mail delivery is configured.
- `POST /api/auth/verify-email` requires the emailed token and the account’s **current** password. It still accepts links issued under the previous system within their validity period. It confirms ownership while retaining the account password. This prevents a mailbox-link holder from changing the password on a live account. Reset remains a separate operation with an expiring, single-use token sent only to an active normal account with a verified address. Reset revokes existing sessions. The password recovery request returns the same generic response for eligible and ineligible addresses, including when SMTP is absent.
- bcrypt cost 12 and existing password validation, JWT expiry, rotation, revocation, CSRF, role and resource checks remain in effect. The application uses the same active-account policy for sessions, donations, matching, in-app notifications and volunteer delivery. Organization evidence and volunteer approval are still checked separately. Outbound account notifications require a verified destination and honor delivery preferences. A username is not substituted for an email address or published through donation projections.
- Signup duplicate rejection is observable by design. The 409 message omits the conflicting field and value. Password recovery remains generic. The user experience and shared attempt limit are separate from proving ownership of a mailbox.

## Configuration and rollout

`EMAIL_VERIFICATION_REQUIRED=false` is the default. Default signup and login work with the mail worker disabled or without SMTP credentials. Optional verification and password recovery require a working background worker and SMTP. `EMAIL_VERIFICATION_REQUIRED=true` reenables email-gated normal access. Configure SMTP and the worker before enabling it. Existing username-only accounts and normal accounts with unverified addresses would lose access in strict mode. Administrators still require operator-configured MFA in either mode.

Base production Compose can start without any SMTP file or SMTP environment variables. To enable email, set the optional `EMAIL_HOST`, `EMAIL_PORT` and `EMAIL_USER` variables in the operator environment file, create the protected `smtp` secret file and include `ops/compose.smtp.example.yaml` after `compose.production.yaml`. Captured Mailpit remains available in the local development stack.

### Existing MongoDB databases

A migration is required if the `users` collection has the old full unique email index. That index permits only one record with a missing email. The application creates partial unique indexes for string email and username values and refuses to start if the legacy constraint remains. Fresh databases initialize the new indexes automatically. The operator script preserves user records, IDs, password hashes, existing verification flags, relationships and sessions.

1. Back up the database and verify restoration to an isolated target. Rehearse against that target with a least-privilege operator identity.
2. Set `MONGODB_URI_FILE` to a protected file outside Git. Match the database name in the connection URI with `--database`. The script does not read the repository’s saved environment file. Dry run prints counts of invalid or non-normalized identifiers, duplicates and legacy indexes. Resolve flagged records manually with account ownership review before applying.
3. Schedule a maintenance window and stop account writers. Apply only against the explicitly authorized target. The script creates both partial unique indexes before removing the old unique email index. There is no document deletion, rewriting or database reset. Dry-run and repeated apply are supported.

```bash
# Read-only inspection of an isolated rehearsal target
MONGODB_URI_FILE=/secure/foodshare-rehearsal-uri \
  node scripts/migrate-account-identifiers.js --database=foodshare_rehearsal

# Authorized index replacement on that same isolated target
MONGODB_URI_FILE=/secure/foodshare-rehearsal-uri \
  node scripts/migrate-account-identifiers.js --database=foodshare_rehearsal \
  --apply --replace-legacy-email-index
```

Perform the release migration before serving traffic with the updated version. Rollback to an email-required build needs a compatible dataset. Once multiple username-only accounts exist, the legacy full index cannot be recreated. Preserve newly created accounts and decide on a compatible code rollback or a separately approved backup and data reconciliation plan. MongoDB describes missing-field behavior and the protection offered by a partial unique index. [MongoDB unique indexes](https://www.mongodb.com/docs/manual/core/index-unique/) · [MongoDB partial indexes](https://www.mongodb.com/docs/manual/core/index-partial/)

## Changed files

- Backend: `server/models/User.js`, `server/config/{accountIndexes,accountPolicy}.js`, `server/services/{identifiers,accountTokens,sessions}.js`, `server/index.js`, auth and user routes/controllers, donation safety, logistics access/workflow, matching, inbox/account/donation jobs and admin search.
- Frontend: `client/src/{App.jsx,context/AuthContext.jsx}`, login, signup, account-security, profile and admin pages, `components/{AuthForm,RecoveryEmail}.jsx` and shared identifier rules and account types.
- Operations: production Compose and environment examples, optional SMTP override, identifier migration script and local development, production and browser smoke scripts.
- Regression coverage: auth simplification, legacy indexes, verification, recovery queues, roles, session state, frontend credential forms and browser onboarding. Current documentation: README, OpenAPI, deployment and development guides, historical authentication/threat-model notes and cumulative progress. No npm dependencies were added.

## Verification

All verification used isolated databases, mocked providers or local Mailpit.

| Command | Result |
| --- | --- |
| `env -i PATH="$PATH" CI=true npm test -- --silent` | 190 tests passed in 19 suites. The migration test proved read-only inspection, explicit index replacement, preservation of the existing record, multiple username-only records, case-normalized registration races and repeatability. |
| `env -i PATH="$PATH" CI=true npm run test:client` | 56 tests passed in 12 suites. |
| `npm run build`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run check:server`, `git diff --check` | Passed. The existing large frontend bundle warning remains. |
| `FOODSHARE_SCREENSHOT_DIR=/tmp/foodshare-auth-screens npm run test:browser` | 72 responsive and automated accessibility checks passed. An actual username-only volunteer signup entered onboarding and persisted after reload. Email and MFA sign-in, cookie rotation, sockets and logout remained covered. |
| `docker build --network=host -t foodshare:release .`, with corresponding `--target backup` and `--target development` builds | All images built. Base and optional SMTP production Compose files validated with fixture values. |
| `npm run test:production` and `node scripts/verify-development.js` | Production starts with no SMTP configuration. Development registered by username, signed in automatically, added a recovery address, captured its verification email, rejected link replay and logged in by email. [Production evidence](../verification/authentication-production-smoke.json) · [Development evidence](../verification/authentication-development-smoke.json) |
| OpenAPI reference check | The YAML parsed and all 858 local references resolved. |

The browser initially exposed a race between the registration redirect and the public-route guard. Registration now owns its authenticated redirect, and the full browser rerun passed. Legacy verification fixtures were updated to use the existing password, and worker/HTTP tests preserve the configured attempt limits. The final review checked email and username normalization, account-scoped login limits, index creation order, token consumption, disabled accounts, administrator MFA, and workflow policy references. Before rollout, rehearse index replacement and verify old and new login methods, cookie persistence and logout, role and approval rules, and optional recovery with the intended SMTP configuration. Live SMTP and real-account migration remain operator acceptance checks.
