# ------------------------------------------------------------
# Stage 1 — Build the full workspace
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm AS build

# Build tools needed for native modules (better-sqlite3, sharp)
RUN apt-get update && apt-get install -y --no-install-recommends python3 g++ make && rm -rf /var/lib/apt/lists/*

WORKDIR /build

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/ai/package.json ./packages/ai/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/

RUN npm ci

COPY . .

# codegen + compile shared → ai → server + client
RUN npm run codegen -w packages/shared
RUN npm run build -w packages/shared
RUN npm run build -w packages/ai
RUN npm run build -w packages/server
RUN npm run build -w packages/client

# ------------------------------------------------------------
# Stage 2 — Runtime
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm-slim

LABEL org.opencontainers.image.source="https://github.com/thawn/MOO-online"

RUN apt-get update && apt-get install -y --no-install-recommends shared-mime-info && rm -rf /var/lib/apt/lists/* && \
    groupadd -r app && useradd -r -g app -d /app app

WORKDIR /app

# Copy compiled outputs
COPY --from=build /build/packages/shared/dist ./packages/shared/dist
COPY --from=build /build/packages/ai/dist ./packages/ai/dist
COPY --from=build /build/packages/server/dist ./packages/server/dist
COPY --from=build /build/packages/server/db/schema.sql ./packages/server/db/schema.sql

# Copy client build as static assets
COPY --from=build /build/packages/client/dist ./public

# Copy node_modules (includes compiled native .node binaries)
COPY --from=build /build/node_modules ./node_modules

# Copy workspace manifests (dependency resolution at runtime)
COPY --from=build /build/package.json ./package.json
COPY --from=build /build/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /build/packages/ai/package.json ./packages/ai/package.json
COPY --from=build /build/packages/server/package.json ./packages/server/package.json

USER app

ENV HOST=0.0.0.0
ENV PORT=3000
ENV DB_DRIVER=mysql

EXPOSE 3000

CMD ["node", "packages/server/dist/index.js"]
