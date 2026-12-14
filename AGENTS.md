# TV Center

TV-friendly entertainment center. Frontend only: a single `index.html` served by GitHub Pages
from `main` at https://kevincd.github.io/tv-center/. No backend, no build, no dependencies.

## Hard constraints
- Everything lives in `index.html`: HTML + CSS + vanilla JS, ES5 style (`var`, function
  expressions, no semicolons). Do not add frameworks, bundlers, npm deps or a build step.
- Must keep working as a static file on GitHub Pages (HTTPS, no server).
- Target is a Tizen TV / remote control. Remote nav: arrows move focus across `.card`,
  Enter opens, Escape / Back (keyCode `10009`) closes overlays. Any new interactive UI must
  keep this working. New clickable cards must have class `card`.
- UI is in Spanish with a dark, Netflix-like theme.

## Data sources (all client-side; must be CORS-enabled)
- Movies: Internet Archive `collection:feature_films` via `advancedsearch.php`; playable files
  resolved through the `metadata/<id>/files` API.
- Series: Internet Archive `collection:classic_tv`.
- Torrents: `https://torrents-csv.com/service/search?q=<term>&size=48` (returns real torrents
  with `infohash`, `name`, `size_bytes`, `seeders`; sends `access-control-allow-origin: *`).
  Magnet is built from the infohash plus public trackers.
- Torrent posters: Wikipedia API (`en.wikipedia.org/w/api.php`, `generator=search` +
  `prop=pageimages`, CORS, no API key). Only the image URL is kept, in an in-memory cache
  (`posters`); nothing is stored and the image is hotlinked from upload.wikimedia.org.
- Do NOT use apibay.org from the browser: it returns JSON but sends no CORS headers, so fetch
  is blocked on GitHub Pages.

## Code map (`index.html`, `<script>`)
- `kind`: `movies` | `series` | `torrents`. Header buttons use `data-kind`.
- `search()`: branch by kind; `torrents` delegates to `searchTorrents()`.
- `load(reset)`: fetches, renders grid, focuses first card; card markup branches per kind.
- `titleOf(name)`: turns a torrent filename into "Title year" (cuts at the first quality tag).
- `posterFor(name)`: resolves the poster URL via Wikipedia; torrent cards fall back to the old
  text card (`.txt`) when no film/series article with an image is found.
- `play(it)`: Archive playback; `openTorrent(it)`: torrent dialog (magnet copy/open).
- `fmtSize`, `magnetFor`, `searchTorrents`: torrent helpers.
- `#tdlg`: torrent dialog overlay; `#player`: video player overlay.

## Verify locally
- Serve: `python3 -m http.server` in this repo, open http://localhost:8000 (file:// also works).
- Syntax check: extract the `<script>` body and `new Function(body)` (or `node --check`).
- Visual check: `google-chrome --headless=new --window-size=1280,800 --virtual-time-budget=10000 --screenshot=out.png file:///abs/index.html`
  (to preview a non-default tab, make a temp copy with `kind` preset and the button `.on`).
- There is no test framework or lint script in this repo.

## Deploy
- Commit and push to `main` (`git push origin main`). GitHub Pages publishes from the repo root
  and the live site updates in ~30-60s. Verify with a cache-buster, e.g.
  `curl -s "https://kevincd.github.io/tv-center/?v=$RANDOM" | grep -q torrents-csv`.
- Local edits are invisible on the live site until pushed.

## Known limitations / next steps
- Torrents tab shows a real listing + magnet copy/open only; it does not download in-app (a
  magnet needs an external BitTorrent client).
- No pagination for torrents; "Cargar más" is hidden in that tab.
- The torrent source is not yet linked to catalog entries (e.g. "find a torrent for this title").
- Torrent posters come from Wikipedia: a wrong match is possible for ambiguous names, and the
  poster is the article lead image (non-free "fair use" files), not an official poster API.
- torrents-csv is a public DHT index and may return copyrighted content; that is the source's
  content and the user's responsibility.

## Working agreements
- Smallest diff that fully works; mirror the existing style; no new abstractions or deps.
- Keep the whole flow inside `index.html`.
