# Nimbus proxy commerce

## Decision

Nimbus purchases proxies through one Nimbus-owned proxys.world account. Each Nimbus customer receives a separately purchased proxy order. Proxy purchases and renewals are billed separately from the Nimbus Console subscription in the first release.

The provider API key and provider balance stay on the Nimbus backend. They must never be shipped in the macOS app, returned by a Nimbus API, or written to browser storage or logs.

## Current product constraint

Nimbus Console is currently a local-first, single-user macOS app. Its Express service runs on the user's Mac and has no Nimbus user accounts, hosted database, or payment service. It cannot safely hold a shared provider key: a customer could extract it from the app and spend the Nimbus provider balance.

Shared-account purchases therefore require a hosted Nimbus control plane. The desktop app remains responsible for SSH, remote Claude Code, and applying the assigned proxy configuration to the customer's server.

The local desktop source now has a separate outbound Claude proxy setting. It stores the endpoint and username, prompts for the password per connection, routes remote Claude Code through the proxy, and opens the sign-in browser through the same proxy over a temporary SSH forward. A server-only provider adapter, authenticated commerce route registrar, quote/order service, and initial Postgres schema/repository are now in `services/nimbus-api/`. The hosted service is not deployed and the desktop purchase UI is not connected yet.

## Proposed architecture

```mermaid
flowchart LR
  App[Nimbus Console on Mac] -->|TLS, Nimbus user session| API[Nimbus commerce API]
  API --> Auth[User authentication and authorization]
  API --> Billing[Payment authorization and ledger]
  API --> DB[(Nimbus orders database)]
  API --> Provider[proxys.world API]
  Provider -->|separate proxy order| API
  API -->|proxy credentials for this user| App
  App -->|SSH tunnel and proxy setup| Server[Customer's remote server]
  Server -->|Claude Code requests through assigned proxy| Claude[Anthropic]
  App -->|isolated login browser through the same proxy route| Claude
```

The provider key belongs in a server-side secret manager. Customers authenticate to Nimbus, never to the Nimbus proxys.world account.

## Purchase flow

1. Nimbus Console requests the proxy catalog and quote from the Nimbus API.
2. Nimbus shows proxy type, country, term, total customer price, renewal date, and whether the proxy is dedicated. The customer chooses one proxy and explicitly confirms the purchase.
3. The Nimbus API authenticates the customer, checks the quote and account state, then authorizes or reserves customer payment before calling proxys.world.
4. The provider adapter creates one order. It uses a stable idempotency key where supported and records the provider order ID before returning success.
5. Nimbus stores the provider order ID, customer ID, product, term, charged amount, expiry, and encrypted proxy credentials. The order is linked to exactly one Nimbus account.
6. The API returns the proxy endpoint only to that authenticated customer over TLS. Nimbus Console configures both remote Claude Code and the Anthropic sign-in browser to use the same outbound route.
7. If provider activation fails, Nimbus releases the payment authorization or issues a refund and marks the order for support review. A retry must not create a second paid provider order.

Renewal repeats the quote, customer confirmation, payment, provider renewal, and expiry update. Auto-renewal is off by default.

## Provider API boundary

The proxys.world adapter lives only in the hosted Nimbus API. It exposes a narrow internal contract:

- `GET /v1/proxy-catalog` — normalized products and countries.
- `POST /v1/proxy-quotes` — server-calculated price and term for one supported product.
- `POST /v1/proxy-orders` — explicit purchase with a Nimbus idempotency key.
- `GET /v1/proxy-orders` — the current customer's orders only.
- Renewal and deletion routes are planned but not implemented in the current API core. Provider cancellation should only be exposed if supported.

The v2 API provides a service catalog, price endpoint, `POST /buy`, and `/ip?key=…` order lookup, but its own current docs mark v2 deprecated. The stable v3 API exposes account balance and order reads but no purchase endpoint. The v3-beta API has the purchase endpoint, an account-level Bearer key, an `Idempotency-Key` header, and static ISP order/credential operations; its own documentation says this key can spend the provider account's main balance without confirmation. The API documentation labels v3-beta as beta and advises against production use until it leaves beta, so live checkout remains disabled pending a stable provider contract.

