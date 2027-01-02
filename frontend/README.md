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
- `src/api.js`: backend client and remembered profile; `src/config.js`: deployment settings.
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

For the installable Samsung TV build, signing instructions and current network
limitations, see [Tizen app](../tizen/README.md). Run `npm run build:tizen` here to
produce the web build and an unsigned WGT from the same frontend. Header controls
now support arrow traversal; Up/Down leaves the video for player controls.

## Publish and run on the Pi

From `frontend/`, run `npm run build` after source edits, and **commit source,
`frontend/assets/` and the generated root `index.html` together**. GitHub Pages continues to publish the repository root from
`main`, without a new Actions workflow or hosting setting. Asset paths are relative
so the site works under `/tv-center/` as well as at the Pi's root URL.

Docker mounts `frontend/index.html`, `frontend/assets/` and `frontend/config/` read-only. The Pi needs Docker, not Node.js.
See [infra/README.md](../infra/README.md) for files, TorrServer and networking.
Set the deployed backend URL in the corresponding `config/*.js` file. Web settings take effect on reload; rebuild and reinstall the WGT for TV settings.
Pi API deployment remains separate from the frontend build.

Existing profile IDs, lists, API requests and the `tv-center-profile:<API URL>`
localStorage key are unchanged. See [ADR.md](ADR.md) for migration and rollback.

The **Tipo** filter requests movies (**Películas**), series (**Series**) or both (**Todos**)
directly from The RarBg or YourBittorrent using their category query parameter. Changing it starts a new
source search. It is disabled for CSV/custom sources. Lists and downloads hide the filter bar.
Cinemeta never determines the type filter. Cinemeta supplies informational type labels and posters by IMDb or a unique
title/year match; ambiguous results, unavailable metadata and requests exceeding ten seconds show
**Sin identificar** and remain visible unless a genre is selected. Metadata uses only memory and never changes saved list entries.
Reload the page to retry failed lookups.

## Downloads

Click a catalog or profile-list card (or press Enter) to open its options
dialog for lists, TorrServer and copying the magnet. On the remote, Right focuses the **Visto**
button and Left returns to the poster. Select a profile to enable manual marks.

Use **Reproducir desde URL o magnet** to play an HTTP(S) URL or paste a BTIH magnet.
Submitting a magnet saves it in TorrServer and opens the file picker. The `?play=` link accepts video URLs only.
Choose **Descargar** in the Options dialog, or **Ajustes y fuentes → Ver → Descargas** to reopen
TorrServer's saved torrents. Select a video file or episode to play it.
Downloads are shared by everyone using that TorrServer, independently of profiles.
The **Vistos** profile list reuses all previous manual marks in **Descargados**.
For an IMDb title, select a release and confirm **Marcar como visto**. Each mark still identifies one torrent.

The Pi uses the same-origin `/torrent` proxy. For GitHub Pages, configure an
HTTPS TorrServer/proxy base URL in Descargas; it must support CORS for the site.
The server address is stored as `tv-center-torrserver` in this browser.
TorrServer provides a streaming cache, not permanent complete downloads or
transcoding. See [the server guide](../infra/README.md) for setup and limits.

## External subtitles (phase 1)

When playing a file from **Descargas**, the player lists the companion subtitle files found in that
torrent. Use **Subtítulos** to select a language/file or **Desactivados**. Switching subtitles preserves
the video position. **Actualizar subtítulos** (the circular arrow in **Audio y subtítulos**) retries discovery after missing metadata or a connection error.
If the text does not match the audio, **−5 s / −0,5 s** (earlier) and **+0,5 s / +5 s** (later) adjust it until another subtitle is chosen.
Errors and empty subtitle lists do not prevent watching the video.

