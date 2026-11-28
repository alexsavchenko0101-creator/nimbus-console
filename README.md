# Nimbus Console

Nimbus Console is a native macOS coding workspace with invite-only Nimbus accounts and an APINET model relay. Each user has a separate balance in rubles. Model requests are billed to that user's balance using the model rate configured on the hosted Nimbus API; APINET credentials remain on that server.

The pilot has no subscriptions or payment checkout. An owner can set a starting balance on an invitation and add credits to any account. The hosted API must be deployed and configured before anyone can sign in or use models. This repository does not contain a production API host.

## Current features

- Email and password sign-in; registration requires a one-time invite code.
- Owner account bootstrapped from deployment secrets; invite codes can include a starting balance.
- Per-user RUB balance and model-token accounting; model rates are explicitly configured per model on the hosted API.
- Encrypted Nimbus session token in macOS `safeStorage`; local profiles, projects, and chats are separated by Nimbus account.
- Local projects with a coding chat, streamed model responses, file tools, and command confirmation.
- Requests go from the local Nimbus service to the hosted Nimbus API over HTTPS, then through the APINET key configured only on the hosted server.
- Existing SSH and Claude Code prototype remains available as a separate mode.

## Local development

Requirements: macOS, Node.js 20+, and OpenSSH. To build and launch the desktop app:

```sh
npm install
npm run desktop:dev
```

The first screen asks for the hosted Nimbus API URL. Sign-in and invite registration are available after deploying `services/nimbus-api/` and configuring an owner account. Build a macOS DMG with:

```sh
npm run desktop:mac
```

The app never asks users for an APINET key. The hosted service requires PostgreSQL, `APINET_API_KEY`, owner bootstrap credentials, applied SQL migrations, model-rate configuration, and HTTPS. The API includes a Docker Compose deployment and SSH helper; see [hosted API setup](services/nimbus-api/README.md).

## Pilot onboarding

1. Deploy the hosted Nimbus API and apply its migrations.
2. Set the owner email and password as deployment secrets, then sign in at the API URL.
3. In **Аккаунт**, create an invitation and choose the starting balance in ₽.
4. Give the friend the API URL and one-time invitation code. They create their own Nimbus account and password; they do not receive an APINET key.
5. Add credits to each user's balance from the owner account. Users can work in local projects and see their own remaining balance.

An invite code can be used once and expires after seven days. There is no automatic payment, balance top-up, or subscription in this pilot. The owner grants pilot credits and pays the shared APINET account separately.

## Balance accounting

Before each model request, Nimbus reserves a maximum amount based on serialized input size, the requested output limit, and that model's configured rate. When the gateway reports token usage, Nimbus settles the request and returns unused reserved credits. If usage is unavailable after an interrupted stream, the reservation remains pending/unknown for reconciliation. Set model rates only after checking gateway cost, currency conversion, taxes, and the intended Nimbus price; no rates are guessed in this repository.

## Data handling

Project files and local chat history stay on the user's Mac, scoped to their Nimbus account. Prompts and relevant code context pass through the hosted Nimbus API and APINET. The hosted API stores password hashes, hashed session and invitation tokens, account balances, wallet ledger entries, request reservations, and account metadata. It does not store prompt bodies. Configure provider-side retention, application-log redaction, TLS, backups, and database access before inviting users.

The pilot has no email verification, password recovery, payment provider, automatic top-up, provider-bill reconciliation, or member suspension UI. Limit invitations to trusted testers and reconcile the Nimbus ledger with the shared APINET account.

## Related architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for request flow and secret boundaries. The separate proxy-purchase commerce core is not connected to Nimbus sign-in or model billing.
