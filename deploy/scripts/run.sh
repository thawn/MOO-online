#!/bin/bash
# run.sh — all-in-one: setup root port forward + deploy MOO Online
# Usage: ./run.sh [image-tag]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "=== MOO Online Quick Deploy ==="
echo ""

# Load .env
ENV_FILE="$SCRIPT_DIR/.env"
if [ -f "$ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1091
    source "$ENV_FILE"
    set +a
fi

# Step 1: root port forward (one-time)
echo "--- Step 1: Setting up root port forward (443 -> 4443) ---"
echo "(Will prompt for sudo password)"
sudo bash "$SCRIPT_DIR/setup_ports.sh"
echo ""

# Step 2: deploy
IMAGE_TAG="${1:-latest}"
echo "--- Step 2: Deploying containers (tag: ${IMAGE_TAG}) ---"
bash "$SCRIPT_DIR/deploy.sh" "$IMAGE_TAG"
