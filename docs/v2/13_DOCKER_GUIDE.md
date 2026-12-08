# Containers and local setup

The default production target uses the digest-pinned Distroless Node.js 22 runtime on Debian 13. The Bookworm build stage installs only locked production dependencies for the release. It supplies the glibc build of `sharp` and its bundled libvips. The runtime receives those dependencies, the application, and the built client. It uses the base image's CA roots and exec-form Node health check. It runs as UID and GID 1000 so existing upload volumes keep their ownership. The runtime has no shell or npm. Use `docker compose exec app node …` for supported Node operator commands.

The frontend build and development targets use the official Bookworm Node.js 22 image. The backup target retains the pinned official MongoDB image and pairs its database tools with the glibc Node binary and dependencies from the Bookworm build stage. Environment secrets and Git history stay outside the image. Update operating system packages by reviewing and pinning a new signed Distroless digest, then rebuilding and rescanning the release image.

## Release image security verification

The comparison used `linux/amd64`, the CI-pinned Trivy 0.76.2 image, and its 7 December 2026 advisory database. The release scan retains the HIGH and CRITICAL filters and exit code 1 for findings.

| Image scanned | HIGH | CRITICAL |
| --- | ---: | ---: |
| Previous FoodShare Bookworm release | 16 | 1 |
| Stock Node.js 22 Trixie slim | 83 | 1 |
| Stock Node.js 22 Alpine 3.25 | 32 | 1 |
| Node.js 22 Distroless Debian 13 nonroot base | 0 | 0 |
| Rebuilt FoodShare Distroless release | 0 | 0 |

