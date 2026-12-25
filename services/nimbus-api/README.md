# Nimbus hosted API

This service hosts Nimbus accounts, member RUB balances, the owner's APINET-backed balance, and the APINET model relay. It is separate from the Electron app and from the existing proxys.world commerce core. The desktop app must be configured with this API's HTTPS origin before sign-in can work.

## Hosted setup

For a pilot on a clean Ubuntu or Debian VPS, use the supplied Docker Compose deployment. It includes the API, a private PostgreSQL container, and Caddy for HTTPS. An IPv4 address is enough; no domain name is required if the VPS has a stable public IP and ports 80/443 are reachable. Allow SSH from your address and inbound 80/443 in the VPS firewall.

From the project root, run `services/nimbus-api/deploy-vps.sh root@server [ssh-port]`. The script installs Docker from Docker's official apt repository if needed, builds and publishes the frontend, syncs the versioned Compose and Caddy files (excluding `.env`), opens `.env` for editing only on first setup, applies the Nimbus migrations, starts the containers, and checks the API health route through HTTPS. Re-running it applies the repository's current configuration while preserving server secrets. It does not change firewall rules. Do not point it at a host with an existing web service unless you have prepared a separate domain/reverse-proxy route; Caddy needs ports 80/443.

```sh
cp deploy.env.example .env
chmod 600 .env
# Edit .env with a random database password, APINET key, owner credentials,
# Caddy contact email, server IP, and reviewed model rates.
docker compose up -d db
for migration in 002_identity_gateway.sql 003_cache_tokens.sql 004_payments.sql 005_background_jobs.sql 006_background_job_project_scope.sql 007_apinet_owner_balance.sql 008_model_rates.sql 009_model_rate_cache_tiers.sql 010_chats.sql 011_background_jobs_enhancements.sql 012_email_verification.sql 013_session_security.sql 014_improve_payments.sql 015_project_trackers.sql 016_wallet_transaction_history.sql; do
  docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "migrations/$migration"
done
docker compose up -d --build
curl -fsS "https://$NIMBUS_PUBLIC_HOST/health"
```

Keep migrations as an explicit deployment step; the API does not run them automatically. `008_model_rates.sql` enables owner-managed token rates; `009_model_rate_cache_tiers.sql` adds 5-minute and 1-hour cache-write rates and cache-read rates. `001_proxy_commerce.sql` is for the separate proxy-purchase schema and is not required for Nimbus accounts or model billing.

The Compose file does not publish PostgreSQL or the API port. Only Caddy exposes 80/443. Configure the VPS firewall to permit SSH from your own address and inbound 80/443; keep the database private. Keep the `caddy-data` volume so Caddy can renew certificates after restarts.

For bare-IP HTTPS, the included Caddyfile requests Let's Encrypt's `shortlived` ACME profile. IP-address certificates last about 160 hours, so Caddy must stay running to renew them automatically. Caddy 2.11 or newer is required for IP-address certificates.

Set deployment secrets and configuration:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string; use TLS for a remote database |
| `APINET_API_KEY` | Server-side model-gateway credential; never set this in the desktop app. The key must allow querying its owner's APINET quota. |
| `APINET_RUB_PER_USD` | APINET account-credit conversion to RUB (defaults to `30`; update if the APINET top-up conversion changes) |
| `NIMBUS_OWNER_BALANCE_CHECK` | Set to `true` to pre-check the owner's APINET quota. Default `false` skips Nimbus's pre-request balance gate; APINET still rejects requests when its account has insufficient funds. |
| `NIMBUS_OWNER_EMAIL` | Email for the initial owner account |
| `NIMBUS_OWNER_PASSWORD` | Initial owner password; at least 12 characters |
| `PORT` | Listen port; defaults to `8080` |
| `NIMBUS_TRUST_PROXY_HOPS` | Number of trusted reverse-proxy hops used to read the client IP |
| `NIMBUS_ALLOWED_MODELS` | Optional comma-separated APINET model allowlist |
| `NIMBUS_MODEL_RATES` | Initial JSON map from model ID to Nimbus input/output rates in integer kopecks per million tokens; image models may instead use `imageKopecksPerImage`. Owner changes made in the app are stored in PostgreSQL and override token rates from this map. |

