#!/bin/bash
# deploy.sh — install and start MOO Online as rootless podman quadlets
#
# Usage: ./deploy.sh [image-tag]
#
# Required env vars (set in deploy/scripts/.env or export them):
#   DB_PASSWORD        — MariaDB root + app password
#   CADDY_CERT_EMAIL   — Lets Encrypt admin email
#   CADDY_TLS_HOSTNAME — domain pointing to this server

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
QUADLET_DIR="$SCRIPT_DIR/../quadlets"

IMAGE_TAG="${1:-latest}"
INSTALL_DIR="$HOME/.config/containers/systemd"

# Load .env if it exists
ENV_FILE="$SCRIPT_DIR/.env"
if [ -f "$ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1091
    source "$ENV_FILE"
    set +a
fi

# Required env vars
: "${DB_PASSWORD:?ERROR: DB_PASSWORD not set. Set it in deploy/scripts/.env}"
: "${CADDY_CERT_EMAIL:?ERROR: CADDY_CERT_EMAIL not set. Set it in deploy/scripts/.env}"
: "${CADDY_TLS_HOSTNAME:?ERROR: CADDY_TLS_HOSTNAME not set. Set it in deploy/scripts/.env}"

echo "=== MOO Online Deploy ==="
echo "  Tag:    ${IMAGE_TAG}"
echo "  Domain: ${CADDY_TLS_HOSTNAME}"
echo ""

# ---- 1. Install quadlets ----
echo "[1/7] Installing quadlets ..."
mkdir -p "$INSTALL_DIR"

for quadlet in "$QUADLET_DIR"/*.container "$QUADLET_DIR"/*.network "$QUADLET_DIR"/*.volume; do
    cp "$quadlet" "$INSTALL_DIR/"
done

# ---- 2. Generate mooo.env (shared secrets for all containers) ----
echo "[2/7] Generating environment file ..."
cat > "$INSTALL_DIR/mooo.env" <<EOF
DB_PASSWORD=${DB_PASSWORD}
MARIADB_ROOT_PASSWORD=${DB_PASSWORD}
MARIADB_USER=mooo
MARIADB_PASSWORD=${DB_PASSWORD}
MARIADB_DATABASE=mooo
CADDY_CERT_EMAIL=${CADDY_CERT_EMAIL}
CADDY_TLS_HOSTNAME=${CADDY_TLS_HOSTNAME}
EOF

# ---- 3. Generate mariadb.init.sql ----
echo "[3/7] Generating MariaDB init script ..."
cat > "$INSTALL_DIR/mariadb.init.sql" <<EOF
CREATE DATABASE IF NOT EXISTS mooo;
CREATE USER IF NOT EXISTS 'mooo'@'%' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON mooo.* TO 'mooo'@'%';
FLUSH PRIVILEGES;
EOF

# ---- 4. Generate Caddyfile ----
echo "[4/7] Generating Caddyfile ..."
cat > "$INSTALL_DIR/Caddyfile" <<EOF
${CADDY_TLS_HOSTNAME} {
    root * /usr/share/caddy
    file_server

    encode gzip

    reverse_proxy /api* mooo-server:3000

    log {
        output stdout
        format json
    }
}
EOF

# ---- 5. Patch image tags in quadlets ----
echo "[5/7] Patching image tags ..."
for f in "$INSTALL_DIR"/*.container; do
    sed -i "s|:__TAG__|:${IMAGE_TAG}|" "$f"
done

# ---- 6. Pull container images ----
echo "[6/7] Pulling container images ..."
podman pull "ghcr.io/thawn/mooo-online/server:${IMAGE_TAG}"
podman pull "ghcr.io/thawn/mooo-online/caddy:${IMAGE_TAG}"
podman pull "docker.io/library/mariadb:11"

# ---- 7. Reload systemd and start services ----
echo "[7/7] Starting services ..."
systemctl --user daemon-reload

systemctl --user enable --now mooo.network
systemctl --user enable --now mooo-db-data.volume
systemctl --user enable --now mooo-caddy-data.volume
systemctl --user enable --now mooo-caddy-config.volume
systemctl --user enable --now mooo-db.container

echo "  Waiting for MariaDB to initialize ..."
sleep 5

systemctl --user enable --now mooo-server.container
echo "  Waiting for server to start ..."
sleep 3

systemctl --user enable --now mooo-caddy.container

loginctl enable-linger "$USER" 2>/dev/null || true

echo ""
echo "=== Deploy complete ==="
echo "  URL:    https://${CADDY_TLS_HOSTNAME}"
echo "  Status: systemctl --user status mooo-"
echo "  Logs:   podman logs mooo-server"
echo "          podman logs mooo-caddy"
echo "  Stop:   systemctl --user stop mooo-caddy mooo-server mooo-db"
echo ""
