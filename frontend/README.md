# TV Center

Small React frontend for a TV torrent catalog, shared profiles/lists and video
URL playback. React and React DOM are the only runtime packages; esbuild produces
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

- `src/app.jsx`: React UI and request lifecycle; dialogs own focus and video cleanup.
- `src/catalog.js`: torrent sources, filters, titles and in-memory poster cache.
- `src/media.js`, `src/remote.js`: URL validation and remote navigation.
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
Set the deployed backend URL in `src/app.jsx` (`API_BASE`) and rebuild when changing it.
Worker deployment remains separate.

Existing profile IDs, lists, API requests and the `tv-center-profile:<API URL>`
localStorage key are unchanged. See [ADR.md](ADR.md) for migration and rollback.