This requires a TorrServer version with `GET /subs/{hash}/{id}` (verified on the Pi's MatriX.152),
and the scoped Nginx route in [the server guide](../infra/README.md). TorrServer converts companion
SRT/ASS/SSA/VTT files to UTF-8 WebVTT; embedded MKV tracks, bitmap subtitles and audio selection are
outside phase 1. ASS/SSA styles and positioning are lost in conversion. Typed video URLs and `?play=`
keep their existing behavior. No dependencies or saved preferences are added. Validate captions on the
actual Tizen device before proceeding with the later audio phases in [the decision log](../infra/ADR.md).

## IMDb catalog

The default **Fuente → IMDb** browses movies/series from the backend's official
IMDb dataset import, with posters from Cinemeta and IMDb ratings. Use Ctrl/Cmd+K to search by title
or original title, optionally combined with **Películas** or **Series**. Enter applies the search
immediately and Escape clears it. Genre and sorting apply to the loaded page. Genres come from Cinemeta.
Language and quality narrow the releases in the title dialog and direct torrent searches.
The selected language is a condition for candidate releases, with Spanish (Spain) as the default.
Declared audio or associated subtitles can satisfy it. Spain Spanish needs an explicit regional tag;
generic Spanish/VOSE have an unconfirmed variant. MULTI/DUAL alone never prove a language.
Unknown releases remain under **Revisar fuentes sin verificar**; incompatible variants require
**Cualquiera**. Forced subtitles alone do not declare a full translation. Changing the language applies
the same rules to English or Russian. **Ajustes → Seeds mínimos** also applies to the title drawer;
low-seed candidates require explicit disclosure and never back the primary play action.

**Reproducir candidata** opens the source details. Both playback and download require
**Continuar con esta fuente** after a warning; navigating, saving a list entry and reviewing unknowns
do not start a torrent. **Inspeccionar metadata** voluntarily asks the configured TorrServer for file
names and sizes using stat, without play/preload/save. It can find an episode or companion subtitle,
but cannot identify embedded MKV audio/subtitle tracks. File names remain declarations, not proof.
Successful results are shared in memory for ten minutes; failures can be retried. Inspection errors
never turn an unknown release into a candidate. If several movie videos or episode matches exist,
choose the file explicitly. Subtitle selection remains available through the existing player controls.

Opening a title shows aggregate quality/language badges only when one release supplies both tags.
The web URL keeps `tipo`, `genero`, `idioma`, `calidad`, `orden` and `q` for sharing and Back navigation.
**Mi lista** opens **Favoritos**. All three profile lists are available under **Ajustes y fuentes → Ver**.
With an updated API, + Mi lista saves the movie or series itself, even without a
playable source or selected episode. Reopening retains its title context and stored
metadata. Existing saved magnets remain available; known IMDb entries appear once.
Quitar removes the title's favorites and Deshacer restores them, including saved
releases. Older APIs keep legacy lists available and disable title saving until
support is available. The installed TV app needs its own future update to see
title-only favorites. No deployment happens as part of local development.

During playback, waiting for data keeps the controls visible and shows a status.
A playback failure offers Reintentar vídeo, which reloads the same stream at the
current position while keeping its episode and subtitles. Errors distinguish a
connection interruption, unsupported format and blocked autoplay. A different
video URL starts at zero; retrying does not submit unfinished URL edits. Retrying
cannot make an unsupported codec playable; choose another source or use VLC on a
supported device when needed.

Optional real-API browser check: `node frontend/favorites-check.cjs /path/to/puppeteer-core`
from the repository root. It uses disposable loopback HTTP/SQLite services and
blocks external requests; it does not use a production API or TorrServer.

Select a media poster, choose a release, then use the existing
list, copy-magnet or TorrServer download controls. The releases dialog supports
arrows, Enter, Escape/TV Back and retry. It only lists torrents with a verified
IMDb association; an empty result does not prove that no release exists anywhere.
If the media API cannot load, browsing switches to The RarBg. Direct sources still
work statically without the backend. The initial IMDb import contains the 20,000
most-voted eligible titles; each response shows up to 24 by vote count. There is
no automatic refresh or pagination. Import/update instructions are in the backend
README. IMDb data is for personal, non-commercial use.

## Platform configuration

| Entry | Configuration | API | Default TorrServer |
|---|---|---|---|
| GitHub Pages (root `index.html`) | `config/remote.js` | None; static direct-source catalog | Empty; configure an HTTPS/CORS endpoint in Downloads |
| Pi / development (`frontend/index.html`) | `config/rpi.js` | Same-origin Pi API; localhost uses port 8787 | Same-origin `/torrent` |
| Packaged Tizen (`tizen/dist/index.html`) | `config/tv.js`, copied to `config.js` | Pi LAN API at `http://192.168.1.140:8080` | `http://192.168.1.140:8080/torrent` |

Each entry loads its configuration before the shared app. A valid saved
`tv-center-torrserver` value takes priority; invalid/mixed-content values fall
back to that platform's default. No saved data is renamed or deleted. Update
`config/tv.js` if the Pi address changes; also recreate the Pi API with its updated Compose allowlist. GitHub Pages cannot stream from the HTTP LAN proxy.
