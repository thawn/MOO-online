#!/bin/bash
# setup_ports.sh — root-only: forwards host port 443 → podman network port 4443
set -euo pipefail

echo "=== MOO Online Port Forward Setup (requires root) ==="

if ! command -v socat &>/dev/null; then
    echo "ERROR: socat not found."
    echo "  Debian/Ubuntu: apt install socat"
    echo "  Fedora/RHEL:   dnf install socat"
    exit 1
fi

UNIT_FILE="/etc/systemd/system/mooo-portforward.service"

if [ -f "$UNIT_FILE" ]; then
    echo "Port forward already configured at $UNIT_FILE"
    echo "To reinstall: sudo rm $UNIT_FILE && sudo bash deploy/scripts/setup_ports.sh"
    exit 0
fi

cat > "$UNIT_FILE" <<'EOF'
[Unit]
Description=MOO Online Port Forward 443->4443
After=network.target

[Service]
Type=simple
ExecStart=socat TCP-LISTEN:443,fork,reuseaddr TCP:127.0.0.1:4443
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now mooo-portforward.service

echo "Done. Host port 443 → podman 4443 → Caddy"
