#!/bin/bash
# Nimbus Console Deployment Script
# Usage: ./deploy.sh [server-ip]

set -e

HOST="${1:-195.208.119.207}"
REMOTE_USER="${REMOTE_USER:-root}"
REMOTE_PATH="/var/www/nimbus-console"
LOCAL_PATH="$(cd "$(dirname "$0")/.." && pwd)"

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Nimbus Console Deployment"
echo "  Target: $REMOTE_USER@$HOST"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Check if host is reachable
echo "→ Checking connection..."
if ! ssh -o ConnectTimeout=5 "$REMOTE_USER@$HOST" "echo ok" >/dev/null 2>&1; then
  echo "✗ Cannot connect to $HOST"
  echo "  Make sure SSH access is configured"
  exit 1
fi
echo "✓ Connected"
echo ""

# Build locally
echo "→ Building locally..."
cd "$LOCAL_PATH"
npm run build
echo "✓ Build complete"
echo ""

# Stage only committed project files plus the fresh frontend build.
DEPLOY_TMP="$(mktemp -d)"
trap 'rm -rf "$DEPLOY_TMP"' EXIT
git archive HEAD | tar -x -C "$DEPLOY_TMP"
cp -R "$LOCAL_PATH/dist" "$DEPLOY_TMP/dist"

# Sync files
echo "→ Syncing files to server..."
rsync -avz \
  --exclude 'node_modules' \
  --exclude 'release' \
  --exclude 'releases' \
  --exclude 'desktop/staging' \
  --exclude '.DS_Store' \
  --progress \
  "$DEPLOY_TMP/" "$REMOTE_USER@$HOST:$REMOTE_PATH/"
echo "✓ Files synced"
echo ""

# Install dependencies and restart on server
echo "→ Installing dependencies on server..."
ssh "$REMOTE_USER@$HOST" << 'ENDSSH'
cd /var/www/nimbus-console
npm install --production
echo "✓ Dependencies installed"

echo ""
echo "→ Restarting service..."
if systemctl is-active --quiet nimbus-console; then
  systemctl restart nimbus-console
  echo "✓ Service restarted"
else
  echo "⚠ Service not running, starting..."
  systemctl start nimbus-console
  echo "✓ Service started"
fi

echo ""
echo "→ Checking service status..."
systemctl status nimbus-console --no-pager || true
ENDSSH

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✓ Deployment complete!"
echo ""
echo "Check the app at: https://$HOST"
echo "Install command: curl -fsSL https://$HOST/install.sh | sh"
echo ""
echo "View logs: ssh $REMOTE_USER@$HOST 'journalctl -u nimbus-console -f'"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
