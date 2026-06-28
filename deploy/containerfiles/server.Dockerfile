# ------------------------------------------------------------
# Stage 1: deps — all dependencies (build + dev)
# Cached unless package-lock.json changes
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm AS deps

RUN apt-get update && apt-get install -y --no-install-recommends python3 g++ make && rm -rf /var/lib/apt/lists/*

WORKDIR /build

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/ai/package.json ./packages/ai/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/

RUN npm ci

# ------------------------------------------------------------
# Stage 2: deps-prod — production-only dependencies (for runtime)
# Prunes devDependencies to keep the final image small
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm AS deps-prod

WORKDIR /build

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/ai/package.json ./packages/ai/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/

# --omit=dev skips devDependencies; sharp only installs for the target platform
RUN npm ci --omit=dev && \
    rm -rf \
        node_modules/@sveltejs node_modules/@types \
        node_modules/magic-string node_modules/axobject-query \
        node_modules/obliterator node_modules/undici-types \
        node_modules/@img/sharp-linuxmusl-* \
        node_modules/@img/sharp-libvips-linuxmusl-*

# ------------------------------------------------------------
# Stage 3: build — compile source (rebuilt on every code change)
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm AS build

WORKDIR /build

COPY --from=deps /build/ ./
COPY . .

# codegen + compile shared → ai → server + client
RUN npm run codegen -w packages/shared
RUN npm run build -w packages/shared
RUN npm run build -w packages/ai
RUN npm run build -w packages/server
RUN npm run build -w packages/client

# ------------------------------------------------------------
# Stage 4 — Runtime
# ------------------------------------------------------------
FROM docker.io/library/node:24-bookworm-slim

LABEL org.opencontainers.image.source="https://github.com/thawn/MOO-online"

RUN apt-get update && apt-get install -y --no-install-recommends shared-mime-info && rm -rf /var/lib/apt/lists/* && \
    groupadd -r app && useradd -r -g app -d /app app

WORKDIR /app

# ---------- Layer 1: static assets & client build (changes least often) ----------

# Client build output served as static files at /
COPY --from=build /build/packages/client/dist ./public

# Galaxy map needed by the server-side galaxy generator at runtime
COPY --from=build /build/assets/images/galaxy_maps ./assets/images/galaxy_maps

# ---------- Layer 2: node_modules (production only, changes on dep updates) ----------
COPY --from=deps-prod /build/node_modules ./node_modules

# ---------- Layer 3: compiled code & config (changes every build) ----------
COPY --from=build /build/packages/shared/dist ./packages/shared/dist
COPY --from=build /build/packages/ai/dist ./packages/ai/dist
COPY --from=build /build/packages/server/dist ./packages/server/dist
COPY --from=build /build/packages/server/db/schema.sql ./packages/server/db/schema.sql

# Workspace manifests for runtime dependency resolution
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
