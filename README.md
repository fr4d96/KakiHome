# KakiHome

KakiHome is one app with two homes: **KakiMizu** for water and **KakiBudget** for money. Tap **Mizu** or **Budget** at the top to switch. KakiMizu is a water-tracking PWA with an original mascot: **Mizu**, a sea-dragon hatchling who floats higher, glows and celebrates as you drink.

- **Frontend:** React + TypeScript + Vite (`web/`). It's an installable PWA with offline support.
- **Backend:** Rust (axum) (`server/`). It serves the app and sends **Web Push** reminders using VAPID.
- **Native shell:** Tauri 2 (`src-tauri/`). It wraps the same React app for the iOS App Store and Google Play later.

```
mizu/
├─ web/          React PWA (UI, animations, service worker, manifest, icons)
├─ server/       Rust server: static hosting + push API + reminder scheduler
├─ src-tauri/    Tauri 2 native wrapper (App Store path)
├─ Dockerfile    one-image deploy (web + server)
└─ docker-compose.yml
```

## How reminders work

1. In the app, you turn on **Settings → Reminders**. The browser creates a push subscription, and the app sends it to `/api/subscribe` along with your active hours, interval and timezone.
2. The server checks every minute. If you're inside your active hours, the interval has passed **and you're still behind on today's goal**, it sends a push. Each push gets a random message, for example "Mizu is thirsty 💧 … 750 ml to go".
3. Every drink you log is synced to `/api/progress`, so the reminders stop once you hit your goal.
4. Expired subscriptions (404/410 from the push service) are removed automatically.

Data is stored in `DATA_DIR`:
- `vapid.json`: your VAPID keys, generated on first run. **Back this file up.** If it changes, every existing subscriber stops getting reminders.
- `subscriptions.json`: one entry per device.

Water history stays on the phone (localStorage). The server only knows today's total and your goal.

## Deploy on kakihub

**Live since 2026-12-10 at https://mizu.kakihub.my**, on KakiHub-Server (arm64 TV box), the same box as KakiNotes (the old KakiBudget site at budget.kakihub.my was removed on 2026-12-12; it lives inside KakiHome now):

