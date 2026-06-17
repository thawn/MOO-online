# ------------------------------------------------------------
# Stage 1 — Build the client SPA
# ------------------------------------------------------------
FROM docker.io/library/node:20-alpine AS build

WORKDIR /build

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/client/package.json ./packages/client/

# --ignore-scripts skips native module build (better-sqlite3, sharp) —
# not needed for building the client SPA.
RUN npm ci --ignore-scripts

COPY . .

# codegen + compile shared, then build client
RUN npm run codegen -w packages/shared
RUN npm run build -w packages/shared
RUN npm run build -w packages/client

# ------------------------------------------------------------
# Stage 2 — Caddy + static files
# ------------------------------------------------------------
FROM docker.io/library/caddy:alpine

LABEL org.opencontainers.image.source="https://github.com/thawn/MOO-online"

COPY --from=build /build/packages/client/dist /usr/share/caddy
COPY Caddyfile /etc/caddy/Caddyfile

EXPOSE 80 443 443/udp

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
