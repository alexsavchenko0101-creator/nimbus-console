# Nimbus agent capabilities and setup

## Included

- **MCP extensions:** add local stdio servers or remote Streamable HTTP servers over HTTPS. Config and credentials are stored by the macOS app using system encryption. Nimbus shows discovered tools in chat; each MCP call requires approval. MCP server executables run with the user's macOS permissions, so only configure servers you trust.
- **Subagents:** delegate up to three independent research tasks to the selected Nimbus model. A subagent can inspect project files and public web pages, but cannot edit files, run shell commands, use MCP, or delegate again. Nimbus asks before starting because each subagent can make additional billed model requests; each is limited to three model turns.
- **VPS background jobs:** submit a filtered project snapshot to the Nimbus API, let the VPS worker edit an isolated copy, inspect the diff, and save approved results back to the local project. The worker has no shell or general network tools. Snapshots are limited to 500 files / 1.5 MB, text files with secret-like content are excluded, and hosted jobs expire after seven days. Job settings cap work at two active jobs per user, ten starts per day, two hours, 40 turns, and 250 ₽ per job.
- **Raster image generation:** `generate_image` calls the authenticated Nimbus API, applies the configured per-image tariff, saves successful PNG/JPEG/WebP output under `Nimbus Generated`, and attaches it to chat. A Nimbus tariff only sets the user price; it does not mean APINET has deployed the model. The current FLUX.1-schnell route is listed at 0.49 ₽/image, but APINET rejects it until a Dedicated Endpoint is created there. Nimbus returns the image reservation on that failure and shows the exact setup requirement without making another paid model call. `draw_svg` remains available only for explicit vector requests.
- **Claude Code in macOS Terminal:** the Nimbus button starts the locally installed `claude` CLI with the Nimbus API URL, selected model, and current Nimbus session token. It does not launch Claude Desktop.

## External services and configuration

1. **Nimbus API on the VPS:** HTTPS endpoint, PostgreSQL, Docker Engine and Docker Compose on Ubuntu or Debian. The background-job worker is part of the API service. Apply migrations `005_background_jobs.sql` and `006_background_job_project_scope.sql` before running the worker; `services/nimbus-api/deploy-vps.sh` applies them during deployment.
2. **APINET:** configure `APINET_API_KEY` on the hosted Nimbus API. Add each model's approved token and/or image rates to `NIMBUS_MODEL_RATES`. Raster models need an `imageKopecksPerImage` value, for example `"provider/model": {"imageKopecksPerImage": <price-in-kopecks>}`. No tariff is guessed by the client. Image generation remains unavailable in chat until at least one image model and its Nimbus price are configured.
3. **MCP servers:** local stdio servers need their own runtime/package; remote servers need a reachable HTTPS Streamable HTTP endpoint and any required headers/token. Configure them in the Nimbus MCP extensions dialog.
4. **Claude Code Terminal:** install the official CLI once on the Mac with `npm install -g @anthropic-ai/claude-code`. Sign in to Nimbus in the app first; the CLI then routes model traffic through that Nimbus session.
5. **Subagents:** no separate provider key or process is required; they use the chosen Nimbus model and balance.

## Verification

Run `npm test` for isolated MCP stdio and API integration checks, then `npm run build` for the desktop UI bundle. A real APINET image call and a mutating background job incur charges, so the tests mock APINET and do not create a production job. A live check of the signed-in desktop API can verify model catalog reachability and list background jobs without creating one.
