# Infra (Docker on Raspberry Pi / local)

Global rules are in the root `AGENTS.md`. Setup steps: `README.md`; decisions and rollback: `ADR.md`.

## Purpose
- Serves the same built frontend on the home LAN, read-only media files over HTTP, and TorrServer streams.
  No Node.js on the Pi: it uses the committed `frontend/assets/`. No Jellyfin/Plex, no transcoding.
- Trusted LAN only: anyone reaching port 8080 can read media and start torrents. Never expose it to the internet.

## `compose.yaml`
- `web`: `nginx:stable-alpine`, published on `${PI_IP}:8080`. Mounts read-only `../frontend/index.html`,
  `../frontend/assets`, `../frontend/config`, `./nginx.conf`, `./torrent-cors.conf` and `${MEDIA_DIR}` → `/media` (the host path must exist).
- `torrserver`: `ghcr.io/yourok/torrserver:latest`, internal port 8090 only, state in volume `torrserver`
  (`down -v` deletes it).
- `.env` (not committed; template `.env.example`): `PI_IP`, `MEDIA_DIR`.

## `nginx.conf`
- `/` → `index.html`; `/index.html` and `/assets/` with `Cache-Control: no-cache`.
- `/media/`: GET only, no autoindex, no symlinks, Range supported (seeking).
- `/torrent/torrents` → `torrserver:8090/torrents`, POST + OPTIONS (add/list/rem/… from the frontend).
- `/torrent/stream` → `torrserver:8090/stream`, GET + OPTIONS, unbuffered, 300 s read timeout (stat and play).
- `/torrent/subs/<40-hex hash>/<positive file id>` → `torrserver:8090/subs/...`, GET + OPTIONS, 75 s read timeout.
  The scoped regex location strips only the `/torrent` prefix and preserves the query. It exposes subtitle
  discovery and selected WebVTT files; no other `/subs` or administrative paths are proxied.
- Everything else → 404, so the TorrServer admin UI stays private. A frontend feature that needs another
  TorrServer endpoint must add an exact `location` here with a method limit.

## Cross-stack links
- The frontend's default TorrServer base is `/torrent` (same origin, no CORS). See `frontend/AGENTS.md` → Downloads.
- For profiles from the Pi, its origin (`http://<PI_IP>:8080` or `http://tv-center.local:8080`) must be in
  `ALLOWED_ORIGINS` in `backend/wrangler.jsonc` and the Worker redeployed.
- From the Pi page (HTTP), `/media/...` and HTTP streams play; the GitHub Pages copy (HTTPS) cannot load them.

## Operate
- Update frontend: `git pull` in the Pi clone; bind mounts pick it up, no restart.
- Nginx config change: `docker compose exec web nginx -t && docker compose exec web nginx -s reload`.
- External subtitle rollout needs that reload after pulling; the running TorrServer must provide `/subs`.
  Pi baseline: Raspberry Pi 3 Model B / aarch64, MatriX.152 with `/subs` and `built_in: false` for GStreamer.
  Phase 1 requires no TorrServer upgrade. Later audio phases and their gates live in `ADR.md`.
- Verify: `docker compose config --quiet`, `nginx -t`, and a Range request to a `/media/` file returning 206.

Local widget CORS (`null`, `file://`) is explicitly authorized on the three torrent routes only,
using `torrent-cors.conf`. Other local/opaque pages share those origins. Recreate `web` after
adding the config bind mounts. `/config/rpi.js` is served with no-cache.
