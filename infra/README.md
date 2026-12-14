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

TorrServer fetches torrent pieces and streams them over HTTP. It does not
transcode video in this stack. The [upstream streaming endpoint](https://github.com/YouROK/TorrServer/blob/master/server/web/api/stream.go)
accepts an encoded magnet in `link`, a **1-based** file `index`, and `play`:

```text
/torrent/stream?link=MAGNET_URL_ENCODED&index=1&play
```

Paste that URL in the local player. For multi-file torrents, first open
`/torrent/stream?link=MAGNET_URL_ENCODED&stat` in a browser and inspect
`file_stats`: use the video's `id` as `index`, not the sample, subtitles or
another episode. Buffering depends on available peers and bandwidth. Closing
the player ends its HTTP connection; TorrServer manages the remaining cache
and torrent lifetime. This is a streaming cache, not a completed-download library.

The catalog's magnet buttons keep their existing behavior. They do not yet
select a torrent file or generate a playback URL automatically. The new player
accepts the resulting HTTP URL, not a raw magnet or a torrent playlist.

## Browser and network limits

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
node --test ../frontend/player.test.mjs ../frontend/catalog.test.mjs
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
