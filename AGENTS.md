# TV Center

TV-friendly torrent browser. Frontend only: a single `index.html` served by GitHub Pages
from `main` at https://kevincd.github.io/tv-center/. No backend, no build, no dependencies.

## Hard constraints
- Everything lives in `index.html`: HTML + CSS + vanilla JS, ES5 style (`var`, function
  expressions, no semicolons). Do not add frameworks, bundlers, npm deps or a build step.
- Must keep working as a static file on GitHub Pages (HTTPS, no server).
- Target is a Tizen TV / remote control. Remote nav: arrows move focus across `.card`,
  Enter opens the torrent dialog, Escape / Back (keyCode `10009`) closes it. ArrowDown on
  the search box jumps to the first card; form controls inside `header` keep native keys.
  Any new interactive UI must keep this working. New clickable cards must have class `card`.
- UI is in Spanish with a dark, Netflix-like theme.

## Search model
- One torrent search. State: `source` (`rarbg` | `ybt` | `csv`), `lang` (`es` | `en` | `all`),
  `minSeeds` (number), `query` (text). Controls: `#source`, `#lang`, `#seeds`, `#q`.
- Defaults: The RarBg, Español (España), seeds >= 5. Filtering applies to every source:
  minimum seeds always; language by name markers except The RarBg, which filters language
  and seeds server-side. Castellano/España markers are preferred for `es`; `latino` /
  `latina` titles are dropped.
- Empty query: The RarBg browses top seeded titles of the selected language; the other
  sources search `castellano` (es), `english` (en) or `1080p` (all), since they require `q`.

## Data sources (all client-side; must be CORS-enabled)
- The RarBg: `https://therarbg.to/api/v1/search/?category=movies,tv&sort=seeders&q=&language=Spanish&min_seeders=N`
  (`Access-Control-Allow-Origin: *`). Returns `infoHash`, `magnet`, `seeders`, `size`, `imdb`.
  No key; rate limit 30 req/min. Values for `language`: `Spanish`, `English`, ...
- YourBittorrent: `https://yourbittorrent.com/api/search.json?q=<term>&sort=seeds&limit=50`
  (CORS `*`, no key). Returns `infohash`, `magnet`, `seeds`, `size_bytes`. Requires `q`.
- torrents-csv: `https://torrents-csv.com/service/search?q=<term>&size=48` (CORS `*`).
  Returns `infohash`, `name`, `size_bytes`, `seeders` (25 results max). Magnet is built from
  the infohash plus public trackers (`magnetFor`).
- Posters: Cinemeta (Stremio addon, CORS `*`, no key) `https://v3-cinemeta.strem.io/`:
  `meta/movie|series/<imdb>.json` when the source gives an `imdb` id, otherwise
  `catalog/movie|series/top/search=<title>.json`. Image URLs come from
  `images.metahub.space` (TMDB art). Fallback: Wikipedia `generator=search` + `prop=pageimages`
  on `es.`/`en.wikipedia.org`. Only the resolved URL is kept, in an in-memory cache (`posters`).
- Do NOT use: knaben API (no CORS), apibay.org (no CORS), yts.mx (no CORS), solidtorrents /
  bitsearch (redirects, unreachable), public CORS proxies (all rate-limited or key-gated).

## Code map (`index.html`, `<script>`)
- `searchRarbg`, `searchYbt`, `searchCsv`: one per source, normalize to
  `{ id, title, description, magnet, seeds, imdb? }`.
- `searchTorrents()`: picks the source function, filters with `keep()` and caps at 48.
- `keep(it)`: minimum seeds + language marker filter (skipped for The RarBg).
- `load()`: clears the grid, renders cards, ignores stale responses via the `req` counter.
- `titleOf(name)`: torrent filename -> "Title year" (cuts at the first quality tag).
- `posterFor(it)`: Cinemeta by imdb or title, then Wikipedia; caches the result.
  `wikiPoster` is the Wikipedia fallback, `noPoster` renders the old text-only card.
- `openTorrent(it)` / `#tdlg`: torrent dialog (magnet copy/open).
- `fmtSize`, `magnetFor`, `getJSON`: helpers.

## Verify locally
- Serve: `python3 -m http.server` in this repo, open http://localhost:8000 (file:// also works).
- Syntax check: extract the `<script>` body and `node --check` (or `new Function(body)`).
- Visual check:
  `google-chrome --headless=new --window-size=1400,1000 --virtual-time-budget=30000 --screenshot=out.png file:///abs/index.html`
  Network calls (sources + posters) need a few seconds; increase the budget if cards are empty.
  To preview a non-default source/query, make a temp copy and replace the final `load()` with
  e.g. `source='ybt';query='matrix';load()`.
- There is no test framework or lint script in this repo.

## Deploy
- Commit and push to `main` (`git push origin main`). GitHub Pages publishes from the repo root
  and the live site updates in ~30-60s. Verify with a cache-buster, e.g.
  `curl -s "https://kevincd.github.io/tv-center/?v=$RANDOM" | grep -q therarbg`.
- Local edits are invisible on the live site until pushed.

## Known limitations / next steps
- Torrents are listed and their magnet copied/opened only; nothing downloads in-app (a magnet
  needs an external BitTorrent client).
- No pagination: each source returns one page (capped at 48 cards).
- The same title can appear several times (one card per torrent, with its own size/seeds).
- Language detection is name-based for YourBittorrent and torrents-csv, so releases without
  language tags are hidden by the Spanish/English filter (choose "Cualquiera" to see them).
- Posters are matched by IMDb id or by title+year; ambiguous names can show another title's art
  (Cinemeta image or Wikipedia article lead image).
- These are public torrent indexes; the content is the source's and the user's responsibility.

## Working agreements
- Smallest diff that fully works; mirror the existing style; no new abstractions or deps.
- Keep the whole flow inside `index.html`.
