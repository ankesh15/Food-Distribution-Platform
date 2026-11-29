# Infrastructure decisions

29 November 2026. Retain the MERN modular monolith: one application instance serves Vite assets, Express APIs and Socket.IO, plus an embedded durable MongoDB worker. Redis, Kubernetes, separate ML inference and microservices have no demonstrated requirement at this scale. Do not scale API replicas yet: rate limits, socket fanout and local file ownership remain process/host dependent.

```mermaid
flowchart LR
  Browser -->|HTTPS / WebSocket| Caddy
  Caddy -->|private network :5000| App[React assets + Express + Socket.IO]
  App -->|TLS, scoped credentials| Mongo[MongoDB replica set]
  App --> Uploads[Persistent image volume]
  App --> Worker[Embedded durable worker]
  Worker --> Mongo
  Worker -->|consented channels| Providers[SMTP / optional SMS]
  App -->|explicit consent| Routing[Approved HTTPS road provider]
  Mongo --> Backup[Encrypted offline snapshots]
  Uploads --> Backup
```

Production Compose contains only app and proxy; MongoDB is an independently secured replica service supplied by URI secret file. This avoids shipping an unauthenticated production database or undocumented root account. VPS operators may host MongoDB themselves, but authentication, replication, firewall and backup operations must be reviewed separately. Development Compose deliberately includes an internal, unauthenticated disposable/local replica set and captured mail; it is unsuitable for public hosting.

Storage: validated/reencoded public images persist in a named volume. Private verification image bytes are AES-GCM encrypted within MongoDB, accessed only through authorized endpoints and expired by retention policy. They are not public objects in the image directory. S3-compatible storage could separate storage from host lifecycle, but requires a provider, private access policy and migration; adding a nominal interface would not make existing filesystem cleanup/distribution safe across hosts. Chosen single-host volume is implemented and documented, not claimed horizontally portable. Back up volume, MongoDB and encryption-key recovery material together; keep keys separately protected.

No cloud account, paid resource, production data upload or deployment created. Versioned official image digests pin Node, Mongo, Caddy and capture/scanner tooling. Compatible Debian security updates are installed at build time; freeze the resulting release image digest for exact deployment rollback. Rebuilds on later dates can intentionally receive newer distribution patches.

References reviewed: [Docker production Compose](https://docs.docker.com/compose/how-tos/production/), [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/), [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).
