# IMDb media catalog

## Outcome and scope

Browse movies and series from an IMDb-backed catalog, open a title to obtain its torrent releases, then use the existing torrent/list/download/player flow. The backend accepts name, type, minimum rating and exact year; the first frontend uses only type. Language filtering is outside this module. Existing direct torrent sources remain the static/offline fallback.

Natural footprint: backend media controller/service/repository, migration, import script, Worker routing and boundary tests; frontend catalog wiring, media card/dialog, remote dialog handling and tests; generated assets and module documentation. The new API/schema and requested layering are authorized by the goal; the rationale is in ADR.md.

## Phases

1. Data/API: import IMDb basics and ratings, implement validated filters and deterministic 24-item results. Verify compressed fixtures, actual SQLite SQL and HTTP boundary tests, import production data, deploy Worker, smoke filters; commit/push.
2. Enrichment: resolve posters with Cinemeta using known type/IMDb ID; fetch torrents for the selected title through a fixed upstream, without language filtering. Verify matching, normalization, upstream failure and production responses; commit/deploy/push.
3. Frontend: make IMDb catalog available, filter by type, open remote-compatible releases dialog, preserve direct sources and list/download flows. Verify tests/build, HTTP browser layouts at 390/1366/1920 and keyboard/Back; commit/push and check Pages.

## Decisions and recovery

- IMDb supplies daily gzip TSV files, not a query API or posters: https://data.imdb.com/non-commercial-datasets/ . Join title.basics and title.ratings by tconst; movie maps to movie, tvSeries/tvMiniSeries to series. Exclude adult, episode and unrated titles. Missing year remains null.
- D1 Free has 100k writes/day including indexes. Initial import is the 20,000 most-voted eligible titles, merged by ID, with two browse indexes. Refresh updates changed rows and retains previously imported titles. No destructive replacement and no imported data in git.
- Ratings mean minimum averageRating (0–10), year is exact startYear, names match literal case-insensitive substrings in primary/original title. Default order is votes descending, then ID. Results capped at 24.
- Fetch torrents on title opening, rather than one upstream query per card, to respect rate limits. Artwork failure must not hide IMDb titles; torrent failures must be visible and retryable.
- Reuse the existing production DB, Free plan and source integrations. No runtime dependencies or secrets.

## Evidence / next action

Planning verified existing clean main (apart from unrelated .claude/), Node 26, installed tooling and Cloudflare OAuth access. Direct local therarbg.to is blocked; verify from Worker egress during phase 2. Phase 1 verified: 13 backend tests pass; official 2026-12-15 datasets imported (20,000 titles, 80,000 indexed writes, 2.95 MB DB). Worker version 1faf7969-d5b2-4119-ac3d-94bd3a1b803a deployed. Production name=matrix&type=movie&year=1999&rating=8.5 returns tt0133093, rating 8.7. Phase 2 verified: 14 backend tests pass, Worker 8ce99ae3-1c23-484f-ae2c-a5d492417e06 deployed; production movie and series each return 24 correctly typed items with 24 posters, Matrix returns 18 verified releases. Phase 3 implemented and locally verified: frontend npm ci, 47 tests, production build and diff check pass. Chrome over HTTP against the deployed backend passes 390/1366/1920 (TV UA at 1920), native movie/series selector, grid/dialog arrows, Enter, Escape/10009, focus restoration and release → existing torrent dialog. Network observation confirms only type is sent. Injected API failure confirms static fallback; injected release failure confirms visible error and successful retry. Screenshots visually checked. Release step: push this phase and verify Pages assets and hosted UI before closing the goal. Real Tizen hardware and live TorrServer playback are not available in this verification. RarBg requires title text, not IMDb ID in q; query title and retain exact IMDb matches.

## Release acceptance checks

- Backend: actual official import, filtered SQLite/HTTP tests, deployed movies/series with artwork and real Matrix releases are verified above.
- Frontend: source and generated assets are committed together; no root entry diff is expected when the build's asset paths stay the same.
- Final hosted verification: compare Pages app.js to the committed bundle, load https://kevincd.github.io/tv-center/ in Chrome, open a real title/release and confirm the existing torrent dialog. Record the observed result in the final handoff.
- No extra dependencies, account upgrades, language module changes, profile/list rewrites or unrelated .claude/ changes.
