# Operations runbook

Use only approved deployment targets. Never source a developer's saved .env into operational commands. Document image digest, configuration version, schema/index changes and responsible operator before release.

Start/restart: validate production config, inspect strict scan results, confirm database replica health and writable upload volume, then use the reviewed deployment command. Probe live/readiness, perform a role-based smoke test, check worker poll and inbox delivery. On stop, SIGTERM closes sockets/listener, drains worker leases and disconnects MongoDB; app has 20-second default hard deadline and Compose allows 30 seconds. Do not force-kill active handovers to save time.

Database outage: readiness returns 503, liveness remains available; APIs return sanitized errors. Restore database connectivity/certificates and inspect queue overdue/expired leases. Do not edit job state blindly. Lease recovery and bounded retries are automatic; expired food remains ineligible independent of workers. Investigate failed jobs/provider configuration and replay only through reviewed operational procedures, preserving idempotency keys. No arbitrary public replay endpoint was added.

Provider outage: avoid retry loops in the client; durable notifications have bounded exponential retries. Verify consent and correct credentials without printing them. A provider success is not guaranteed exactly-once delivery; stable message IDs and persisted job receipts reduce duplication but cannot remove crash ambiguity after an external send. No road provider means explicit unavailable recommendations/routes rather than fake travel times.

Disk/upload failure: stop accepting writes through maintenance at ingress, inspect owner/space/quota and storage health, retain existing data. Do not run orphan cleanup with guessed paths or shorten evidence retention to reclaim space without a reviewed policy. Private evidence lives encrypted in MongoDB and requires its existing key after recovery.

Authentication incident: revoke affected sessions/disable accounts via authorized controls; rotate compromised signing/provider credentials, review MFA enrollment and audit event IDs. Preserve privacy when collecting evidence; do not paste bearer tokens, cookies or verification documents into tickets. Rotation of the evidence key requires a separately reviewed re-encryption migration, not simply replacing its file.

Release rollback: return to the previously scanned image digest and compatible config; keep persistent volumes/database. Additive changes in this work require no destructive schema rollback. If a future migration is incompatible, stop writers and rehearse forward/rollback before deployment. Restoring a snapshot into an existing database is intentionally prohibited by the helper. Recover to a separate empty target, verify, then approve a controlled cutover.

Manual launch gates: domain/certificate renewal, SMTP/TOTP/recovery, physical GPS, assistive technologies, source-record analytics comparisons, persistent image reload after replacement, queue failures, database outage, off-host backup recovery and actual alert response. Local production smoke provides controlled evidence; it is not a hosted deployment.
