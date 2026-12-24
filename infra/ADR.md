# TorrServer download flow

Status: accepted within the request to send catalog magnets to TorrServer and
browse/play the returned downloads.

The frontend calls TorrServer directly: `/torrents` with `add` and `save_to_db`
registers a magnet, `list` restores server entries, and `/stream?link=HASH&stat`
returns files and current state. Playback uses the returned file ID in the
existing `/stream?link=HASH&index=ID&play` route and browser player.

The existing local Nginx proxy gains one exact POST route, `/torrent/torrents`.
This exposes torrent mutations on the trusted LAN, including actions outside
the frontend. The TorrServer administration UI and other routes stay private.
No Cloudflare Worker routes, profile list contracts or D1 schemas change.
Downloads belong to the selected TorrServer, not to an anonymous profile.

The same-origin proxy is the default. A browser-local server address supports
the static GitHub Pages deployment without adding another backend. HTTPS pages
require an HTTPS server and cross-origin servers must support CORS. Credentials
are not accepted or stored in the URL. Existing manual Downloaded marks remain
independent. No automatic mark claims a complete download from cache statistics.

TorrServer persists torrent entries after metadata resolves, not a full video
library. A separate download client, transcoding and a public HTTPS deployment
are outside this flow. Rollback reverts the UI/client, generated assets and
Nginx route together; existing TorrServer entries and profile data are preserved.

# Audio and subtitle selection in phases

Status: phase 1 accepted by the request to implement track selection in small phases; implemented and
verified locally. The physical Tizen check is pending. Phase 2 (GStreamer HLS) is in production since
2026-12-21 for browsers other than the TV.

Context verified on 2026-12-15: the Pi is a Raspberry Pi 3 Model B Rev 1.2, aarch64. The running standard
TorrServer is MatriX.152. Its Swagger includes `/subs/{hash}/{id}`; `/gst/settings` returns `built_in: false`.
Its existing image, volumes and active torrents have not been changed during this investigation.

## Phase 1: companion subtitles

Objective: a file played from Descargas exposes a subtitle selector with Desactivados and available
companion tracks; switching/off keeps the video URL, position and progress behavior intact.

Approach: pass an optional `{ base, hash, file }` subtitle source to PlayerDialog; list and fetch subtitles
through the existing TorrServer client; render one native `<track>` from a validated WebVTT Blob. This
keeps video playback independent of cross-origin track loading. Ignore upstream track URLs and construct
requests from validated IDs. Late responses cannot reattach a deselected track; Blob URLs are revoked.
The only deployment boundary change is a scoped GET Nginx route for those subtitle requests. No D1,
Worker or persisted torrent/progress contracts change. No runtime dependencies or transcoding are added.

Verification: 46 frontend tests and build pass. Chrome over HTTP at 390, 1366 and 1920 px (Tizen UA on
1920) renders real WebVTT cues over a generated MP4, switches language and disables tracks without
changing the paused position. Browser checks cover stale responses, empty lists, old-server 404s,
changing the typed video URL and Tab/native select arrows/Escape/Back. A temporary Nginx upstream
verified prefix rewriting, query preservation, POST rejection and unavailable invalid/admin paths.
Nginx syntax validation passes using the deployed image. These checks do not prove physical TV support.

Rollout: build and publish frontend source/assets; pull on the Pi, run `nginx -t`, reload Nginx and check
a torrent containing companion subtitles on the actual TV. No TorrServer restart/upgrade is needed.
Rollback: revert the phase's frontend/assets and Nginx subtitle route, reload Nginx; no data migration.

## Phase 2: GStreamer HLS for browsers (accepted 2026-12-21)

Trigger: Spider-Man: Brand New Day played silent in the tablet's browser. ffprobe showed every Spanish release with
AC3/E-AC3 (and TrueHD/DTS in the REMUX) audio; Chrome decodes none of them (`canPlayType('audio/mp4; codecs="ac-3"')`
is ''), so `<video>` plays the picture with no sound instead of failing. The user chose to solve it on the server.

Decided: replace the upstream image with TorrServer MatriX.152 `-gst` (`torrserver/Dockerfile`, same version, flags
and volume) and expose only its HLS playback paths under `/torrent/gst/` (`nginx.conf`). Video is always copied
(Transcode*/HDRToSDR off, no hardware encoder on the Pi 3); audio is copied when AAC, otherwise converted to AAC
stereo 192 kbps. `MaxTasks` 2. Supersedes the earlier "no transcoding" rule for audio only, and the approach above
(isolated `-gst` image + GStreamer runtime) is the one adopted; the TV keeps direct playback (Tizen decodes Dolby).
Discarded: VLC-only fallback (kept as an Android extra, needs an app); ffmpeg proxy in the API (new service, own
seeking); hls.js (forbidden dependency; Chrome 159 desktop, Android Chrome and Safari play HLS natively).

