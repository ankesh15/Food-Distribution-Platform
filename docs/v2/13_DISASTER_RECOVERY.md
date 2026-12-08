# Backup and recovery

`ops/backup.js` is an operator tool, separate from the web application. It never reads .env and requires explicit URI/key files. The backup image uses the digest-pinned official MongoDB tools/libraries plus the application Node binary. Namespace remapping removes the URI database filter while preserving its authentication database; recorded collection counts must match after restoration. It archives MongoDB (including encrypted private verification documents) and the public image directory with a versioned manifest. Streaming AES-256-GCM authenticates header and ciphertext; a random nonce is generated per archive. Key material stays outside the archive. Output is created exclusively, with restricted permissions; existing files are never overwritten.

Quiesce **all** API/worker writers before snapshotting for consistent cross-collection state. The helper is not a live point-in-time/oplog backup service. Managed database snapshots/PITR may be preferable for continuous service, but must be coordinated with image object/version retention and independently restored. Do not claim a generic dump taken during active transactions is a consistent application snapshot.

```sh
docker build --target backup -t foodshare:backup .
# Run with an approved private network, read-only source upload mount and secret mounts:
# FOODSHARE_BACKUP_URI_FILE=/secrets/source-uri
# FOODSHARE_BACKUP_KEY_FILE=/secrets/backup-key  (64 hexadecimal characters)
# UPLOAD_DIR=/uploads
# image arguments: backup /archives/snapshot.foodshare-backup
# Authenticate/decrypt/list only (default): restore /archives/snapshot.foodshare-backup
# After approval, with NEW empty database + empty destination: restore ... --apply
```

See `scripts/verify-production.js` for a runnable disposable example with actual Docker network/volume mounts. A dry run verifies the archive and manifest without connecting to a destination database. Applied restore requires an empty target database and image destination, remaps source namespaces, and never uses --drop. Paths and entry types are validated; links and traversal are rejected. Wrong key or tampering fails before extraction/database access. A failed restore can leave a partially populated **new** destination: investigate and choose another fresh target rather than retrying over existing data. The helper does not delete databases to automate cleanup.

Keep encrypted backups off-host under separate access controls. Recommended starting retention policy: daily snapshots 7 days, weekly 4 weeks, monthly 3 months; adjust for consent, evidence retention and legal obligations. Retention deletion is a reviewed operator process, not automatic deletion of an unknown bucket. Store document/signing/MFA configuration recovery material and backup keys separately in a protected password manager/offline recovery plan. Test key recovery; without the document key, restored verification bytes remain unreadable.

Targets to agree with operators: RPO ≤24 hours for scheduled daily snapshots, RTO ≤4 hours after a usable backup is available. These are proposed targets, not production measurements. The disposable exercise restores three fixture users, one donation and image files, checks nonempty-target refusal and captures elapsed time in [actual evidence](../verification/13-production-smoke.json). Unit tests verify ciphertext integrity, wrong-key failure, output exclusivity and preservation of preexisting files. Large-volume recovery time, offsite storage, scheduler/alert delivery and real key recovery remain launch gates.

The final restore path also accepts an existing empty mounted upload directory without deleting/recreating it. Its inode/permissions are preserved, symlink destinations and nonempty targets are rejected, and the disposable integration now restores at the mounted volume root rather than relying on a subdirectory. This avoids a mountpoint/parent-permission failure after database recovery.

Before exposing any real recovered database, review security state rolled back with the snapshot: session revocations and consumed recovery/verification challenges may have changed since backup. Rehearse an explicitly approved session/challenge invalidation and signing-key/queued-account-email reconciliation procedure before cutover. The copy tool does not claim to perform security cutover automatically. TTL collections may also change legitimately during a real restore; strict count mismatches require investigation and an approved reconciliation, not disabling verification. These real-data/key/retention cases remain staging recovery gates. No such production migration was executed.
