# Nimbus Console architecture

## Current pilot

Nimbus is a native macOS coding workspace with invite-only accounts and a hosted APINET relay. Each account has an individual RUB balance and a ledger. There are no subscriptions or payments yet: the owner grants pilot credits, while model usage is charged against each user's own balance.

The first workflow is local. Nimbus's own coding agent works inside a selected Mac project folder and asks before executing shell commands. It does not launch Claude Code CLI for local projects. The older SSH/Claude Code mode remains a separate prototype.

## Components and request path

```mermaid
flowchart LR
  UI[React UI in Electron] -->|REST / WebSocket| Local[Loopback local service]
  UI -->|Login and invite registration via IPC| Main[Electron main process]
  Main -->|HTTPS /v1/auth/*| API[Nimbus hosted API]
  Main -->|Encrypted session via control route| Local
  Local -->|User bearer token + prompt and code context| API
  API -->|Reserve, settle, or refund user credits| DB[(Postgres: users, wallets, ledger, reservations)]
  Local -->|Explicitly approved, filtered project snapshot| API
  API -->|Persistent background queue and isolated workspace| DB
  API -->|Background task turns| APINET
  API -->|Server-side APINET credential| APINET[APINET gateway]
  APINET -->|Model request| Provider[Configured model provider]
  Local -->|Scoped file tools| Files[Project folder on Mac]
```

1. The Electron main process sends sign-in credentials to the configured Nimbus API, receives a session token, encrypts it with macOS `safeStorage`, and synchronizes it to the local service over a loopback-only control route.
2. The renderer receives public account information, including the user's remaining balance. It never receives the bearer token or APINET key.
3. The local service sends model requests to Nimbus `/v1/messages`. Nimbus checks the user's balance, reserves an estimate, adds the APINET key server-side, and streams the response. Afterward it charges reported token usage and returns unused reserved credits.
4. Local file tools operate in the selected project folder. Project data, chat history, and server profiles are stored in account-specific directories.
5. An owner creates a one-time invite with a starting balance, or grants additional credits to an account. Invite codes expire after seven days and are only returned when created.
6. For an explicitly started background task, the local service filters a text-only project snapshot and uploads it to the authenticated API. The hosted worker edits only that isolated copy, charges each APINET turn against the account wallet, and retains the result for seven days. Nimbus can save changed files to a separate folder on the Mac after the user returns; the worker never writes back to the original project.

## Hosted API

`services/nimbus-api/` contains:

- `src/nimbus-identity.mjs`: password hashing, sessions, invite consumption, per-user wallet ledger, owner grants, and model request reservations.
- `src/nimbus-api.mjs`: login/registration, owner account management, model catalog, and streaming APINET relay with balance settlement.
- `src/nimbus-background-jobs.mjs`: PostgreSQL-backed worker, cancellation, isolated file tools, usage billing, and result retention.
- `server.mjs`: Node entry point using `DATABASE_URL`, `APINET_API_KEY`, and model rate configuration.
- `migrations/002_identity_gateway.sql`: Nimbus accounts, wallets, invitations, sessions, request reservations, and wallet ledger.
- `migrations/005_background_jobs.sql`: persistent job queue, project snapshots, progress, and isolated result files.
- `migrations/006_background_job_project_scope.sql`: associates each job with the exact local project identifier.
- `compose.yaml` and `Caddyfile`: API, private Postgres, and HTTPS reverse proxy; `deploy-vps.sh` prepares a clean VPS deployment without copying a local `.env` file.

Only the hosted Nimbus environment has `APINET_API_KEY`. Per-model input/output rates are explicitly configured in integer kopecks per million tokens. A model without a configured rate is hidden. Nimbus reserves based on serialized request size and maximum output tokens, then settles on gateway-reported token usage. If an interrupted stream has no usage data, the reservation is kept for later reconciliation. No model rates are guessed in the repository.

Deployment requires PostgreSQL, applying migrations, the hosted API, valid TLS, secret-manager values, and a reachable HTTPS origin. None is provisioned by this repository. See `services/nimbus-api/README.md`.

## Data and secret boundaries

| Data | Where it lives | Handling |
|---|---|---|
| APINET account key | Nimbus hosted environment | Server-side secret; never sent to desktop |
| Nimbus password | Login request only | Scrypt hash stored in Postgres |
| Nimbus bearer token | Hosted API stores SHA-256 digest; Mac stores encrypted token | Opaque 30-day session, revocable on sign-out |
| Invite code | Shown once by owner; hosted API stores SHA-256 digest | One-time, seven-day expiry |
| Account balance and wallet ledger | Hosted Postgres | Separate per user; grants, reservations, charges, and refunds are recorded |
| Project files and chat messages | Local Mac, under account-scoped local directory | Files remain local except relevant context sent for a model request |
| Background task snapshot and changed files | Hosted Postgres, per Nimbus account | Uploaded only after a user starts a job; up to 1.5 MB of filtered text; removed after seven days |
| SSH server profile | Local Mac, account-scoped | Existing SSH prototype data |
| Model prompts and returned content | Transient Nimbus API/APINET request path | Not written to Nimbus Postgres by this service; upstream privacy and retention terms apply |

The packaged Electron window uses context isolation and sandboxing, and local service endpoints bind to `127.0.0.1`. The app saves session tokens through `safeStorage`; older local APINET credential files are deleted on first launch of this version.

## Pilot limitations

- No payment provider, checkout, subscription, automatic top-up, or cash refunds.
- Background jobs send the selected snapshot and task to APINET and the selected model provider. They have no shell/network tools, run at most two hours and 40 model turns, and stop at a user-selected spending cap. Results must be reviewed and saved separately on the Mac.
- Owner-granted credits are Nimbus pilot accounting units. The owner separately funds and reconciles the shared APINET account.
- No email verification, password recovery, invite revocation, or member suspension UI.
- A model call without reported token usage can leave a reservation pending/unknown; an admin reconciliation workflow is not yet provided.
- The API needs production TLS termination, database backup/restore, monitoring, key rotation, rate review, and a data-retention policy.
- Keep access invite-only until APINET and upstream provider terms and data processing are confirmed.

## Existing remote prototype

The separate remote mode still uses SSH to run Claude Code CLI on a server and uses that server's own Claude Code login. It is not part of the local APINET relay and is not billed to Nimbus balances. The separate proxys.world purchase core also remains unmounted.
