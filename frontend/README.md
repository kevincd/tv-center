# TV Center

Small React frontend for a TV torrent catalog, shared profiles/lists and video
URL playback and TorrServer downloads. React and React DOM are the only runtime packages; esbuild produces
static files. No router, UI framework, CDN runtime or frontend server is required.

## Develop and verify

Use Node.js 24+:

```sh
cd frontend
npm ci
npm test
npm run build
npm run dev
```

Open http://127.0.0.1:8000 and refresh after edits. `npm run dev` watches and
rebuilds the files, and serves them at that address. Alternatively, serve the
build with `python3 -m http.server 8000`. The catalog works independently of the
backend. For profiles and lists, start Wrangler using [the backend guide](../backend/README.md).

- `src/app.jsx`: React App state and request lifecycle.
- `src/components/`: one file per component; dialogs own focus (`src/dialog.js`) and video cleanup.
- `src/api.js`: backend client, `API_BASE` and remembered profile.
- `src/catalog.js`: torrent sources, filters, titles and in-memory metadata/poster caches.
- `src/media.js`, `src/remote.js`: URL validation and remote navigation.
- `src/torrserver.js`: magnet submission, saved downloads, file metadata and stream URLs.
- `src/styles.css`: existing Spanish dark theme.
- `index.html`, `assets/`: frontend entry and generated production JS/CSS.
- `build.mjs`: bundles assets and generates the repository-root entry for GitHub Pages.

The build targets Chrome 55 syntax for older TV browsers; it does not add runtime
polyfills or media codecs. Validate on the actual Tizen model. Remote arrows,
Enter, Escape/Back (10009), native header controls and native video controls are
preserved. URLs can open the player using `?play=` as before.

## Publish and run on the Pi

From `frontend/`, run `npm run build` after source edits, and **commit source,
`frontend/assets/` and the generated root `index.html` together**. GitHub Pages continues to publish the repository root from
`main`, without a new Actions workflow or hosting setting. Asset paths are relative
so the site works under `/tv-center/` as well as at the Pi's root URL.

Docker mounts `frontend/index.html` and `frontend/assets/` read-only. The Pi needs Docker, not Node.js.
See [infra/README.md](../infra/README.md) for files, TorrServer and networking.
Set the deployed backend URL in `src/api.js` (`API_BASE`) and rebuild when changing it.
Worker deployment remains separate.

Existing profile IDs, lists, API requests and the `tv-center-profile:<API URL>`
localStorage key are unchanged. See [ADR.md](ADR.md) for migration and rollback.

The **Tipo** filter requests movies (**Películas**), series (**Series**) or both (**Todos**)
directly from The RarBg or YourBittorrent using their category query parameter. Changing it starts a new
source search. It is disabled for CSV/custom sources, profile lists and downloads. Returned torrents are
never filtered by Cinemeta. Cinemeta supplies informational type labels and posters by IMDb or a unique
title/year match; ambiguous results, unavailable metadata and requests exceeding ten seconds show
**Sin identificar** and remain visible. Metadata uses only memory and never changes saved list entries.
Reload the page to retry failed lookups.

## Downloads

Click a catalog or profile-list card (or press Enter) to open its options
dialog for lists, TorrServer and copying the magnet. The **Options** (**Opciones**)
button opens the same dialog; on the remote, Right enters it and Left returns to the card.

Choose **Descargar** in the Options dialog, or **Ver → Descargas** to reopen
TorrServer's saved torrents. Select a video file or episode to play it.
Downloads are shared by everyone using that TorrServer, independently of profiles.
The **Descargados** profile list remains a manual mark.

The Pi uses the same-origin `/torrent` proxy. For GitHub Pages, configure an
HTTPS TorrServer/proxy base URL in Descargas; it must support CORS for the site.
The server address is stored as `tv-center-torrserver` in this browser.
TorrServer provides a streaming cache, not permanent complete downloads or
transcoding. See [the server guide](../infra/README.md) for setup and limits.

## External subtitles (phase 1)

When playing a file from **Descargas**, the player lists the companion subtitle files found in that
torrent. Use **Subtítulos** to select a language/file or **Desactivados**. Switching subtitles preserves
the video position. **Actualizar subtítulos** retries discovery after missing metadata or a connection error.
Errors and empty subtitle lists do not prevent watching the video.

This requires a TorrServer version with `GET /subs/{hash}/{id}` (verified on the Pi's MatriX.152),
and the scoped Nginx route in [the server guide](../infra/README.md). TorrServer converts companion
SRT/ASS/SSA/VTT files to UTF-8 WebVTT; embedded MKV tracks, bitmap subtitles and audio selection are
outside phase 1. ASS/SSA styles and positioning are lost in conversion. Typed video URLs and `?play=`
keep their existing behavior. No dependencies or saved preferences are added. Validate captions on the
actual Tizen device before proceeding with the later audio phases in [the decision log](../infra/ADR.md).

## IMDb catalog

The default **Fuente → IMDb** browses movies/series from the backend's official
IMDb dataset import, with posters from Cinemeta and IMDb ratings. **Tipo** is the
only media filter currently sent by the frontend. Name, minimum rating and year
filters are available in the backend API. Text search, language and minimum seeds
remain available for direct torrent sources; language does not filter IMDb releases.

Select **Ver torrents** on a media card, choose a release, then use the existing
list, copy-magnet or TorrServer download controls. The releases dialog supports
arrows, Enter, Escape/TV Back and retry. It only lists torrents with a verified
IMDb association; an empty result does not prove that no release exists anywhere.
If the media API cannot load, browsing switches to The RarBg. Direct sources still
work statically without the backend. The initial IMDb import contains the 20,000
most-voted eligible titles; each response shows up to 24 by vote count. There is
no automatic refresh or pagination. Import/update instructions are in the backend
README. IMDb data is for personal, non-commercial use.
