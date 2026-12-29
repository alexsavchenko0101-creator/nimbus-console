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
deployment_id="$(date -u +%Y%m%dT%H%M%SZ)"
release_checksum_path="${release_path}.sha256"
static_root="/var/www/nimbus-console"
static_stage="$static_root/.deploy-staging/$deployment_id"
if [[ ! -f "$release_path" ]]; then
  echo "Missing $release_path. Build the macOS arm64 release first with npm run desktop:mac." >&2
  exit 1
fi
release_sha256="$(node -e 'process.stdout.write(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex"))' "$release_path")"
printf '%s  %s\n' "$release_sha256" "$release_asset" > "$release_checksum_path"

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
ssh -p "$ssh_port" -o ConnectTimeout=8 "$target" "mkdir -p '$remote_dir' '$static_stage/dist' '$static_stage/releases'"
echo "Saving the current Compose and Caddy configuration as rollback point $deployment_id."
ssh -p "$ssh_port" -o ConnectTimeout=8 "$target" "mkdir -p '$remote_dir/.deploy-backups/$deployment_id' && for file in compose.yaml Caddyfile; do if [ -f '$remote_dir/'\$file ]; then cp -a '$remote_dir/'\$file '$remote_dir/.deploy-backups/$deployment_id/'\$file; else touch '$remote_dir/.deploy-backups/$deployment_id/'\$file.missing; fi; done"
rsync -az \
  -e "ssh -p $ssh_port -o ConnectTimeout=8" \
  --exclude='.env' \
  --exclude='node_modules/' \
  --exclude='.git/' \
  --exclude='.deploy-backups/' \
  --exclude='*.log' \
  "$service_dir/" "$target:$remote_dir/"

echo "Uploading the frontend and release to a staging directory."
rsync -az \
  -e "ssh -p $ssh_port -o ConnectTimeout=8" \
  "$project_dir/dist/" "$target:$static_stage/dist/"
rsync -az \
  -e "ssh -p $ssh_port -o ConnectTimeout=8" \
  "$release_path" "$release_checksum_path" "$target:$static_stage/releases/"

echo "Preparing the remote environment file (existing secrets are preserved)."
ssh -p "$ssh_port" -t "$target" "cd '$remote_dir' && if [ ! -f .env ]; then cp deploy.env.example .env && chmod 600 .env && vi .env; fi"

