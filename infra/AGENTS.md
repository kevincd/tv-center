# Infra (Docker on Raspberry Pi / local)

Global rules are in the root `AGENTS.md`. Setup steps: `README.md`; decisions and rollback: `ADR.md`.

## Purpose
- Serves the same built frontend on the home LAN, read-only media files over HTTP, and TorrServer streams.
  No host Node.js needed: the API runs Node.js 24 in its own container; the UI uses committed `frontend/assets/`. No Jellyfin/Plex; TorrServer's GStreamer HLS converts only audio to AAC (video is copied).
- Port 8080 is trusted-LAN only: anyone reaching it can read media and start torrents. Never forward it.
  Internet access goes only through the optional authenticated HTTPS entry (`compose.public.yaml`).

## `compose.yaml`
- `web`: `nginx:stable-alpine`, published on `${PI_IP}:8080`. Mounts read-only `../frontend/index.html`,
  `../frontend/assets`, `../frontend/config`, `./nginx.conf`, `./torrent-cors.conf` and `${MEDIA_DIR}` → `/media` (the host path must exist).
- `api`: built from `backend/Dockerfile` (pinned Node24 ARM64), internal port 8787,
  SQLite bind `./data` → `/data`; prepare UID1000 mode700 data/backups dirs. No host API port.
  Environment: DB_PATH, PORT, READ_ONLY from API_READ_ONLY, exact ALLOWED_ORIGINS (override with API_ALLOWED_ORIGINS for wildcard binds).
  `api` and `sync` use DNS 1.1.1.1/1.0.0.1 to preserve access to the ISP-blocked fixed index.
  Healthcheck reads `/api/profiles`; ignored data/backups must never be committed.
- `sync`: same build as `api` (YAML anchor), `node sync.mjs` daemon, `init: true` (SIGTERM stops it at once;
  SQLite transactions and the per-batch cursor make kills safe). Same `./data` bind. Runs due jobs (> 24 h or never)
  at start and hourly; pauses 04:00-04:59 in `TZ` (host backup cron at 04:20). Heap flags in `NODE_OPTIONS`
  (peak RSS ~107 MB measured). `russian-titles` checks 1,000 candidates per hourly run until its queue ends.
  Starts after `api` is healthy so only `api` migrates. Env: `TMDB_API_KEY`; `api` gets `OMDB_API_KEY`.
- `torrserver`: built from `torrserver/Dockerfile` (Debian trixie by digest + GStreamer 1.26 + ffmpeg's ffprobe for `/ffp` + the MatriX.152
  `-gst` binary checked by SHA-256; same flags and `/opt/ts` layout as the upstream image), internal port 8090 only,
  state in volume `torrserver` (`down -v` deletes it). GStreamer settings live in that volume (README → Audio for browsers).
- `.env` (not committed; template `.env.example`): `PI_IP`, `MEDIA_DIR`, `TMDB_API_KEY`, `OMDB_API_KEY`, optional `TZ`; public access adds `COMPOSE_FILE`,
  `PUBLIC_HOST`, `DUCKDNS_TOKEN`, `PUBLIC_SESSION_SECRET`.

## `compose.public.yaml` (optional public access)
- Adds host port 443 (IPv4 and IPv6) to `web`, renders `public.conf.template` with `PUBLIC_HOST` (nginx image
  envsubst at container start, so recreate `web` after changing it), mounts `./htpasswd` and `./lego/certificates`.
- `public.conf.template`: TLS + basic auth on everything except CORS `OPTIONS` preflights (no credentials by spec;
  the packaged TV sends `Authorization`, allowed by the API and `torrent-cors.conf`), then proxies to `127.0.0.1:80`, so every LAN route
  and method limit applies unchanged. Add new routes to `nginx.conf` only.
  The 401 body is `login.html` (self-contained, Spanish, remote keys). It calls `/login` with Basic auth, which sets the
  `tvc_session` cookie (value `PUBLIC_SESSION_SECRET`, shared by all users, 1 year); that cookie replaces Basic auth
  everywhere, `<video>` included, and is not forwarded upstream. Revoking a user needs `htpasswd` and a new secret.
- `lego` (profile `tools`, run on demand): Let's Encrypt via DuckDNS DNS-01; no port 80 is opened.
- `htpasswd` and `lego/` are git-ignored secrets.

