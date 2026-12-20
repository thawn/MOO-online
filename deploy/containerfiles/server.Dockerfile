# syntax=docker/dockerfile:1
# ------------------------------------------------------------
# Stage 1: deps — all dependencies (build + dev)
# Cached unless package-lock.json / workspace manifests change
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm AS deps

RUN apt-get update && apt-get install -y --no-install-recommends python3 g++ make && rm -rf /var/lib/apt/lists/*

WORKDIR /build

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/ai/package.json ./packages/ai/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/

RUN --mount=type=cache,target=/root/.npm npm ci

# ------------------------------------------------------------
# Stage 2: deps-prod — production-only dependencies (for runtime)
# Prunes devDependencies in place instead of a second npm ci
# ------------------------------------------------------------
FROM deps AS deps-prod

# --omit=dev installs only production dependencies; remove unused sharp musl variants
RUN npm prune --omit=dev && \
    rm -rf \
        node_modules/@img/sharp-linuxmusl-* \
        node_modules/@img/sharp-libvips-linuxmusl-*

# ------------------------------------------------------------
# Stage 3: build — compile source (per-package cache-friendly)
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm AS build

WORKDIR /build

COPY --from=deps /build/ ./

# Static assets are needed by the client build (symlinked into public/) and
# by the server galaxy generator at runtime.
COPY assets/images ./assets/images

# schema.sql is required by @mooo/shared codegen.
COPY packages/server/db/schema.sql ./packages/server/db/schema.sql

COPY packages/shared ./packages/shared
RUN npm run build -w packages/shared

COPY packages/ai ./packages/ai
RUN npm run build -w packages/ai

COPY packages/server ./packages/server
RUN npm run build -w packages/server

COPY packages/client ./packages/client
RUN npm run build -w packages/client

# ------------------------------------------------------------
# Stage 4 — Runtime
# Layers ordered least- to most-frequently changing
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm-slim

LABEL org.opencontainers.image.source="https://github.com/thawn/MOO-online"

RUN apt-get update && apt-get install -y --no-install-recommends shared-mime-info && rm -rf /var/lib/apt/lists/* && \
    groupadd -r app && useradd -r -g app -d /app app

WORKDIR /app

# ---------- Layer 1: static assets (from context, change rarely) ----------
# Client-served images
COPY assets/images/planets ./public/images/planets
COPY assets/images/stars ./public/images/stars
COPY packages/client/public/galaxy_map.jpg ./public/galaxy_map.jpg

# Galaxy map needed by the server-side galaxy generator at runtime
COPY assets/images/galaxy_maps ./assets/images/galaxy_maps

# ---------- Layer 2: production node_modules (changes on dep updates) ----------
COPY --from=deps-prod /build/node_modules ./node_modules

# ---------- Layer 3: workspace manifests (change rarely) ----------
COPY --from=build /build/package.json ./package.json
COPY --from=build /build/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /build/packages/ai/package.json ./packages/ai/package.json
COPY --from=build /build/packages/server/package.json ./packages/server/package.json

# ---------- Layer 4: compiled code & config (changes when code changes) ----------
COPY --from=build /build/packages/shared/dist ./packages/shared/dist
COPY --from=build /build/packages/ai/dist ./packages/ai/dist
COPY --from=build /build/packages/server/dist ./packages/server/dist
COPY --from=build /build/packages/server/db/schema.sql ./packages/server/db/schema.sql

# ---------- Layer 5: client app shell (changes on client builds) ----------
COPY --from=build /build/packages/client/dist/index.html ./public/index.html
COPY --from=build /build/packages/client/dist/assets ./public/assets

USER app

ENV HOST=0.0.0.0
ENV PORT=3000
ENV DB_DRIVER=mysql

EXPOSE 3000

CMD ["node", "packages/server/dist/index.js"]
