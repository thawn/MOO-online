# ------------------------------------------------------------
# Stage 1 — Build the full workspace
# ------------------------------------------------------------
FROM docker.io/library/node:24-alpine AS build

# Build tools needed for native modules (better-sqlite3, sharp)
RUN apk add --no-cache python3 g++ make

WORKDIR /build

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/ai/package.json ./packages/ai/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/

# Force native modules to compile from source (Alpine uses musl, not glibc)
ENV BUILD_FROM_SOURCE=1

RUN npm ci

COPY . .

# codegen + compile shared → ai → server
RUN npm run codegen -w packages/shared
RUN npm run build -w packages/shared
RUN npm run build -w packages/ai
RUN npm run build -w packages/server

# ------------------------------------------------------------
# Stage 2 — Runtime
# ------------------------------------------------------------
FROM docker.io/library/node:24-alpine

LABEL org.opencontainers.image.source="https://github.com/thawn/MOO-online"

# shared-mime-info needed by sharp at runtime
RUN apk add --no-cache shared-mime-info && \
    addgroup -S app && adduser -S app -G app

WORKDIR /app

# Copy compiled outputs
COPY --from=build /build/packages/shared/dist ./packages/shared/dist
COPY --from=build /build/packages/ai/dist ./packages/ai/dist
COPY --from=build /build/packages/server/dist ./packages/server/dist
COPY --from=build /build/packages/server/db/schema.sql ./packages/server/db/schema.sql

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