- `/opt/mizu`: `compose.yaml`, `.env` (`MIZU_TAG`, the running build) and `data/` (VAPID keys + subscriptions; never delete them, or every phone's reminders stop). Container `mizu` on `127.0.0.1:3300`, 64 MB limit. Listed in the KakiHub panel as **KakiHome** through `/etc/kakihub/apps/mizu.json` (the app id, folder, container and domain stay `mizu`).
- Reached only through Cloudflare Tunnel `tx6`: an ingress rule in `/etc/cloudflared/config.yml` (backup `config.yml.bak-20261210-mizu`) plus a CNAME `mizu.kakihub.my` to the tunnel.
- **To ship an update:** on the Mac (Tailscale on), run `./deploy/deploy.sh "what changed"`, then press **Install** under KakiHome in the KakiHub Server panel. Add `--now` to install it straight away instead.
  - The script cross-compiles a static arm64 server (`cargo zigbuild`, needs `brew install zig`, `cargo install cargo-zigbuild`, `rustup target add aarch64-unknown-linux-musl`), builds the web app and uploads both. On the box it builds a `FROM scratch` image (it only copies files) and writes `/opt/mizu/staged`. The box never compiles anything, because it runs hot.
  - Install runs `mizu-update.service` → `/usr/local/sbin/mizu-update.sh` (copies in `deploy/box/`). It switches `MIZU_TAG`, waits for `/api/health`, and if the new version doesn't answer it switches back to the previous one. It keeps the 3 newest images.
  - In `kakihub-ctl`, `mizu` is in `UPD_APPS`: the staged build plays the part that a new GitHub commit plays for the other apps. `/opt/mizu/builds.tsv` holds every build's short name and message. Backups from 2026-12-10: `kakihub-ctl.bak-20261210-mizu` and `kakihub-install-cap.bak-20261210-mizu`. A hold file at `/etc/kakihub/hold/mizu` blocks installs, as it does for the other apps.

The generic instructions below are for any other server.

> Push notifications and service workers **require HTTPS**. Put KakiHome behind your existing reverse proxy (Caddy, nginx or Traefik) on a real domain, e.g. `mizu.kakihub.com`.

### Option A: Docker (easiest)

```bash
# on the server
git clone <your repo> mizu && cd mizu      # or upload this folder
nano docker-compose.yml                     # set VAPID_SUBJECT to your email
docker compose up -d --build
docker compose logs -f                      # "Mizu listening on http://0.0.0.0:8080"
```

### Option B: bare metal

```bash
# needs Node 20+ and Rust (rustup.rs)
cd web && npm ci && npm run build && cd ..
cd server && cargo build --release
VAPID_SUBJECT=mailto:you@example.com STATIC_DIR=../web/dist DATA_DIR=/var/lib/mizu \
  ./target/release/mizu-server
```

To run it as a service, use a systemd unit like this one:

```ini
# /etc/systemd/system/mizu.service
[Unit]
Description=Mizu water reminders
After=network.target

[Service]
WorkingDirectory=/opt/mizu/server
ExecStart=/opt/mizu/server/target/release/mizu-server
Environment=PORT=8080 STATIC_DIR=/opt/mizu/web/dist DATA_DIR=/var/lib/mizu VAPID_SUBJECT=mailto:you@example.com
Restart=always

[Install]
WantedBy=multi-user.target
```

### Reverse proxy

**Caddy** (gets HTTPS certificates automatically):
```
mizu.kakihub.com {
    reverse_proxy 127.0.0.1:8080
}
```

**nginx:**
```nginx
server {
    server_name mizu.kakihub.com;
    listen 443 ssl http2;
    # ssl_certificate ... (certbot)
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

If you want the app under a sub-path such as `kakihub.com/mizu`, that needs extra changes to `start_url`, `scope`, the service worker and the Vite `base`. A subdomain is much simpler.

## Install on your iPhone

1. Open `https://mizu.kakihub.com` in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Open KakiHome **from the Home Screen icon**. iOS only allows push for installed web apps, on iOS 16.4 or later.
4. Go to ⚙️ → **Reminders** on → tap **Allow**.
5. Tap **Send a test notification** to check that everything works.

## Local development

```bash
# terminal 1: API + push
cd server && cargo run
# terminal 2: React with hot reload (proxies /api to :8080)
cd web && npm install && npm run dev
```

Open http://localhost:5173. Chrome and Edge allow push on `localhost` without HTTPS, so you can test reminders on your laptop.

API reference (all JSON `POST` unless noted):

| Route | Purpose |
|---|---|
| `GET /api/vapid-public-key` | public key for `pushManager.subscribe` |
| `/api/subscribe` | `{id, subscription, settings:{tz,start,end,interval}, progress:{date,total,goal}}` |
| `/api/progress` | `{id, progress}`: keeps the server's view of today's total up to date |
| `/api/settings` | `{id, settings, progress?}` |
| `/api/test` | `{id}`: sends a test push right away |
| `/api/unsubscribe` | `{id}` |
| `GET /api/health` | `ok` |

## Publishing to the App Store (later)

The `src-tauri/` folder wraps the **same React UI** as a native iOS/Android app. In the native app, reminders become on-device scheduled notifications (`@tauri-apps/plugin-notification`), so they don't need the server. `web/src/lib/reminders.ts` picks the right method automatically.

You'll need a **Mac with Xcode** and an **Apple Developer account** ($99/year).

```bash
npm install                       # root: installs the Tauri CLI
npm --prefix web install
npx tauri icon assets/icon.svg    # regenerates every icon size Apple/Google need
npx tauri ios init                # creates the Xcode project in src-tauri/gen/apple
npx tauri ios dev                 # run in the simulator or on your phone
npx tauri ios build               # build the archive → upload with Xcode / Transporter
```

Android works the same way with `npx tauri android init/build` (Android Studio + a $25 Play Console account).

Before you submit:
- Change `identifier` in `src-tauri/tauri.conf.json` (currently `com.kakihub.mizu`) to your own reverse-domain ID. It must match your App Store Connect app.
- Apple rejects apps that are "just a website". This app runs fully offline with native notifications, which helps. Adding a widget or HealthKit water logging later would strengthen it further.
- Prepare a privacy policy URL. KakiHome stores data on-device, which makes the policy short.

## Customising

- Mascot: `web/src/components/Mascot.tsx` (SVG) plus the `.mz-*` animations in `web/src/styles.css`.
- Mizu's speech lines: `lineFor()` in `web/src/lib/store.ts`.
- Push messages: `MESSAGES` in `server/src/main.rs`.
- Colours: the CSS variables at the top of `styles.css`.
