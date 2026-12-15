# TV Center

TV-friendly torrent browser. Static React frontend loaded by `index.html`, served by GitHub Pages
from `main` at https://kevincd.github.io/tv-center/. Anonymous profiles and lists use
a separate Cloudflare Workers + D1 backend on the Free plan (see `backend/README.md`).

## Hard constraints
- Frontend uses React: `frontend/src/app.jsx` wires state, one file per component in `frontend/src/components/`, styles in `frontend/src/styles.css` and shared logic
  in `frontend/src/catalog.js`, `frontend/src/media.js` and `frontend/src/remote.js`. Keep it small: no router, UI kit
  or state library. Match the existing `var`/function style and omit semicolons in source.
- Build from `frontend/` with `npm ci && npm run build`. Commit `frontend/assets/app.js` and `frontend/assets/app.css` alongside
  source changes and generated root `index.html`: GitHub Pages serves the repo root; Docker mounts `frontend/`.
  Generated bundles are not hand-edited. See `frontend/README.md` and `frontend/ADR.md`.
- The catalog must keep working statically on GitHub Pages even without the backend.
  API functionality needs a deployed HTTPS Worker and `API_BASE` configured in `frontend/src/api.js`.
- Backend modules live in `backend/`: HTTP and validation in `worker.mjs`, all SQL in
  `data.mjs`, schema in versioned migrations. No runtime deps; Wrangler is dev tooling.
- Keep hosting on free plans. Never commit secrets, local databases or `.dev.vars`.
- Target is a Tizen TV / remote control. Remote nav: arrows move focus across `.card`,
  Enter opens the torrent dialog, Escape / Back (keyCode `10009`) closes it. ArrowDown on
  the search box jumps to the first card; form controls inside `header` keep native keys.
  Any new interactive UI must keep this working. New clickable cards must have class `card`.
- UI is in Spanish with a dark, Netflix-like theme.
- Responsive: phones (`max-width: 600px`) get a compact, non-sticky header; TV browsers (Tizen/webOS
  user agent) get `html.tv` for a 10-foot layout. Check 390, 1366 and 1920 px (TV UA) after UI changes.

## Search model
- One torrent search. State: `source` (`rarbg` | `ybt` | `csv` | a custom source id), `lang` (`es` | `en` | `ru` | `all`),
  `minSeeds` (number), `query` (text). Controls: `#source`, `#lang`, `#seeds`, `#q`.
- Defaults: The RarBg, Español (España), seeds >= 5. Filtering applies to every source:
  minimum seeds always; language by name markers except The RarBg, which filters language
  and seeds server-side. Castellano/España markers are preferred for `es`; `latino` /
  `latina` titles are dropped. `ru` (Russian audio) uses `language=Russian` on The RarBg
  and `RUS`/`Russian`/Cyrillic name markers elsewhere; posters fall back to `ru.wikipedia.org`.
- Empty query: The RarBg browses top seeded titles of the selected language; the other
  sources search `castellano` (es), `english` (en), `rus` (ru) or `1080p` (all), since they require `q`.
- Series view (`#view` = `series`): same search and filters, but The RarBg uses `category=tv`. Results are
  grouped client-side by show (`groupSeries`) using `episodeOf` (`S01E02`, `1x02`, `Cap.102`, season packs as
  episode 0); unrecognized torrents are hidden. A show card opens `SeriesDialog` (`#edlg`), whose episodes open
  the torrent dialog. Escape/Back closes the torrent dialog first, then the series dialog.

## Data sources (all client-side; must be CORS-enabled)
- The RarBg: `https://therarbg.to/api/v1/search/?category=movies,tv&sort=seeders&q=&language=Spanish&min_seeders=N`
  (`Access-Control-Allow-Origin: *`). Returns `infoHash`, `magnet`, `seeders`, `size`, `imdb`.
  No key; rate limit 30 req/min. Values for `language`: `Spanish`, `English`, ...
  Some ISP DNS servers (Spain) resolve `therarbg.to` to `127.0.0.1`; when the direct request fails the
  frontend retries the same query through the Worker (`/api/rarbg`, fixed host, whitelisted params).
- YourBittorrent: `https://yourbittorrent.com/api/search.json?q=<term>&sort=seeds&limit=50`
  (CORS `*`, no key). Returns `infohash`, `magnet`, `seeds`, `size_bytes`. Requires `q`.
- torrents-csv: `https://torrents-csv.com/service/search?q=<term>&size=48` (CORS `*`).
  Returns `infohash`, `name`, `size_bytes`, `seeders` (25 results max). Magnet is built from
  the infohash plus public trackers (`magnetFor`).