echo "Applying migrations, replacing API and Caddy, and checking HTTPS health."
ssh -p "$ssh_port" "$target" 'bash -s' -- "$deployment_id" "$desktop_version" "$release_sha256" "$release_asset" <<'REMOTE'
set -euo pipefail
deployment_id="$1"
desktop_version="$2"
release_sha256="$3"
release_asset="$4"
cd /opt/nimbus-api
backup_dir="/opt/nimbus-api/.deploy-backups/$deployment_id"
static_root="/var/www/nimbus-console"
static_backup="$static_root/.deploy-backups/$deployment_id"
static_stage="$static_root/.deploy-staging/$deployment_id"
release_checksum="$release_asset.sha256"
mkdir -p "$static_backup" "$static_root/releases"
if [[ -f .env ]]; then cp -a .env "$backup_dir/.env"; else touch "$backup_dir/.env.missing"; fi
rollback_image="nimbus-api-api:rollback-$deployment_id"
deployment_switched=false
restore_previous_deployment() {
  local status=$?
  if [[ "$status" -eq 0 ]]; then return; fi
  echo "Deployment failed; restoring the saved Compose/Caddy config and previous API image." >&2
  for file in compose.yaml Caddyfile; do
    if [[ -f "$backup_dir/$file" ]]; then cp -a "$backup_dir/$file" "/opt/nimbus-api/$file";
    elif [[ -f "$backup_dir/$file.missing" ]]; then rm -f "/opt/nimbus-api/$file"; fi
  done
  if [[ -f "$backup_dir/.env" ]]; then cp -a "$backup_dir/.env" /opt/nimbus-api/.env;
  elif [[ -f "$backup_dir/.env.missing" ]]; then rm -f /opt/nimbus-api/.env; fi
  if [[ -d "$static_backup/dist" ]]; then rm -rf "$static_root/dist"; mv "$static_backup/dist" "$static_root/dist";
  elif [[ -f "$static_backup/dist.missing" ]]; then rm -rf "$static_root/dist"; fi
  for file in "$release_asset" "$release_checksum"; do
    if [[ -f "$static_backup/$file" ]]; then rm -f "$static_root/releases/$file"; mv "$static_backup/$file" "$static_root/releases/$file";
    elif [[ -f "$static_backup/$file.missing" ]]; then rm -f "$static_root/releases/$file"; fi
  done
  rm -rf "$static_stage"
  if [[ "$deployment_switched" == true ]] && docker image inspect "$rollback_image" >/dev/null 2>&1; then
    docker image tag "$rollback_image" nimbus-api-api:latest
    if docker compose config --quiet; then docker compose up -d --force-recreate api caddy || true; fi
  elif [[ "$deployment_switched" == true ]]; then
    echo "No rollback API image is available; leaving the current containers untouched." >&2
  fi
  docker compose ps || true
  exit "$status"
}
trap restore_previous_deployment EXIT
old_container="$(docker ps --filter label=com.docker.compose.project=nimbus-api --filter label=com.docker.compose.service=api --format '{{.ID}}' | head -n 1)"
if [[ -n "$old_container" ]]; then
  old_image="$(docker inspect --format '{{.Image}}' "$old_container")"
  if docker image inspect "$old_image" >/dev/null 2>&1; then
    docker image tag "$old_image" "$rollback_image"
  else
    echo "The previous API image is missing from the image store; preserving the running container for rollback."
    docker commit "$old_container" "$rollback_image" >/dev/null
  fi
fi
for required in "$static_stage/dist/index.html" "$static_stage/releases/$release_asset" "$static_stage/releases/$release_checksum"; do
  [[ -f "$required" ]] || { echo "Missing staged deployment file: $required" >&2; exit 1; }
done
set_compose_value() {
  local key="$1" value="$2" temp_file
  temp_file="$(mktemp)"
  awk -v key="$key" -v value="$value" 'BEGIN { found = 0 } index($0, key "=") == 1 { if (!found) print key "=" value; found = 1; next } { print } END { if (!found) print key "=" value }' .env > "$temp_file"
  chmod 600 "$temp_file"
  mv "$temp_file" .env
}
set_compose_value NIMBUS_APP_VERSION "$desktop_version"
set_compose_value NIMBUS_APP_SHA256 "$release_sha256"
if [[ -d "$static_root/dist" ]]; then mv "$static_root/dist" "$static_backup/dist"; else touch "$static_backup/dist.missing"; fi
mv "$static_stage/dist" "$static_root/dist"
for file in "$release_asset" "$release_checksum"; do
  if [[ -f "$static_root/releases/$file" ]]; then mv "$static_root/releases/$file" "$static_backup/$file"; else touch "$static_backup/$file.missing"; fi
  mv "$static_stage/releases/$file" "$static_root/releases/$file"
done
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
apply_migration 013_session_security.sql
apply_migration 014_improve_payments.sql
apply_migration 015_project_trackers.sql
apply_migration 016_wallet_transaction_history.sql
docker compose build api
deployment_switched=true
docker compose up -d api
docker compose up -d --force-recreate caddy
docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
PUBLIC_HOST="$(awk -F= '$1==\"NIMBUS_PUBLIC_HOST\" {print $2; exit}' .env)"
ready=false
for attempt in $(seq 1 24); do
  if curl --silent --show-error --fail --resolve "$PUBLIC_HOST:443:127.0.0.1" "https://$PUBLIC_HOST/health" >/dev/null; then ready=true; break; fi
  sleep 5
done
if [[ "$ready" != true ]]; then docker compose ps; docker compose logs --tail 40 api caddy; exit 1; fi
echo "Deployment $deployment_id is healthy: https://$PUBLIC_HOST"
rm -rf "$static_stage"
trap - EXIT
REMOTE
