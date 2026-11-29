FROM mongo:8.2@sha256:e0ce8c35124d4a9f9785532d1f268f39e9728ffa1cb38f46fa482436424c4bd3 AS database-tools
FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
COPY shared/ /app/shared/
RUN npm run build

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS runtime
ENV NODE_ENV=production
ENV BACKGROUND_WORKER_ENABLED=true
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
# Bootstrap trusted public CA roots from the digest-pinned official tools image.
COPY --from=database-tools /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
# Install compatible Debian security updates; the final image digest is the release artifact.
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get -o Acquire::https::Timeout=30 -o Acquire::Retries=1 -o APT::Update::Error-Mode=any update && apt-get -o Acquire::https::Timeout=30 -o Acquire::Retries=1 upgrade -y && rm -rf /var/lib/apt/lists/*
COPY server/ ./server/
COPY shared/ ./shared/
COPY scripts/ ./scripts/
COPY --from=client-build /app/client/build ./client/build
RUN mkdir -p server/uploads && chown node:node server/uploads
USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]

# Isolated local development; never use this target for a public deployment.
FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS development
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY client/package*.json ./client/
RUN npm ci --prefix client
COPY server/ ./server/
COPY scripts/ ./scripts/
COPY shared/ ./shared/
COPY client/ ./client/
RUN mkdir -p server/uploads client/node_modules/.vite client/node_modules/.vite-temp \
    && chown node:node server/uploads client/node_modules/.vite client/node_modules/.vite-temp
USER node
EXPOSE 3000
CMD ["npm", "run", "dev"]

# Isolated operator tooling uses the official Mongo image's compatible tool libraries.
FROM database-tools AS backup
WORKDIR /app
COPY --from=runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=runtime /app/node_modules ./node_modules
COPY ops/backup.js ./ops/backup.js
RUN mkdir -p /restore && chown 1000:1000 /restore
USER 1000:1000
ENTRYPOINT ["node", "ops/backup.js"]

FROM runtime AS production