## `nginx.conf`
- `/` → `index.html`; `/index.html` and `/assets/` with `Cache-Control: no-cache`.
- `/api/` → `api:8787`, runtime Docker DNS (5 s), preserving Origin/path/query.
  Compose authorizes LAN/public/widget origins. Static/media routes survive API unavailability.
- `/media/`: GET only, no autoindex, no symlinks, Range supported (seeking).
- `/torrent/torrents` → `torrserver:8090/torrents`, POST + OPTIONS (add/list/rem/… from the frontend).
- `/torrent/stream` → `torrserver:8090/stream`, GET + OPTIONS, unbuffered, 300 s read timeout (stat and play).
- `/torrent/subs/<40-hex hash>/<positive file id>` → `torrserver:8090/subs/...`, GET + OPTIONS, 75 s read timeout.
  The scoped regex location strips only the `/torrent` prefix and preserves the query. It exposes subtitle
  discovery and selected WebVTT files; no other `/subs` or administrative paths are proxied.
- `/torrent/gst/<40-hex hash>/(master.m3u8|video.m3u8|init.mp4|seg/N.m4s|subs/N.m3u8|subs/N/N.vtt)` → `torrserver:8090/gst/...`,
  GET + OPTIONS, 120 s read timeout; `sub_filter` rewrites the master playlist's absolute `/gst/` links to `/torrent/gst/`
  (upstream gzip disabled so it applies). `/torrent/gst/echo` → `/gst/echo` (capability check). `/gst/settings`,
  `/gst/remove`, heartbeat and probe stay private.
- Everything else → 404, so the TorrServer admin UI stays private. A frontend feature that needs another
  TorrServer endpoint must add an exact `location` here with a method limit.

## Cross-stack links
- The frontend's default TorrServer base is `/torrent` (same origin, no CORS). See `frontend/AGENTS.md` → Downloads.
- `config/rpi.js` uses `apiBase: location.origin`: the Pi page reaches the local API through its own `/api/` proxy,
  on the LAN and on the public host. Pages has no API; packaged Tizen points at the Pi LAN API.
- From the Pi page (HTTP), `/media/...` and HTTP streams play; the GitHub Pages copy (HTTPS) cannot load them.

## Operate
- Update frontend: run `git pull` with `umask 022`; bind mounts pick it up, no restart.
  Public assets/config must be readable by the Nginx worker (files 644, directories 755).
  Keep `umask 077` scoped to private exports/backups, never the checkout update.
  Verify `/assets/app.js`, `/assets/app.css` and `/config/rpi.js` return 200, not just `/` and `/api/`.
- Nginx config change: `docker compose up -d --force-recreate web` after `git pull` (single-file bind mounts
  keep the old inode, so a reload alone serves the previous config). Local edits in place: `nginx -t` + `nginx -s reload`.
- External subtitle rollout needs that reload after pulling; the running TorrServer must provide `/subs`.
  Pi baseline: Raspberry Pi 3 Model B / aarch64, MatriX.152 `-gst` (GStreamer 1.26, `built_in: true`) since 2026-12-21.
  Audio phases, measurements and rollback live in `ADR.md`.
- Verify: `docker compose config --quiet`, `nginx -t`, and a Range request to a `/media/` file returning 206.
  Public: `https://<PUBLIC_HOST>/` answers 401 without credentials and 200 with them; `/api/languages` 200.
- Public cron (host): DuckDNS IP update every 5 min, IPv4 and IPv6 in separate calls (sending `ipv6` turns off IPv4 detection); weekly `lego renew` + `nginx -s reload` (README).

Local widget CORS (`null`, `file://`) is explicitly authorized on the torrent routes only,
using `torrent-cors.conf`. Other local/opaque pages share those origins. Recreate `web` after
adding the config bind mounts. `/config/rpi.js` is served with no-cache.

## API operations

Before backend updates, create a verified SQLite snapshot and copy it off the Pi.
Build/recreate `api`; never remove its data path or TorrServer volume.
`infra/scripts/backup.mjs` snapshots a live WAL database to a new file, validates
integrity/foreign keys and refuses overwrite. Restore only with API stopped,
retaining old main/WAL/SHM together. Final D1 cutover and rollback require frozen
writers, content parity and quota-aware reverse import (README → Local API migration).
