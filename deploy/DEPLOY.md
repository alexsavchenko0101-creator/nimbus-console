# Nimbus Console Deployment

## Server

- Address: `195.208.119.207`
- App directory: `/var/www/nimbus-console`
- Service: `nimbus-console` (systemd)
- Public URL: `https://195.208.119.207`

The production server already has its public HTTPS proxy. Keep TLS termination in that proxy; `deploy/nginx.conf` is an optional plain HTTP proxy template for a fresh server without an existing proxy.

The app origin used for authentication CORS and email links defaults to `https://195.208.119.207`, matching this deployment. If the public URL changes, set `NIMBUS_APP_URL` to the new HTTPS origin in the service environment so password reset and email verification links stay aligned with the frontend.

## First-time setup

```bash
ssh root@195.208.119.207
apt update
apt install -y nodejs npm rsync
mkdir -p /var/www/nimbus-console
```

Clone the repository or copy the project to `/var/www/nimbus-console`, then install dependencies and build the frontend:

```bash
cd /var/www/nimbus-console
npm install
npm run build
```

Install and start the systemd service:

```bash
cp deploy/nimbus-console.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now nimbus-console
systemctl status nimbus-console --no-pager
```

## Deploy an update

From the project checkout, run:

```bash
./deploy/deploy.sh
```

The script builds the frontend locally, syncs the committed project to the server, installs production dependencies, and restarts the service. To use another host, pass its IP as the first argument.

## Verify

```bash
ssh root@195.208.119.207 'systemctl is-active nimbus-console'
curl -I https://195.208.119.207/
curl -fsS https://195.208.119.207/api/releases/latest
```

View service logs with:

```bash
ssh root@195.208.119.207 'journalctl -u nimbus-console -f'
```

## Desktop releases

Build the Apple Silicon installer on a Mac:

```bash
npm run desktop:mac
```

The DMG and ZIP are written to `release/`. Copy the selected installer to the server's `releases/` directory and update `releases/releases.json` when publishing a desktop release.
