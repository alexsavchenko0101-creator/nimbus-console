#!/usr/bin/env bash
set -euo pipefail

service_dir="$(cd "$(dirname "$0")" && pwd)"
project_dir="$(cd "$service_dir/../.." && pwd)"
target="${1:-}"
ssh_port="${2:-22}"
remote_dir="/opt/nimbus-api"

if [[ -z "$target" || ! "$target" =~ ^([[:alnum:]_.-]+@)?[[:alnum:].-]+$ || ! "$ssh_port" =~ ^[0-9]{1,5}$ || "$ssh_port" -lt 1 || "$ssh_port" -gt 65535 ]]; then
  echo "Usage: $0 user@server-ip-or-host [ssh-port]" >&2
  echo "Use a clean VPS, or verify an existing host has room and a non-conflicting HTTPS route." >&2
  exit 2
fi
if [[ "$target" != root@* ]]; then
  echo "Connect as root on the new VPS so the script can install Docker and configure /opt/nimbus-api." >&2
  exit 2
fi
command -v ssh >/dev/null || { echo "Install OpenSSH client first." >&2; exit 1; }
command -v rsync >/dev/null || { echo "Install rsync first." >&2; exit 1; }
command -v npm >/dev/null || { echo "Install Node.js and npm first." >&2; exit 1; }
desktop_version="$(node -p "require('$project_dir/package.json').version")"
release_asset="Nimbus-Console-${desktop_version}-arm64.dmg"
release_path="$project_dir/release/$release_asset"
if [[ ! -f "$release_path" ]]; then
  echo "Missing $release_path. Build the macOS arm64 release first with npm run desktop:mac." >&2
  exit 1
fi

echo "Building the Nimbus frontend for Caddy."
(cd "$project_dir" && npm run build)

echo "Checking the clean VPS and installing Docker Engine if needed."
ssh -p "$ssh_port" "$target" 'bash -s' <<'REMOTE'
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then
  echo "Log in as root to provision this clean VPS." >&2
  exit 1
fi
if command -v docker >/dev/null && docker compose version >/dev/null 2>&1; then
  exit 0
fi
. /etc/os-release
case "$ID" in
  ubuntu)
    docker_repo="https://download.docker.com/linux/ubuntu"
    docker_suite="${UBUNTU_CODENAME:-$VERSION_CODENAME}"
    ;;
  debian)
    docker_repo="https://download.docker.com/linux/debian"
    docker_suite="$VERSION_CODENAME"
    ;;
  *)
    echo "Use a supported Ubuntu or Debian VPS image." >&2
    exit 1
    ;;
esac
apt-get update
apt-get install -y ca-certificates curl rsync
install -m 0755 -d /etc/apt/keyrings
curl -fsSL "$docker_repo/gpg" -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
printf 'Types: deb\nURIs: %s\nSuites: %s\nComponents: stable\nArchitectures: %s\nSigned-By: /etc/apt/keyrings/docker.asc\n' \
  "$docker_repo" "$docker_suite" "$(dpkg --print-architecture)" > /etc/apt/sources.list.d/docker.sources
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker compose version
REMOTE

echo "Copying Nimbus API files to $target:$remote_dir (the remote .env is excluded)."
ssh -p "$ssh_port" -o ConnectTimeout=8 "$target" "mkdir -p '$remote_dir'"
rsync -az \
  -e "ssh -p $ssh_port -o ConnectTimeout=8" \
  --exclude='.env' \
  --exclude='node_modules/' \
  --exclude='.git/' \
  --exclude='*.log' \
  "$service_dir/" "$target:$remote_dir/"

echo "Publishing frontend files to /var/www/nimbus-console/dist."
ssh -p "$ssh_port" -o ConnectTimeout=8 "$target" "mkdir -p /var/www/nimbus-console/dist /var/www/nimbus-console/releases"
rsync -az \
  -e "ssh -p $ssh_port -o ConnectTimeout=8" \
  "$project_dir/dist/" "$target:/var/www/nimbus-console/dist/"
echo "Publishing the macOS arm64 release asset to the server."
rsync -az \
  -e "ssh -p $ssh_port -o ConnectTimeout=8" \
  "$release_path" "$target:/var/www/nimbus-console/releases/"

echo "Preparing the remote environment file (existing secrets are preserved)."
ssh -p "$ssh_port" -t "$target" "cd '$remote_dir' && if [ ! -f .env ]; then cp deploy.env.example .env && chmod 600 .env && vi .env; fi"

echo "Applying the Nimbus API migrations and starting the API."
ssh -p "$ssh_port" "$target" 'bash -s' <<'REMOTE'
set -euo pipefail
cd /opt/nimbus-api
docker compose config --quiet
docker compose up -d db
apply_migration() {
  local migration="$1"
  echo "Applying $migration"
  docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "migrations/$migration"
}
db_query() {
  local query="$1"
  docker compose exec -T db sh -c 'psql -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' sh "$query" </dev/null
}
for migration in 002_identity_gateway.sql 003_cache_tokens.sql 004_payments.sql 005_background_jobs.sql 006_background_job_project_scope.sql 007_apinet_owner_balance.sql 008_model_rates.sql 009_model_rate_cache_tiers.sql 010_chats.sql; do
  apply_migration "$migration"
done
job_constraint_present="$(db_query "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nimbus_background_jobs_webhook_url_check');")"
if [[ "$job_constraint_present" != "t" ]]; then
  apply_migration 011_background_jobs_enhancements.sql
fi
email_verified_column_present="$(db_query "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'nimbus_users' AND column_name = 'email_verified');")"
if [[ "$email_verified_column_present" != "t" ]]; then
  apply_migration 012_email_verification.sql
fi
docker compose build api
docker compose up -d api
REMOTE

echo "Recreating Caddy so its read-only bind mount picks up the versioned Caddyfile."
ssh -p "$ssh_port" "$target" "cd '$remote_dir' && docker compose up -d --force-recreate caddy && docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile"

echo "Waiting for HTTPS health check."
ssh -p "$ssh_port" "$target" "cd '$remote_dir' && PUBLIC_HOST=\$(awk -F= '\$1==\"NIMBUS_PUBLIC_HOST\" {print \$2; exit}' .env) && for attempt in \$(seq 1 24); do if curl --silent --show-error --fail --resolve \"\$PUBLIC_HOST:443:127.0.0.1\" \"https://\$PUBLIC_HOST/health\" >/dev/null; then echo \"Nimbus API is ready: https://\$PUBLIC_HOST\"; exit 0; fi; sleep 5; done; docker compose ps; docker compose logs --tail 40 api caddy; exit 1"