Token rates look like `{"claude-sonnet-5-5":{"inputKopecksPerMillion":123,"outputKopecksPerMillion":456}}`. For image generation, configure `imageKopecksPerImage` on the image model. The APINET storefront currently lists `black-forest-labs/FLUX.1-schnell` at $0.0135/request; using Top-up credit at 30 ₽/$ plus the selected 20% margin gives 49 kopecks/image after rounding. Merge this into the existing rates; the detailed calculation is in `RATE_CALCULATION.md`. An image model without a configured per-image rate cannot generate images or charge a user.

An image rate means Nimbus can price and reserve the request; it does not prove that APINET has enabled the upstream model. APINET currently rejects `black-forest-labs/FLUX.1-schnell` with a dedicated-endpoint requirement. Create and enable that model endpoint in APINET before promising raster generation. When APINET returns this error, Nimbus releases the image reservation and does not call the text model again just to paraphrase the failure.

Copy `deploy.env.example` to `.env` for the Compose deployment and protect it with mode `600`; put real values in a secret manager when available. Owner bootstrap creates one owner account. By default the owner balance check is disabled so Nimbus does not reject a request based on an unavailable or conservative APINET quota estimate; APINET remains responsible for the actual charge and can reject requests when funds are insufficient. Set `NIMBUS_OWNER_BALANCE_CHECK=true` only when the APINET key has “Allow querying user quota” enabled. Owner requests do not debit the owner's separate Nimbus wallet. Member balances remain separate Nimbus credits. Changing `NIMBUS_OWNER_PASSWORD` after account creation does not reset the stored password. Do not expose the Node port directly to the public internet; Compose keeps it private behind Caddy.

## Pilot flow

- `POST /v1/auth/login` accepts `{ "email", "password" }`.
- `POST /v1/auth/register` accepts `{ "email", "password", "inviteCode" }`; there is no open registration.
- `GET /v1/me` returns the signed-in account and its RUB balance; for the owner it reads the available APINET account quota.
- `POST /v1/auth/logout` revokes that session token.
- Owner-only `POST /v1/admin/invitations` accepts `{ "initialBalanceKopecks": 50000 }`. It creates a one-time invite with an initial balance (500 ₽ in this example); the code expires after seven days and is displayed once.
- Owner-only `GET /v1/admin/invitations` returns invite status, never the original code.
- Owner-only `GET /v1/admin/users` returns accounts and balances.
- Owner-only `POST /v1/admin/users/:id/credits` accepts `{ "amountKopecks": 10000 }` to add 100 ₽ to that user's balance. Every grant is recorded in the ledger.
- Owner-only `PUT /v1/admin/models/:modelId` saves reviewed input/output prices and the enabled flag to PostgreSQL. The owner can use the model pricing panel in Nimbus Console.
- `GET /v1/models` and streaming `POST /v1/messages` relay the authenticated user's request to APINET. The APINET key is added server-side and is never returned to the client.

Apply migrations `008_model_rates.sql` and `009_model_rate_cache_tiers.sql` before using owner-managed pricing. The API keeps `NIMBUS_MODEL_RATES` as the initial/default configuration; a rate saved by the owner takes precedence and survives container restarts. Owner-managed models require input, output, 5-minute cache-write, 1-hour cache-write, and cache-read prices before they can be enabled. Split cache usage is billed from the matching usage fields and stored separately for reconciliation.

## Background jobs

The API runs one queue worker in the API process. `POST /v1/background-jobs` creates an account-scoped job with a project name, prompt, model, text-file snapshot, maximum runtime (60–7,200 seconds), maximum iterations (1–40), and spend cap (100–25,000 kopecks). The worker claims queued jobs with PostgreSQL row locks, calls the configured APINET model, and bills each turn through the same wallet reservation and usage-settlement path as `/v1/messages`.

- `GET /v1/background-jobs` lists up to 50 unexpired jobs for the authenticated account.
- `GET /v1/background-jobs/:id` returns job progress and changed file contents.
- `POST /v1/background-jobs/:id/cancel` requests cancellation after the current model call.