The current commerce core models two products. Static ISP is one IP per order for 30, 60, or 90 days. Residential is purchased as GB × days, then Nimbus creates an access list with a country filter and a 1–60 minute rotation interval after the provider order reaches `IN_WORK`. Residential is a rotating endpoint, not a fixed IP. Before enabling either product, obtain a production API contract and provider approval; confirm whether static ISP keeps the same IP on renewal.

## Data model

`proxy_orders` stores:

| Field | Purpose |
|---|---|
| `id` | Nimbus order ID |
| `user_id` | Owner account |
| `provider`, `provider_order_id` | Provider and remote order mapping |
| `product`, `country`, `term_days` | Static ISP or residential product and term |
| `traffic_gb`, `rotation_period`, `provider_list_id` | Residential allowance and access-list setup |
| `status` | `quote`, `payment_pending`, `provisioning`, `active`, `renewal_pending`, `expired`, `failed`, `refunded` |
| `amount`, `currency`, `payment_id` | Customer billing ledger reference |
| `expires_at` | Provider expiry |
| `credentials_ciphertext` | Encrypted host, ports, username, and password |
| `created_at`, `updated_at` | Audit and support history |

Use a unique constraint on `(provider, provider_order_id)` and on the Nimbus idempotency key. Store no proxy password in app logs, chat history, project files, or the user's server profile JSON. Deliver credentials to the owning client only when configuring that customer's server; keep them in macOS Keychain for later reconnection if persistence is required.

## Security and abuse controls

- Authenticate every purchase and order lookup; enforce ownership on all order IDs.
- Keep the provider key in server-side secrets, rotate it, and scope it to the minimum provider capabilities available.
- Require an explicit confirmation tied to the exact quote and term. Reject stale quotes.
- Rate-limit account, quote, and purchase endpoints. Add per-account limits and fraud checks before provider purchase.
- Use provider idempotency for v3. For v2, persist a Nimbus purchase operation before the provider call and reconcile uncertain timeouts through order lookup before retrying.
- Redact provider credentials, keys, and customer proxy passwords from HTTP, SSH, Electron, and error reporting logs.
- Provide a support audit trail for quote, confirmation, payment, provider order, credential delivery, renewal, and refund.
- Do not present a proxy as changing the customer's eligibility for third-party services; users remain responsible for their accounts and applicable service terms.

## External launch requirements

1. Written proxys.world confirmation that Nimbus may resell or provision proxies to its customers through the shared account, plus any branding, support, and usage limits.
2. Confirmation of which product is static for the complete rental term and what happens to its IP on renewal or failed renewal.
3. A Nimbus backend domain, hosting environment, database, secret manager, and account authentication.
4. A payment provider and refund flow. This design assumes proxy purchases are charged separately from the monthly Nimbus subscription.
5. Provider API key and sufficient provider balance, entered into server-side deployment secrets, never into the desktop app.

## Delivery sequence

1. Preserve the present local-only mode while keeping shared provider secrets out of the desktop package.
2. Complete Nimbus accounts, hosted deployment, secret management, payment adapter, repository reconciliation worker, and provider resale approval.
3. Add account sign-in, customer checkout, order history, expiry, renewal, and support/refund states to Nimbus Console.
4. Deliver owned proxy credentials securely and configure Claude Code plus the sign-in browser to use the same proxy egress.
5. Enable shared-account purchases only after proxys.world approves resale and the payment provider is selected.

## Open decisions

- Which Nimbus payment provider and currency should be used for proxy orders?
- Which backend hosting and database fit the launch region and expected customer base?
- Does proxys.world permit reselling the selected static server product, and how does renewal affect the IP?
- Is the customer-facing price provider cost plus a fixed fee, or a percentage markup?

## Provider references

- [proxys.world API v2 documentation](https://proxys.world/api/v2/doc)
- [proxys.world stable API v3 documentation](https://proxys.world/api/v3/doc)
- [proxys.world API v3-beta documentation](https://proxys.world/api/v3-beta/doc#description/introduction)
- [v2 public service catalog](https://proxys.world/api/v2/services?tariff=1&description=1)
