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
