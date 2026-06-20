#!/bin/bash
# deploy-compose.sh — deploy MOO Online with docker compose + Traefik
#
# Usage: ./deploy-compose.sh [image-tag]
#
# Prerequisites:
#   - docker and docker compose plugin installed
#   - .env file in deploy/ directory with all required vars set
#
# The mooo image includes both server and client build.
# This script:
#   1. Generates MariaDB init SQL
#   2. Pulls the specified image tag
#   3. Starts the compose stack (Traefik + MariaDB + mooo)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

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
echo "[1/3] Generating MariaDB init script ..."
cat > "$SCRIPT_DIR/db-init.sql" <<EOF
CREATE DATABASE IF NOT EXISTS mooo;
CREATE USER IF NOT EXISTS 'mooo'@'%' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON mooo.* TO 'mooo'@'%';
FLUSH PRIVILEGES;
EOF

# ---- 2. Pull images ----
echo "[2/3] Pulling images ..."
docker compose -f "$SCRIPT_DIR/../docker-compose.traefik.yml" --env-file "$ENV_FILE" pull --quiet || true

# ---- 3. Start stack ----
echo "[3/3] Starting services ..."
docker compose -f "$SCRIPT_DIR/../docker-compose.traefik.yml" --env-file "$ENV_FILE" up -d

echo ""
echo "=== Deploy complete ==="
echo "  URL:    https://${TRAEFIK_TLS_HOSTNAME}"
echo "  Status: docker compose -f deploy/docker-compose.traefik.yml ps"
echo "  Logs:   docker compose -f deploy/docker-compose.traefik.yml logs -f mooo"
echo "  Stop:   docker compose -f deploy/docker-compose.traefik.yml down"
echo ""
