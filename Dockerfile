FROM mongo:8.2@sha256:e0ce8c35124d4a9f9785532d1f268f39e9728ffa1cb38f46fa482436424c4bd3 AS database-tools
FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build-node

FROM build-node AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
COPY shared/ /app/shared/
RUN npm run build

FROM build-node AS production-dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force \
    && install -d -o 1000 -g 1000 server/uploads

# Match the glibc build (including sharp) without shipping the build OS or npm.
FROM gcr.io/distroless/nodejs22-debian13:nonroot@sha256:df9874dc88ade797f8d64afe03815591fc71eb3d8d4a86bf2bda04275b21dab1 AS runtime
ENV NODE_ENV=production
ENV BACKGROUND_WORKER_ENABLED=true
ENV PATH="/nodejs/bin:${PATH}"
WORKDIR /app
COPY --from=production-dependencies /app/package*.json ./
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY server/ ./server/
COPY shared/ ./shared/
COPY scripts/ ./scripts/
COPY --from=client-build /app/client/build ./client/build
# Copy the uploads directory as an entry to preserve its ownership on volume initialization.
COPY --from=production-dependencies /app/server/ ./server/
# Keep the ownership of existing named upload volumes.
USER 1000:1000
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["server/index.js"]

# Isolated local development; never use this target for a public deployment.
FROM build-node AS development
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
COPY --from=production-dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY ops/backup.js ./ops/backup.js
RUN mkdir -p /restore && chown 1000:1000 /restore
USER 1000:1000
ENTRYPOINT ["node", "ops/backup.js"]

FROM runtime AS production