The stock Trixie image had 51 Debian findings as well as findings in its bundled Node.js tooling. Alpine had zero OS findings and all 33 findings were in bundled Node.js tooling. The selected Distroless runtime retains glibc compatibility with the existing native dependencies without shipping either distribution's build tooling. Verified its registry digest `sha256:df9874dc88ade797f8d64afe03815591fc71eb3d8d4a86bf2bda04275b21dab1` and its publisher's keyless Cosign signature. [Distroless image and signature documentation](https://github.com/GoogleContainerTools/distroless#how-do-i-verify-distroless-images)

| Reported Bookworm package or package family | Debian vendor assessment |
| --- | --- |
| `zlib1g` | The affected contrib/minizip code is not built by Bookworm's zlib source package. Debian publishes a fix for Trixie. [CVE-2023-45853](https://security-tracker.debian.org/tracker/CVE-2023-45853) |
| `util-linux` and related binary packages | Debian lists Bookworm as affected and Trixie's `2.41.5-0+deb13u1` as fixed. [CVE-2026-53613](https://security-tracker.debian.org/tracker/CVE-2026-53613) |
| `gzip` | Debian postponed a Bookworm fix and lists `1.13-1+deb13u1` as fixed in Trixie. [CVE-2026-41992](https://security-tracker.debian.org/tracker/CVE-2026-41992) |
| `libacl1` | No stable fix listed for Bookworm or Trixie. The vendor cites an ABI change. [CVE-2026-54369](https://security-tracker.debian.org/tracker/CVE-2026-54369) |
| `libsystemd0` and `libudev1` | Debian lists the source package as affected in both releases, with no stable fix listed. [CVE-2026-16742](https://security-tracker.debian.org/tracker/CVE-2026-16742) |
| `ncurses` and `libtinfo6` | Debian lists Bookworm and Trixie as affected, with no stable fix listed. [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) |
| `perl-base` | Debian postponed the fix in both releases. [CVE-2026-9538](https://security-tracker.debian.org/tracker/CVE-2026-9538) |

No advisory exception is needed for this release image. The comparison covers the production application image. Backup tools and development services keep separate, purpose-specific images.

```sh
# Self-contained local development; existing saved .env is NOT used.
docker compose --env-file ops/development.env.example -f compose.development.yaml up --build
# Browser: http://localhost:3000 ; captured mail UI: http://localhost:8025
# Stop, preserving local data:
docker compose --env-file ops/development.env.example -f compose.development.yaml down
```

Development is loopback-only; internal MongoDB initializes a single-node replica set automatically and has no host port. SMTP capture is local; never point this development template at a production provider. Registration verification links appear in capture UI. Signing secrets in development are ephemeral if not explicitly supplied: a server restart then invalidates sessions. For persistent local sessions mount separate development-only signing files through an ignored override. Watchers see source mounts. Production has no source mount, a read-only root filesystem, bounded temporary filesystem, dropped app capabilities, no-new-privileges, 2 CPU/1 GiB budget, PID limit, rotated JSON logs and 30-second shutdown grace. Tune budgets using staging measurements; these are bounds, not capacity guarantees.

Production Compose uses managed or independently secured replica URI files. SMTP is optional and the base configuration needs no SMTP file. Named uploads and Caddy data/config survive replacement. Never run `down --volumes` on an operational project. The verification script uses random isolated project/volume names and removes only its own disposable resources.

```sh
docker build -t foodshare:release .
docker build --target backup -t foodshare:backup .
npm run test:production
```

Smoke testing resolves the production Compose model, substitutes a temporary internal replica, and retains the non-root and read-only application settings and Caddy. It verifies the application UID and GID, `sharp` image writes to a new upload volume, auth, cookies, sockets, storage, health, worker polling, and encrypted recovery. The HTTPS and WebSocket clients trust the fixture proxy's CA. The test uses no real messages or external database connection. Public ACME, SMTP delivery, provider routing, and multi-host behavior remain unverified.

On hosts where the default bridge cannot download build dependencies, the build-only host-network workaround below is available. The Compose services continue to use their isolated networks.

Root installation now disables mongodb-memory-server's optional install-time binary fetch through package configuration. Tests still start/download their explicitly selected MongoDB 8.2.6 binary with checksum checks. This avoids downloading a second test binary during dependency installation; it does not skip database tests. See the [official configuration](https://typegoose.github.io/mongodb-memory-server/docs/api/config-options/#disable_postinstall).

## Local administrator enrollment

The development image includes the operator bootstrap, but creates no default admin. Generate a separate development-only TOTP key with a trusted authenticator/password manager and store the lowercase account-email→32-character Base32-key JSON map in a protected file outside Git. Use an authenticator that can enroll that key; never reuse a production key or paste it into logs. Restrict read access to the operator/runtime UID 1000.

```sh
export FOODSHARE_DEV_MFA_FILE=/secure/development-mfa.json
docker compose --env-file ops/development.env.example -f compose.development.yaml -f ops/compose.admin.example.yaml up -d
docker compose --env-file ops/development.env.example -f compose.development.yaml -f ops/compose.admin.example.yaml exec app node scripts/create-admin.js --check-config
docker compose --env-file ops/development.env.example -f compose.development.yaml -f ops/compose.admin.example.yaml exec app node scripts/create-admin.js
```

The final command is interactive and prompts for a hidden password. It connects only to the configured local development replica and refuses existing-account overwrite. The file/config check does not connect or create an account. The disposable development smoke verifies the CLI is packaged; interactive enrollment still requires the operator.

The development regression uses the actual SMTP service with local Mailpit capture: register a username account, sign in automatically, add a recovery email, wait for the durable account email, parse the existing plain-text link, verify it, reject reuse and sign in separately. No external relay or real recipient is contacted. Verification intentionally does not auto-login. Production SMTP TLS/deliverability remains a separate live-provider gate.

On the specific bridge-network timeout encountered locally, the explicit development image tag also supports this build-only workaround:

```sh
docker build --network=host --target development -t foodshare:development .
docker compose --env-file ops/development.env.example -f compose.development.yaml up --no-build
```

Use the default bridge build on hosts where downloads work normally. This does not put the application runtime on the host network.
