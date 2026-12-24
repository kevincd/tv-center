# Raspberry Pi media server

TV Center plays video URLs in its own browser player. No TV app is required.
This stack runs the same `frontend/index.html` and bundled React `frontend/assets/` on the Pi, serves complete media files
through Nginx, runs the family API with persistent SQLite, and converts torrents
into HTTP streams through TorrServer.
Jellyfin and Plex are not needed for this flow.

## Install

Use Raspberry Pi OS Lite **64-bit** and an Ethernet connection. Install Docker
Engine and the Compose plugin using the [official Debian instructions](https://docs.docker.com/engine/install/debian/)
(the arm64 instructions apply to 64-bit Raspberry Pi OS).
The images support Linux ARM64. Compose builds the API using the Node.js 24
image pinned in `backend/Dockerfile`; host Node.js is not needed. The repository
includes the built frontend assets.
After editing frontend source, run `npm ci && npm run build` from `frontend/`
before serving it or committing. See [the frontend guide](../frontend/README.md).

Clone this repository on the Pi, mount your media disk, then run from `infra/`:

```sh
cp .env.example .env
nano .env
sudo docker compose config --quiet
sudo install -d -m 700 -o 1000 -g 1000 data backups
sudo docker compose up -d --build
sudo docker compose ps
```

Set `PI_IP` to the Pi's actual LAN address and `MEDIA_DIR` to the existing
absolute media directory. Reserve the IP in your router. Nginx needs read
permission on the files and traversal permission on their directories. The
media mount is read-only; a missing directory prevents container creation.
Ensure an external disk is mounted before starting the stack, including at boot.

Open `http://192.168.1.50:8080/` in the TV browser, replacing the IP with yours.
Use **Reproducir URL** to enter a video URL. You can also send a URL to the
player using the `play` query parameter:

```text
http://192.168.1.50:8080/?play=%2Fmedia%2Fpelicula.mp4
```

## Complete files

A file at `MEDIA_DIR/pelicula.mp4` is available as
`http://192.168.1.50:8080/media/pelicula.mp4`. Enter `/media/pelicula.mp4` in the
local player. URL-encode spaces and other special characters in filenames.
Nginx supports HTTP Range requests, so compatible files can seek without
downloading the whole video first. Directory listing is disabled.

## Torrents while downloading

Open a catalog card and choose **Descargar**. TV Center sends its magnet to
TorrServer with `POST /torrents` (`action: add`, `save_to_db: true`), then opens
**Descargas**. No profile or API is needed. The separate **Descargados** list
remains a manual profile mark.

**Ver → Descargas** lists the selected server's torrents, including ones saved
in previous visits, and refreshes their state, cache size and speed every five
seconds. Open a card to fetch its files, then select the movie or episode to
play in the existing player. File indices come from TorrServer, not their position
in the filtered video list. Back closes the player, then the download dialog.

The local copy defaults to `/torrent`. After updating this configuration, reload
Nginx (`docker compose exec web nginx -t && docker compose exec web nginx -s reload`)
or recreate the web container. Nginx proxies only `/torrent/torrents` (POST) and
`/torrent/stream` (GET); the rest of the administration UI stays unpublished.
The POST endpoint exposes TorrServer's torrent actions to the trusted LAN.

To use a different server, enter its base address in **Descargas → Servidor de
descargas → Conectar / actualizar**, for example `https://stream.example.com`
or the address of a compatible reverse proxy ending in `/torrent`. The address
is remembered in this browser. GitHub Pages requires HTTPS and the remote server
must allow CORS for that origin, including JSON POST preflights. The provided
LAN stack does not expose a public HTTPS endpoint. The catalog still works when
TorrServer is unavailable; connection errors appear in the download controls.

TorrServer fetches torrent pieces and streams them over HTTP. It does not
transcode or retain a permanent copy of the complete video. Saving a torrent
preserves its entry and metadata once resolved; peers are needed to obtain
metadata and video pieces. Cache bytes are not a completed-download percentage.
A torrent without peers can remain pending or time out; use **Actualizar archivos**
to retry. Closing playback ends its HTTP connection; TorrServer manages its cache.

The [upstream streaming endpoint](https://github.com/YouROK/TorrServer/blob/master/server/web/api/stream.go)
uses a torrent hash in `link`, the returned 1-based file `id` in `index`, and `play`:

```text
/torrent/stream?link=TORRENT_HASH&index=2&play
```

## Browser and network limits

External subtitles (phase 1) use the scoped GET route `/torrent/subs/<hash>/<video-id>`.
It lists companion subtitle files and serves a chosen track using `?track=<index>&format=vtt&encoding=utf8`.

SubDL lookup is optional and handled by the Pi API. Add `SUBDL_API_KEY` to the
private `infra/.env`, then, after the normal verified-backup/update procedure,
build/recreate `api` (`docker compose up -d --build api`). Never put this key in
frontend config or commit it. The player offers **Buscar en SubDL** for known
IMDb titles/files; no key shows a Spanish setup message. Search is explicit and
only the selected raw SRT/VTT is downloaded. Converted VTTs persist in
`infra/data/subtitles/` (128 files, oldest writes evicted); deleting this cache
only causes future downloads. No migration or new Nginx endpoint is needed.
Titles without Spanish on SubDL can be translated from English with Cloudflare
Workers AI: add `CF_ACCOUNT_ID` and `CF_API_TOKEN` (Workers AI permission) the same
way. Use is capped at 8,000 neurons per UTC day (free tier: 10,000). Translations
persist in `infra/data/translations/`; deleting them spends neurons again.
Tomorrow's acceptance check: search a movie and an episode in Spanish, select a
result, verify synchronization, reopen and reselect to verify cache reuse. SubDL's paid
translation, ZIP-only/ASS files and exact-file fingerprint matching are excluded.
For torrent companion files, both IDs are supplied by TorrServer, not list positions. After pulling phase 1, validate and reload Nginx:

```sh
sudo docker compose exec web nginx -t
sudo docker compose exec web nginx -s reload
```

The installed TorrServer must support `/subs` (verified on MatriX.152); a missing endpoint is reported
inside the player without interrupting playback. Only external text files in the torrent are handled here; embedded tracks go through the HLS route below. Changing subtitle selection does not restart the stream.

- The TV browser must support the video container, video codec and audio codec.
  MP4 with H.264 and AAC is a practical starting point, but test your TV. MKV,
  HEVC, DTS, subtitles and HLS are dependent on browser support. Browsers other
  than the TV can use the GStreamer HLS route (audio converted to AAC, video
  copied); there is no video transcoding or JavaScript playback library.
- The GitHub Pages copy also accepts `?play=` and HTTPS video URLs. Browsers
  restrict HTTP video inside an HTTPS page. For the Pi's local HTTP URLs, use
  the copy of the web served by the Pi. Serving HTTPS remotely needs a trusted
  certificate, access control and a separate network setup.
- This configuration is for a trusted home LAN. Anyone on that network who can
  reach port 8080 can read media and start torrent streams. Do not forward the
  port to the internet. TorrServer's administration interface is not published.
- The Pi catalog and shared profiles/lists/progress use the internal API. The
  Compose allowlist includes the configured LAN IP, public HTTPS host, local
  previews and packaged-widget origins. No Worker deployment is needed for
  routine Pi updates. Pages has no API and searches direct torrent sources;
  if an ISP blocks one source, choose another available source.

## Public frontend permissions

Run checkout updates with `umask 022`. Nginx runs as a different user, so a
private `umask 077` during `git pull` can leave the public JavaScript/config at
mode 600: the HTML/API still return 200, but script requests return 403 and the
page stays blank. Keep private masks scoped to backup/export commands.

If correcting an existing deployment, from the repository root:

```sh
chmod 644 frontend/assets/app.js frontend/config/*.js
```

Check the actual served `/assets/app.js`, `/assets/app.css` and `/config/rpi.js`
with `curl --fail`, then load the real page in a browser without cached assets.
No Nginx restart is needed for file-mode changes. Do not relax permissions on
`.env`, SQLite, backups, passwords or certificates.

## Verify and maintain

```sh
npm test --prefix ../frontend
sudo docker compose config --quiet
sudo docker compose exec web nginx -t
curl -I http://192.168.1.50:8080/media/pelicula.mp4
curl -H 'Range: bytes=0-15' -D - -o /dev/null http://192.168.1.50:8080/media/pelicula.mp4
```

The Range request should return `206 Partial Content`. On the TV, open the URL,
play, pause, seek and close with Back; verify audio as well as video. Then test
a torrent stream whose file format your TV supports. No files are downloaded
by the frontend itself.

```sh
sudo docker compose logs --tail=100
sudo docker compose down
sudo docker compose pull
sudo docker compose up -d --build
```

Nginx tracks upstream `stable-alpine`; the API and TorrServer bases are pinned by
digest and the TorrServer binary by version and SHA-256 (`torrserver/Dockerfile`).
Rebuild `torrserver` after changing that file. Build the API when updating its source. Back up SQLite before
updates as described below. Before updating,
stop the stack and back up the `tv-center_torrserver` Docker volume if you need
to preserve its settings. Normal `down` preserves that volume and your media;
`down -v` deletes TorrServer's state. Back up the media disk separately.

## Audio for browsers (TorrServer GStreamer)

Tablet, phone and desktop browsers have no Dolby/DTS decoders: AC3, E-AC3, TrueHD and DTS releases play
silent over `/torrent/stream`. The `torrserver` image is TorrServer's `-gst` build, which serves HLS with the
video copied and the chosen audio track converted to AAC (`/torrent/gst/<hash>/master.m3u8?index=<file>&audio=<n>`,
`n` = 0-based audio track). The TV keeps direct playback. After the first start on a new volume, apply the
Pi limits once (stored in the volume; changes apply to new tasks):

```sh
docker compose exec torrserver curl -s -X POST localhost:8090/gst/settings -d '{"action":"set","config":{"GSTVersion":1.26,"GSTPath":"","Source":"stream","MaxTasks":2,"InactiveMinutes":5,"AACBitrateKbps":192,"AACChannels":2,"AACSamplerate":0,"SegmentSeconds":6,"SegmentDiff":20,"Subtitles":true,"TranscodeH264":false,"TranscodeH265":false,"TranscodeAV1":false,"TranscodeVP9":false,"TranscodeVP8":false,"TranscodeAVI":false,"HDRToSDR":false,"HardwareAcceleration":false,"UseGPU":false,"X264Ultrafast":false,"VideoBitrate":10000}}'
```

`MaxTasks` 2: a third simultaneous HLS play evicts the least recently active one. Check
`curl http://$PI_IP:8080/torrent/gst/echo` (`gstreamer.works: true`).

## Catalog sync

The `sync` service (same image as `api`) keeps the catalog in `data/tv-center.sqlite` up to date:
at start and every hour it runs each job that never succeeded or last succeeded over 24 h ago,
so a Pi that was off catches up when it boots. The first TMDB load (~75k titles) advances in
slices of 1,000 and resumes where it stopped after a kill or power cut. Nothing runs
04:00-04:59 local time (`TZ`, default `Europe/Madrid`) to leave the SD to the 04:20 backup.
`sync` starts after `api` is healthy (`api` applies migrations).

Put the keys in `.env` (never commit them), then build and start it:

```sh
# .env
TMDB_API_KEY=...   # sync
OMDB_API_KEY=...   # api (used from catalog phase 4)
```

```sh
sudo docker compose up -d --build api sync
sudo docker compose logs -f sync           # one JSON line per job (ok, counts, seconds or error)
sudo docker stats --no-stream tv-center-sync-1
sudo docker compose run --rm --no-deps sync node sync.mjs <tmdb-initial|tmdb-changes|russian-titles|imdb-ratings|prune|all> --once [--limit N]
```

`russian-titles` checks 1,000 candidates per hourly run (~27 min) until its queue ends (~10 runs the
first time, again every 30 days); `done:false` in the log means it continues next hour.
Job state (`last_success`, `last_error`, cursor) is in the `sync_state` table. Stopping `sync`
never affects the API or lists. Details: `backend/README.md` → Catalog sync.

## Platform configuration and TV access

`frontend/config/rpi.js` supplies the Pi web defaults; Nginx serves it without
caching. `frontend/config/tv.js` supplies the installed TV app's absolute proxy
URL, currently `http://192.168.1.140:8080/torrent`. Set `PI_IP` in the local `.env`
and the TV config to your actual reserved LAN address. The example address is
only a template. The API allowlist uses `PI_IP` and `PUBLIC_HOST` from Compose;
recreate `api` when changing them. Set the TV `apiBase` to the same Pi LAN origin.

The three scoped `/torrent` routes allow CORS for local widget origins `null`
and `file://` via `torrent-cors.conf`. OPTIONS is handled locally; POST/GET
restrictions and the private TorrServer administration UI are retained. Other
origins receive no CORS permission. Other local files/opaque pages share these
origins, so this remains a trusted-LAN service.

After pulling, recreate `web` once to add the new bind mounts:

```sh
docker compose config --quiet
docker compose up -d web
docker compose exec web nginx -t
```

The GitHub Pages configuration has no default download server: the LAN HTTP
proxy cannot be used from that HTTPS page. Configure a separate HTTPS endpoint
with CORS there if remote downloads are needed.

## Public access (optional)

Reach the Pi from outside at `https://<name>.duckdns.org/`, protected by a user and password.
Port 8080 stays LAN-only; only 443 is opened. The page calls the profile API through the Pi's
own `/api/` proxy, so it works from the LAN and from outside without extra configuration.

1. Create a free subdomain at [duckdns.org](https://www.duckdns.org/) and copy its token.
2. In `.env`, uncomment and fill `COMPOSE_FILE`, `PUBLIC_HOST`, `DUCKDNS_TOKEN` and `PUBLIC_SESSION_SECRET` (`openssl rand -hex 16`; no email: Let's Encrypt no longer sends expiry mail).
3. Point the name at your IP, create the password and get the certificate, from `infra/`:

   ```sh
   . ./.env && curl -s "https://www.duckdns.org/update?domains=${PUBLIC_HOST%%.*}&token=$DUCKDNS_TOKEN"
   printf 'tv:%s\n' "$(openssl passwd -6)" > htpasswd
   sudo docker compose run --rm lego run
   sudo docker compose up -d
   ```

4. In the router, forward TCP 443 (WAN) to the Pi's LAN IP, port 443. Never forward 8080.
5. Add the cron jobs as root (`sudo crontab -e`, replace the path): IP update every 5 minutes and a weekly renewal.

   ```cron
   */5 * * * * cd /home/kevin/tv-center/infra && . ./.env && U="https://www.duckdns.org/update?domains=${PUBLIC_HOST\%\%.*}&token=$DUCKDNS_TOKEN" && V6=$(ip -6 -o addr show dev eth0 scope global | awk '!/temporary/{sub(/\/.*/,"",$4);print $4;exit}') && curl -4 -s "$U" >/dev/null; curl -s "$U&ipv6=$V6" >/dev/null
   0 4 * * 1 cd /home/kevin/tv-center/infra && docker compose run --rm lego renew && docker compose exec -T web nginx -s reload
   ```

Check from mobile data (not the home Wi-Fi): the page asks for the password and then loads.
Browsers that cannot show the password prompt (some Android TV ones) get a login form with the same users; it saves a
cookie for a year. To revoke access, change `htpasswd` **and** `PUBLIC_SESSION_SECRET`, then recreate `web`.
If the router's WAN IP differs from the one at [ifconfig.me](https://ifconfig.me), the ISP uses CG-NAT and
inbound IPv4 cannot work: ask the ISP for a public IP (Digi usually provides it free on request).
The cron also publishes the Pi's stable IPv6 (AAAA), which bypasses CG-NAT; the router's IPv6 firewall
must allow inbound TCP 443 to the Pi for it to work.

## Local API migration and recovery

Do not start a fresh empty local API against existing family clients before the
D1 import. The code migration and the production data cutover are separate steps.
Never use `docker compose down -v` to update or roll back the API.

From `infra/`, prepare private UID-1000 data directories and build without
starting the service:

```sh
sudo install -d -m 700 -o 1000 -g 1000 data backups
docker compose build api
```

First rehearse with a read-only D1 export using the backend guide. For the final
cutover, deploy the compatible Worker with `READ_ONLY=1` and verify POST/PUT/DELETE
all return 503 while reads still work. Keep it frozen throughout the rollback
window. Freeze every other direct writer/import job too. Export D1 again after
in-flight writes have completed; retain the SQL privately outside Git and copy
it to `backups/d1-final.sql` on the Pi (UID 1000, mode 600).

With API stopped and `data/tv-center.sqlite` absent, import using the built image:

```sh
docker compose run --rm --no-deps -v "$PWD/backups:/backups" --entrypoint node api scripts/migrate-pi.mjs import /backups/d1-final.sql /data/tv-center.sqlite
```

The tool fails instead of overwriting an existing file. It compares all five
application tables with the export and preserves IDs, JSON, timestamps and the
legacy household key. Use separate filenames/directories for rehearsals. Do not
move a live database or copy just its main file while a WAL may contain writes.

Set `API_READ_ONLY=1` in `.env`, start/recreate `api` and `web`, and validate the
import before enabling local writes. `web` must be recreated after pulling new
single-file Nginx bind mounts. The API remains internal; do not forward port 8787.

```sh
docker compose up -d --build api
docker compose up -d --force-recreate web
docker compose exec web nginx -t
curl --fail "http://$PI_IP:8080/api/profiles"
```

Set the shell `PI_IP` to the same LAN address as `.env` for that curl command. Check the family HTTPS URL (401 without credentials, 200 after
authentication), existing profiles/lists/sources/catalog and latest progress.
Set `API_READ_ONLY=0`, recreate `api`, and verify new progress survives restart.
Only the Pi becomes writable; the old Worker stays read-only. Publish the
static-only Pages frontend and rebuild/reinstall the Tizen package after the API
origin change. TV users may need to reselect their profile; data is not deleted.

For a consistent snapshot while the API is running, choose a new destination:

```sh
docker compose run --rm --no-deps -v "$PWD/backups:/backups" --entrypoint node api backup.mjs /data/tv-center.sqlite /backups/api-YYYYMMDD-HHMMSS.sqlite
```

Schedule this daily on the host using absolute checkout paths and a timestamped
filename, retain successful copies, and copy them to another device with private
permissions. Never store passwords/tokens in the repository. A daily snapshot
gives an RPO up to 24 hours; do not claim off-device recovery until the copy and
restore have both been verified. Snapshot validation failure never publishes the
new copy or deletes the previous one.

Restore with the API stopped: preserve the old main/WAL/SHM files together in a
private recovery directory, then snapshot a verified backup into the now-absent
`data/tv-center.sqlite` path using the same backup command with paths reversed.
Start API read-only, check content, then enable writes. This is an offline restore;
the tool refuses an existing destination and must not be used to replace a live DB.

Before any local writes, rollback can restore the old Nginx/client config and
unfreeze the Worker. After local writes, freeze both sides and preserve the local
snapshot first. `scripts/migrate-pi.mjs export` creates app-only replacement SQL
for the already-migrated D1 schema. It contains DELETE/INSERT and needs a reviewed
write-quota budget: do not execute it remotely without backups, complete parity
checks and explicit cutover authorization. If D1 Free quota cannot accommodate
the transfer, keep SQLite authoritative and roll back Pi code instead.

Retain frozen D1 and independent exports for at least seven days after cutover.
Deleting Worker/D1 or migration worktrees is a separate authorized cleanup.

When `PI_IP` is a wildcard bind such as `0.0.0.0`, set `API_ALLOWED_ORIGINS`
in `.env` to the exact LAN/public browser origins, plus `null,file://` for Tizen.
A listen address is not a browser origin. Recreate `api` after changing the value.

The `api` and `sync` containers use external DNS (1.1.1.1/1.0.0.1) because the ISP DNS may
resolve the fixed torrent index to localhost (`sync` needs it for `russian-titles`). This does
not change host or other-container DNS; verify the upstream from both containers after updates.

The API build context is `backend/`; the backup helper is a separate named
context limited to `infra/scripts/`. Certificates, environment files and databases
are outside both contexts. Build with Compose so the named context is supplied.