Evidence (Pi 3 B, own power outlet, `throttled=0x0` throughout), `[Bluray 720p][Esp]` MKV, audio track 1 (spa AC3 5.1):
probe 7 s; master playlist 3 s; output H.264 + AAC 2 ch 48 kHz spa (ffprobe); 120 s of film in 54 s (~2.2× real time,
one core ~105 % CPU), RSS ~190 MB, 64.5 °C; seeking to 1 h and back resumed within 14 s with audio. Headless Chrome 159:
direct stream decoded 0 audio bytes, HLS (prototype and production route, inside the app's player) decoded audio;
the user confirmed Spanish audio and seeking on the tablet. `audio` is the 0-based audio track index only (a
language is ignored, missing = track 0, not the default-flagged one). Seen once in the prototype: after a seek,
segment 0 failed (`cue sync boundary duration ... expected ...`); a new task did not repeat it.

Rollout: back up the stopped `tv-center_torrserver` volume, build `torrserver`, `up -d torrserver`, recreate `web`,
apply the README settings once. Verified: 29 torrents kept, settings survive restart, direct `/torrent/stream` 206,
`/torrent/gst/echo` works, `/torrent/gst/settings` 404, public host 401 without credentials.
Rollback: set `image: ghcr.io/yourok/torrserver:latest` instead of `build`, `up -d torrserver`, remove the
`/torrent/gst` locations and recreate `web`; the volume is compatible (gst settings are ignored). Frontend falls back to
direct playback when `/torrent/gst/echo` fails.

## Phase 3: audio UI and embedded text subtitles (frontend, in progress)

Objective: integrate verified audio tracks and supported embedded text subtitles into the player while
preserving resume/progress, source changes and remote navigation.

Approach and file budget are deferred until the phase 2 gate passes. Reuse its proven probe/HLS flow;
retain direct playback for sources without that capability. Do not silently add an HLS library, recode video
on the Pi 3 or substitute another player's backend. Bitmap subtitle support remains outside these phases.

Verification: real track changes, close/reopen, seek/resume, source changes, server-unavailable fallback,
three viewport sizes and the physical TV. A failed phase 2 gate requires revisiting this approach before
production infrastructure or the public client contract changes.

# Public HTTPS access to the Pi

Status: accepted by the request to reach the Pi from outside with its public IP and a cheap domain,
with Nginx forwarding API calls to Cloudflare. Replaces "never expose it to the internet" for the new entry only.

An optional compose override publishes 443 with Let's Encrypt and HTTP basic auth over every path; after
authentication it proxies to the unchanged LAN server, so one set of routes and method limits applies.
Port 8080 stays LAN-only and unauthenticated, so the TV and the Tizen app keep working unchanged.
The name is a free DuckDNS subdomain updated by a host cron; certificates use DNS-01, so port 80 stays closed.
The Pi page calls the Worker through a same-origin `/api/` proxy that drops `Origin`; the Worker already
accepts Origin-less requests, so no Worker deploy or `ALLOWED_ORIGINS` change is needed.

Discarded: Cloudflare Tunnel (needs a paid domain on Cloudflare, and serving video through the free CDN
conflicts with its terms); a paid domain (DuckDNS costs nothing and can be swapped later by changing
`PUBLIC_HOST` and the DNS-01 provider); no auth (would publish media and torrent mutations).
Risks: one shared password protects everything; basic auth has no lockout. CG-NAT on the ISP would
block inbound IPv4 (IPv6 then needs a router pinhole and an AAAA record).
Rollback: remove `COMPOSE_FILE` from `.env`, recreate `web`, delete the router port forward. Reverting
`config/rpi.js` to the Worker URL also needs the Pi origin back in `ALLOWED_ORIGINS`.

# Family API on Raspberry Pi with SQLite

Status: deployed on 2026-12-17 after explicit user authorization; capacity and electrical stability remain unverified. See CAPACITY-STUDY.md for the deployment and backup record.

Context: the API is lightweight but Worker/D1 request and row quotas impose limits
on a hobby/family service. Streaming already runs on the Pi. The user selected
the authenticated Pi HTTPS web entry for family access and GitHub Pages as a
static alternative, replacing the initial keep-Cloudflare recommendation.

Run the existing Web Request/Response handler in a Node.js 24 ARM64 container,
with node:sqlite persistence and the small D1 result adapter already used by the
tests. Keep the existing repositories, schema, IDs, validation, Spanish errors
and API routes. Nginx forwards /api/ to the internal container, never a new public
port. Preserve exact-origin CORS for local development and packaged Tizen; public
access keeps the existing Basic auth. No new runtime dependencies or login UI.

Pages uses no API, starts with the existing direct torrent catalog and retains
bundled languages. Pi uses its same origin; the packaged TV config uses the Pi
LAN API. Existing Pi profile-selection keys remain stable; TV users may need to
reselect a profile after its API origin changes. No stored profile data is reset.

Migration freezes all old writes before a consistent D1 export; imports preserve
all five application tables, timestamps and legacy household keys. Verify content
and SQLite integrity before enabling the Pi as the sole writer. Keep D1 read-only
and independent exports through a seven-day observation period. After local writes,
rollback requires preserving and reconciling those writes, within D1 Free quotas;
otherwise retain the authoritative SQLite data and roll back Pi code. Never switch
to a stale database or remove volumes as an implicit rollback.

Tradeoffs: metadata/progress now depend on home power, disk and ISP; consistent
backups must be copied off the Pi and restored in a rehearsal. Shared profiles
remain a trusted-family model, not individual access control. Fifty API sessions
are a measurement target; this decision does not promise fifty video streams.

Discarded: a paid plan, a cross-origin Pages login, a new SQL backend, dual writes,
a D1 emulation framework and routing video through Cloudflare.

Verification and rollout evidence live in CAPACITY-STUDY.md. Production cutover
requires a verified ARM64 image, real device compatibility, a data export/import
rehearsal and restored backup. Worker/D1 deletion is a separate authorized step.

# Catalog sync daemon on the Pi

Status: accepted, phase 3 of `backend/CATALOG-SYNC-PLAN.md`.

A Compose service `sync` runs the catalog jobs from the API image as its own long-lived
process (`node sync.mjs`), sharing the SQLite file through WAL and the existing 5 s busy
timeout, so the API is never blocked by a load. Scheduling is in the daemon, not host
cron: at start and hourly it runs every job whose last success is missing or over 24 h
old. This gives catch-up after any power-off without a second scheduler, and failed jobs
retry hourly. The first TMDB load runs in 1,000-title slices back to back; its cursor is
committed per batch, so a kill or power cut resumes, never restarts. The daemon starts no
job during 04:00-04:59 in `TZ`, leaving the SD and RAM to the 04:20 host backup.

`sync` depends on a healthy `api` because both would otherwise apply migrations at the
same time. `init: true` makes SIGTERM stop Node immediately. Keys come from `infra/.env`.

Discarded: host cron per job (no catch-up, one container start per job), running jobs
inside the API process (blocks requests and shares its memory), a fixed daily time
(missed when the Pi is off then).

Rollback: `docker compose stop sync` (or remove the service); the API and lists are
unaffected and the synced rows stay until phase 4 serves them.

Phase 6 (2026-12-18): `sync` gets the same 1.1.1.1/1.0.0.1 DNS as `api`, because the `russian-titles` job queries
the torrent index the ISP DNS hides (`backend/ADR.md` → Russian titles only with torrents). Rollback: remove the line.

## Packaged TV app through the public entry (2026-12-18)

Decided (user): the Tizen WGT can target the public HTTPS host (`TV_CENTER_URL` at build time, never committed). A 401
from the API opens a login dialog; the Basic-auth header is saved on the device (`tv-center-auth:<apiBase>`), never in
the WGT. `fetch` sends `Authorization` only to that origin, so
`OPTIONS` preflights skip auth in `public.conf.template` (they return no data) and the API/TorrServer CORS allow the header.

Known limit accepted by the user: `<video>`/subtitle URLs cannot carry the header, so playback through the public
host fails; catalog, profiles, lists and TorrServer requests work. Changing `htpasswd` revokes every device;
each one then asks to log in again.

Discarded: password embedded in the WGT (first version; replaced by the login), secret path prefix (plays video;
user preferred the password), hosted web app (reverses the
no-hosted-scripts decision; Tizen auth prompt and remote keys unverified), credentials in URLs (blocked by Chromium).

Rollback: rebuild the WGT without `TV_CENTER_URL`; revert the `map` in `public.conf.template` and recreate `web`.

## Login form and session cookie on the public entry (2026-12-24)

Decided (user): an Android TV browser (WebView) got the 401 and never sent credentials, because it has no Basic-auth
prompt. The 401 body is now a login form; `/login` checks the same `htpasswd` and sets an HttpOnly, Secure cookie that
Nginx accepts instead of Basic auth. Browsers with a prompt, VLC and the packaged TV app keep using Basic auth.

Accepted limit: the cookie is one shared secret, so removing a user from `htpasswd` does not log out browsers that used
the form; rotate `PUBLIC_SESSION_SECRET` too. Discarded: serving the app without auth plus its LoginDialog (`<video>`
cannot send the header), per-user sessions (need a backend).

Rollback: revert `public.conf.template`, `compose.public.yaml` and `login.html`, then recreate `web`.
