#!/bin/bash
# deploy-compose.sh — deploy MOO Online with docker compose + Traefik
#
# Usage: ./deploy-compose.sh [image-tag]
#
# Prerequisites:
#   - docker and docker compose plugin installed
#   - .env file in deploy/ directory with all required vars set
#   - Build artifacts (shared/ai/server/client dist) already compiled
#
# This script:
#   1. Copies client build to the static volume mount
#   2. Generates MariaDB init SQL
#   3. Starts the compose stack

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

IMAGE_TAG="${1:-latest}"

# Load .env if it exists
ENV_FILE="$SCRIPT_DIR/.env"
if [ -f "$ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1091
    source "$ENV_FILE"
    set +a
fi

: "${DB_PASSWORD:?ERROR: DB_PASSWORD not set. Create deploy/.env}"
: "${TRAEFIK_CERT_EMAIL:?ERROR: TRAEFIK_CERT_EMAIL not set. Create deploy/.env}"
: "${TRAEFIK_TLS_HOSTNAME:?ERROR: TRAEFIK_TLS_HOSTNAME not set. Create deploy/.env}"

export IMAGE_TAG

echo "=== MOO Online Deploy (docker compose) ==="
echo "  Tag:    ${IMAGE_TAG}"
echo "  Domain: ${TRAEFIK_TLS_HOSTNAME}"
echo ""

# ---- 1. Generate MariaDB init SQL ----
echo "[1/4] Generating MariaDB init script ..."
cat > "$SCRIPT_DIR/db-init.sql" <<EOF
CREATE DATABASE IF NOT EXISTS mooo;
CREATE USER IF NOT EXISTS 'mooo'@'%' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON mooo.* TO 'mooo'@'%';
FLUSH PRIVILEGES;
EOF

# ---- 2. Copy client build to static volume ----
echo "[2/4] Preparing static files ..."
CLIENT_DIST="$PROJECT_ROOT/packages/client/dist"
if [ -d "$CLIENT_DIST" ]; then
    STATIC_DIR="$SCRIPT_DIR/static"
    rm -rf "$STATIC_DIR"
    mkdir -p "$STATIC_DIR"
    cp -r "$CLIENT_DIST"/* "$STATIC_DIR"/
    echo "  Copied Vite build output to deploy/static/"
else
    echo "  WARNING: packages/client/dist not found — static files will not be served"
    echo "  Run: npm run build -w packages/client"
fi

# ---- 3. Pull images ----
echo "[3/4] Pulling images ..."
docker compose -f "$SCRIPT_DIR/docker-compose.traefik.yml" pull --quiet 2>/dev/null || true

# ---- 4. Start stack ----
echo "[4/4] Starting services ..."
docker compose -f "$SCRIPT_DIR/docker-compose.traefik.yml" up -d

echo ""
echo "=== Deploy complete ==="
echo "  URL:    https://${TRAEFIK_TLS_HOSTNAME}"
echo "  Status: docker compose -f deploy/docker-compose.traefik.yml ps"
echo "  Logs:   docker compose -f deploy/docker-compose.traefik.yml logs -f mooo"
echo "  Stop:   docker compose -f deploy/docker-compose.traefik.yml down"
echo ""
