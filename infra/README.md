# Raspberry Pi media server

TV Center plays video URLs in its own browser player. No TV app is required.
This stack runs the same `frontend/index.html` and bundled React `frontend/assets/` on the Pi, serves complete media files
through Nginx, and converts torrents into HTTP streams through TorrServer.
Jellyfin and Plex are not needed for this flow.

## Install

Use Raspberry Pi OS Lite **64-bit** and an Ethernet connection. Install Docker
Engine and the Compose plugin using the [official Debian instructions](https://docs.docker.com/engine/install/debian/)
(the arm64 instructions apply to 64-bit Raspberry Pi OS).
Both container images provide Linux ARM64 builds. No image build is needed.
The repository includes built frontend assets; the Pi does not need Node.js.
After editing frontend source, run `npm ci && npm run build` from `frontend/`
before serving it or committing. See [the frontend guide](../frontend/README.md).

Clone this repository on the Pi, mount your media disk, then run from `infra/`:

```sh
cp .env.example .env
nano .env
sudo docker compose config --quiet
sudo docker compose up -d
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
**Descargas**. No profile or Worker is needed. The separate **Descargados** list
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
Both IDs are supplied by TorrServer, not list positions. After pulling this phase, validate and reload Nginx:

```sh
sudo docker compose exec web nginx -t
sudo docker compose exec web nginx -s reload
```

The installed TorrServer must support `/subs` (verified on MatriX.152); a missing endpoint is reported
inside the player without interrupting playback. No TorrServer image change is needed on the current Pi.
Only external text files in the torrent are handled. Embedded MKV subtitles and audio selection require
the later stages described in [ADR.md](ADR.md). Changing subtitle selection does not restart the stream.

- The TV browser must support the video container, video codec and audio codec.
  MP4 with H.264 and AAC is a practical starting point, but test your TV. MKV,
  HEVC, DTS, subtitles and HLS are dependent on browser support. There is no
  transcoder or extra JavaScript playback library in this stack.
- The GitHub Pages copy also accepts `?play=` and HTTPS video URLs. Browsers
  restrict HTTP video inside an HTTPS page. For the Pi's local HTTP URLs, use
  the copy of the web served by the Pi. Serving HTTPS remotely needs a trusted
  certificate, access control and a separate network setup.
- This configuration is for a trusted home LAN. Anyone on that network who can
  reach port 8080 can read media and start torrent streams. Do not forward the
  port to the internet. TorrServer's administration interface is not published.
- Catalog search remains client-side. To use shared profiles from the Pi's
  origin, add its exact URL (for example `http://192.168.1.50:8080`) to
  `ALLOWED_ORIGINS` in `backend/wrangler.jsonc` and deploy the Worker following
  [the backend guide](../backend/README.md). Until then the catalog and player
  work, but the account API rejects that new origin. GitHub Pages is unaffected.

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
sudo docker compose up -d
```

The images track upstream `stable-alpine` / `latest` tags. Before updating,
stop the stack and back up the `tv-center_torrserver` Docker volume if you need
to preserve its settings. Normal `down` preserves that volume and your media;
`down -v` deletes TorrServer's state. Back up the media disk separately.

## Platform configuration and TV access

`frontend/config/rpi.js` supplies the Pi web defaults; Nginx serves it without
caching. `frontend/config/tv.js` supplies the installed TV app's absolute proxy
URL, currently `http://192.168.1.140:8080/torrent`. Set `PI_IP` in the local `.env`
and the TV config to your actual reserved LAN address. The example address is
only a template. Update the Worker's allowed Pi origin when changing this address.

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
2. In `.env`, uncomment and fill `COMPOSE_FILE`, `PUBLIC_HOST` and `DUCKDNS_TOKEN` (no email: Let's Encrypt no longer sends expiry mail).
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
   */5 * * * * cd /home/kevin/tv-center/infra && . ./.env && V6=$(ip -6 -o addr show dev eth0 scope global | awk '!/temporary/{sub(/\/.*/,"",$4);print $4;exit}') && curl -s "https://www.duckdns.org/update?domains=${PUBLIC_HOST%%.*}&token=$DUCKDNS_TOKEN&ipv6=$V6" >/dev/null
   0 4 * * 1 cd /home/kevin/tv-center/infra && docker compose run --rm lego renew && docker compose exec -T web nginx -s reload
   ```

Check from mobile data (not the home Wi-Fi): the page asks for the password and then loads.
If the router's WAN IP differs from the one at [ifconfig.me](https://ifconfig.me), the ISP uses CG-NAT and
inbound IPv4 cannot work: ask the ISP for a public IP (Digi usually provides it free on request).
The cron also publishes the Pi's stable IPv6 (AAAA), which bypasses CG-NAT; the router's IPv6 firewall
must allow inbound TCP 443 to the Pi for it to work.