The worker has no shell, network, image, or arbitrary command tools. It can only list, read, search, and write files in the uploaded snapshot. It never writes to the Mac project. Nimbus removes expired job rows and snapshots after seven days. The app limits each account to two active jobs and ten launches per day; this deployment runs a single worker process, so jobs execute one at a time.

Starting a job uploads up to 500 UTF-8 text files, at most 180 KB each and 1.5 MB total, from the selected local project to the Nimbus VPS. Hidden files/directories, common build/dependency folders, binary files, environment files, and files that match common private-key or API-token patterns are excluded. The prompt and included code are sent through APINET to the selected model provider. The user must explicitly start the upload. The result remains an isolated server snapshot until the user saves it into a separate `Nimbus Background Results/<job-id>` folder on the Mac; the original files are not overwritten. Users should review the saved changes before copying them into the project.

Each job stops at the first of its runtime limit, iteration limit, spend cap, available-balance limit, explicit cancellation, or model error. The spend cap is a maximum, not an upfront debit; actual token usage is charged per turn. If a request is interrupted before usage is returned, Nimbus retains that request's reservation for later reconciliation, matching normal streaming requests. A VPS restart marks active jobs failed rather than replaying a potentially billed model call.

Migration `005_background_jobs.sql` creates the persistent queue and isolated workspace storage. Migration `006_background_job_project_scope.sql` associates each result with the exact local project ID. Migration `007_apinet_owner_balance.sql` separates APINET-funded owner reservations from member Nimbus wallets. Migrations `008` and `009` store owner-managed model token prices, including separate cache tiers. Apply the migrations before starting the updated API. The `deploy-vps.sh` script applies migrations `002` through `009` before rebuilding the API.

Before each model request, Nimbus conservatively estimates input tokens at two UTF-8 bytes per token and reserves for that estimate plus the maximum output token count. JSON byte size is not treated as token count. Context estimates above 2,000,000 tokens are rejected with HTTP 413. Once APINET returns token usage, Nimbus settles the request at the configured per-model rate and refunds the unused reservation. Owner reservations use the live APINET account balance and are coordinated in PostgreSQL across concurrent requests; member requests use the Nimbus wallet. If a stream ends before usage can be read, its reservation is kept as unknown and continues to reduce spendable balance until reconciled.

Member credits are pilot accounting units in rubles. There is no checkout or payment collection. A member cannot spend below zero. Owner balance is read from APINET's New API compatible `/api/usage/token/` endpoint and converted from quota units using `/api/status` and `APINET_RUB_PER_USD`. The APINET key must permit user-quota queries; without that setting Nimbus will show a setup error and block owner requests rather than assume funds.

## Security and launch limits

The service hashes passwords with scrypt, stores only hashes of opaque session and invite tokens, requires a 12-character minimum password, rate-limits sign-in and registration attempts per source IP, bounds JSON requests to 4 MB, caps output at 8,192 tokens per upstream call, locks wallet rows during balance changes, and checks the balance before relaying model calls. It does not persist prompt bodies. Configure TLS, reverse-proxy request redaction, database backups, secret rotation, monitoring, and source IP forwarding carefully. Set `NIMBUS_TRUST_PROXY_HOPS` only for known trusted reverse proxies. Application logs must never include request bodies, bearer tokens, invite codes, passwords, or APINET credentials.

This first pilot has no email verification, password recovery, payment provider, automatic balance top-up, provider-bill reconciliation, or account suspension UI. Limit invitations to trusted users and review balance/reservation records. Resolve upstream provider commercial terms and data-processing terms before enabling public or paid access.

## API package composition

`src/nimbus-identity.mjs` exports `createNimbusIdentity(pool)`. `src/nimbus-api.mjs` exports `createNimbusApi({ identity, apinetKey, modelRates, ... })` for a host that supplies its own Postgres pool and secret manager. `server.mjs` is a small single-process deployment entry point.

## Separate proxy-purchase core

The proxys.world adapter, proxy quote/order lifecycle, and Postgres repository in `src/proxys-world-client.mjs`, `src/proxy-commerce.mjs`, and `src/postgres-proxy-repository.mjs` are not mounted by this hosted API. Proxy purchases remain disabled until a payment adapter, provider contract approval, and separate launch review are in place.