- Posters: Cinemeta (Stremio addon, CORS `*`, no key) `https://v3-cinemeta.strem.io/`:
  `meta/movie|series/<imdb>.json` when the source gives an `imdb` id, otherwise
  `catalog/movie|series/top/search=<title>.json`. Image URLs come from
  `images.metahub.space` (TMDB art). Fallback: Wikipedia `generator=search` + `prop=pageimages`
  on `es.`/`en.`/`ru.wikipedia.org`. Only the resolved URL is kept, in an in-memory cache (`posters`).
- Custom sources: global list in D1 (`/api/sources`), managed from the "Fuentes" dialog (`#sdlg`).
  Each is an HTTPS URL template with `{q}` plus dot paths to the results array, infohash, name, seeds
  and optional size (`searchCustom` in `catalog.js`). Results are untrusted: only 40-hex infohashes are kept
  and the magnet is always built with `magnetFor`. They filter like YourBittorrent/torrents-csv and need CORS.
- Do NOT use: knaben API (no CORS), apibay.org (no CORS), yts.mx (no CORS), solidtorrents /
  bitsearch (redirects, unreachable), public CORS proxies (all rate-limited or key-gated).

## Code map
- `frontend/src/app.jsx`: React App state (search, profiles, lists) and wiring of components.
- `frontend/src/components/`: one file per component (`TorrentCard`, `TorrentDialog`, `Downloads`,
  `ProfileDialog`, `PlayerDialog`, `SourcesDialog`, `SeriesCard`, `SeriesDialog`). New UI goes in its own file here.
- `frontend/src/api.js`: backend client and profile storage. Profile storage keys and backend contracts
  stay unchanged. `API_BASE` is configured here.
- `frontend/src/dialog.js`: `useDialogFocus`, focus in/out for dialogs.
- `frontend/src/catalog.js`: source normalization, `searchTorrents(options)`, `keep(it, options)`,
  title cleanup and poster resolution. Options are explicit, not shared mutable state.
- `frontend/src/media.js`: video URL validation, including HTTP/HTTPS restrictions.
- `frontend/src/remote.js`: remote navigation over `.card` elements and open dialogs.
- `frontend/index.html`: canonical entry; `frontend/assets/`: bundled JS/CSS.
- Root `index.html` is generated by `frontend/build.mjs` for GitHub Pages; do not hand-edit it.

## Verify locally
- From `frontend/`: `npm ci`, `npm test`, `npm run build`. Use Node.js 24+ for local tooling.
- Serve built files with `python3 -m http.server 8000`; or `npm run dev --prefix frontend` for a watched build
  at http://127.0.0.1:8000 (refresh after edits). Catalog still works without the backend.
- Profiles/lists: follow `backend/README.md` for Wrangler + D1; localhost previews call
  port 8787. Run `npm test` in `backend/`.
- Docker: `docker compose -f infra/compose.yaml up -d` after building assets. See `infra/README.md`.
- Visual check: serve over HTTP and use headless Chrome or the browser. Check arrows, Enter,
  Escape/Back (10009), profile persistence, list operations and `?play=` playback.
- Tests use Node's built-in test runner. Real TV/browser compatibility still needs device checks.

## Deploy
- Run `npm run build --prefix frontend`, commit source, `frontend/assets/` and root `index.html`, and push to `main` (`git push origin main`). GitHub Pages publishes from the repo root
  and the live site updates in ~30-60s. Verify with a cache-buster, e.g.
  `curl -s "https://kevincd.github.io/tv-center/?v=$RANDOM" | grep -q frontend/assets/app.js`.
- Local edits are invisible on the live site until pushed.
- Worker/D1 are deployed separately; a git push only publishes the static frontend.
  See `backend/README.md` for D1 creation, migrations and API URL configuration.

## Known limitations / next steps
- Profiles are globally shared without authentication, across devices and networks.
  Any visitor can select a profile and change its lists. Lists remain independent
  per profile and torrent infohash. Downloaded is a manual mark.
- Existing IP-era profile IDs and lists are preserved. The legacy `household_key`
  column is retained for compatibility, not access control; new profiles use `shared`.
  IP headers and secrets are no longer required. Duplicate aliases use short IDs in UI.
- Downloads use TorrServer through the local `/torrent` proxy or a browser-configured HTTPS/CORS server.
  TorrServer saves torrent entries and streams a cache; it does not retain complete downloaded videos.
- No pagination: each source returns one page (capped at 48 cards).
- The same title can appear several times (one card per torrent, with its own size/seeds).
- Language detection is name-based for YourBittorrent and torrents-csv, so releases without
  language tags are hidden by the Spanish/English/Russian filter (choose "Cualquiera" to see them).
- Posters are matched by IMDb id or by title+year; ambiguous names can show another title's art
  (Cinemeta image or Wikipedia article lead image).
- These are public torrent indexes; the content is the source's and the user's responsibility.

## Working agreements
- Smallest diff that fully works; mirror the existing style; no new abstractions or deps.
- Keep frontend source in `frontend/src/`, generated files in `frontend/assets/`, and storage details isolated in `backend/data.mjs`.
