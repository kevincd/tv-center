# Own catalog synced daily: TMDB + IMDb + OMDb + Wikidata

Living plan and decision log (approved 2026-12-18). Measurements and terms: `DATA-STUDY.md`.
Process rules: a phase closes only when its verification passes; the next one never starts with open
questions; every phase leaves `main` building with green tests (unfinished parts not wired in);
commit only working states; push/deploy only when nothing breaks and after a verified Pi backup.

## Context
- `/api/media` serves a 20k-title IMDb subset imported **once by hand** (`scripts/import-imdb.mjs` → SQL).
  No refresh, no paging, capped at 250.
- Every catalog page triggers up to 250 Cinemeta poster lookups (`poster()` in `media-service.mjs`;
  1 h / 32-entry cache in `upstream.mjs`); `TitleDrawer.jsx` asks Cinemeta again. Data that rarely
  changes is downloaded over and over.
- Torrents are fetched live from RarBg only when a title is opened (`/api/media/:imdb/torrents`).
  **Unchanged by this work.**
- Pi 3B, 904 MB RAM (~334 MB available), SD only (24 GB free), DB 2.9 MB, unresolved undervoltage
  flags. Daily backup 04:20 + hourly rsync to the workstation.

## Objective (observable)
- The Pi DB refreshes itself daily and right after > 24 h powered off.
- Paged catalog, ~67k titles, Spanish title/overview, genres, stored poster and IMDb rating:
  no Cinemeta request per card.
- Title page shows OMDb/Wikidata extras when available, never exceeding quotas.
- "Destacados" row by TMDB popularity.
- Providers declared in `backend/providers.json` with field mapping to our model.
- Unchanged: static Pages, direct sources, title torrents, lists/progress/profiles; `/api/media` without
  the new parameters answers exactly as today (installed Tizen app).

## User decisions
- Sources for now: TMDB and IMDb (+ OMDb on demand, Wikidata in batches). No torrent harvesting.
- Kinopoisk (2026-12-18): add Russian films/series missing from the TMDB top-N subset. Scheduled after
  phase 4 as phase 6 (independent of phase 5). Not kinopoisk.ru scraping (Yandex SSO/captcha, ToS).
- Sync design (user-defined): TMDB daily ID export initial load, progressive and resumable; daily
  `/movie/changes`; daily `title.ratings.tsv.gz` (and any needed IMDb file) streamed; OMDb on demand
  when a title has no or stale data, within the daily quota; Wikidata batches.
- Featured = popularity only (no streaming-availability filter). DB stays on the SD with a size cap.
- TMDB and OMDb keys live in `infra/.env` (`TMDB_API_KEY`, `OMDB_API_KEY`), never in git. Both exist
  on the workstation; the Pi `.env` does not have them yet (phase 3).
- Wikidata User-Agent: `tv-center-sync-bot/1.0 (https://github.com/kevincd/tv-center)`.

## Decisions from phase 1 (evidence in DATA-STUDY.md)
- Series included too (TV export + `/tv/changes`): the catalog and its Movies/Series filter exist today.
- Public id stays IMDb (`tt…`); TMDB titles without IMDb id are not served.
- Subset: top 50,000 non-video movies + top 25,000 series by export popularity, loaded most popular first
  → ~67k with IMDb id. Exclude `adult`/`softcore`. Re-evaluated on each export; titles leaving the top N
  remain until the 6-month limit unless saved in a list.
- Detail request: `/movie|tv/{id}?append_to_response=external_ids,translations` at 10 req/s (initial
  ~2 h). Overview es-ES → es-* → en; English title → `title` (RarBg queries by it); Spanish → `title_es`.
  `title.basics` not needed.
- Daily: `/changes` (~2,400 subset ids) + the 2,500 oldest `updated_at` rows (TMDB 6-month cache limit;
  covers gaps beyond the 14-day changes window).
- IMDb ratings: streamed daily (6.1 s, 102 MB RSS on the Pi). Unrated titles store `rating 0, votes 0`
  (NOT NULL columns; UI already hides ≤ 0).
- Wikidata: SPARQL batches of 200 IMDb ids (1.5 s each); Spanish label, country, cross ids → `extra.wikidata`.
- OMDb: `extra.omdb = { rated, awards, rottenTomatoes, metacritic, director, actors }`; own cap 900/day;
  TTL 30 days (7 if released < 90 days ago); any error keeps stored data and stops OMDb until next UTC day.
- Featured: first 3 pages (60) of `/trending/{movie,tv}/week`, `featured_rank` = trending order; keep
  previous ranks when trending fails.
- Size: ~85 MB for 75k titles; cap 600 MB (300 until 2026-12-28; the file also holds the torrent probes, 239 MB in all); pruning touches only `media` rows not saved in any list.
- Attribution: TMDB logo + notice and OMDb credit in the UI (phase 5).
- Data stays private to the family (Pi behind LAN/Basic auth); Pages never receives it.

---

## Phase 1 — Study — **DONE** (`eaf6f09`)
`DATA-STUDY.md` + `fixtures/`. No open questions.

## Phase 2 — Schema, provider mapping and jobs (CLI, not wired in) — **DONE** (2026-12-18)
Objective: `node sync.mjs <job> --once` runs each job against a local DB; the API does not change.
Budget (tier 4, needs `ADR.md` entry):
- `migrations/0005_catalog_sync.sql` (additive): `media` + `tmdb_id`, `title_es`, `overview`, `poster`,
  `backdrop` (TMDB paths), `genres` (JSON), `popularity`, `release_date`, `featured_rank`, `extra` (JSON),
  `omdb_at`, `wikidata_at`, `updated_at`; indexes `(popularity DESC)`, `(featured_rank)`, `(tmdb_id)`;
  `sync_state(job PK, cursor, last_success, last_error)`; `quota(provider, day, used)`.
  Add it to the migration array in `worker.test.mjs`.
- `providers.json`: one entry per provider with `kind` (`tmdb-export`, `json-api`, `tsv-gz`, `sparql`),
  URLs, rate/quota and `map: { column: 'a.b' }` (paths like `field()` in `frontend/src/catalog.js`).
  Merge priority: IMDb → `rating/votes`; TMDB → identity, texts, images, popularity; OMDb/Wikidata → `extra` only.
- `catalog-sync.mjs` (logic, injected `fetch`) + `sync.mjs` (CLI/daemon entry). Jobs:
  `tmdb-initial` (resumable cursor per batch), `tmdb-changes` (+ rolling refresh + featured),
  `imdb-ratings` (reuse `rows()` from `scripts/import-imdb.mjs`, one transaction), `wikidata`.
  OMDb is not a job (API, phase 4).
- Untrusted input validation as today (`tt\d{5,12}`, control-free bounded text, finite numbers, image paths
  only). One failing job never stops the others; recorded in `sync_state`. Pruning at the end.
- `Dockerfile`: copy the new files.
Verification: fixture tests (mapping, invalid entries, resume after interruption, subset-only changes,
streamed ratings, Wikidata batches, isolated failure, idempotency, pruning never touches lists/progress);
migration applied to a restored copy of the production backup (`infra/backups/api-*.sqlite` on the
workstation); full backend suite green. Commit.

Result: `npm test` 33/33 (9 new in `catalog-sync.test.mjs`). Real run on a copy of
`api-player-20261217-250.sqlite` (workstation, real keys): migration applied, integrity ok, profiles/lists/
sources/progress byte-identical; `tmdb-initial --limit 200` 31 s (export ranking ~6 s), `imdb-ratings` 5 s
(20,059 updated), `wikidata --limit 400` 3 s, `tmdb-changes` 39 s (96 changed, 103 rolled, 106 featured),
`prune` 0 s. API image builds and loads the jobs.
Memory (user request, same session): the export is ranked in bounded batches (top N kept, trimmed every 4×N
entries) and IMDb ratings commit every 5,000 rows. Peak RSS on the workstation with
**`--max-semi-space-size=1 --max-old-space-size=48`**: export 107 MB, ratings 103 MB, changes 89 MB,
wikidata 73 MB, idle process 57 MB (was 230 MB default / 144 MB with a 64 MB heap before batching).

Decisions taken while implementing (replace or refine the phase-1 entries above):
- English title = TMDB default `title`/`name` (no `language` param → en-US); translations give only Spanish
  title/overview. Genres stored as TMDB genre **ids** (language-neutral); phase 4/5 maps them to Spanish names.
- The export queue (~720 KB) is stored once per export in `sync_state` row `tmdb-initial-queue`; the cursor
  row stays small (SD writes). Uses yesterday's export (always published). A finished queue is rebuilt only
  after `reloadDays` = 7: titles not yet stored (new entrants, ~8k without IMDb id) are requested again then,
  not daily. An empty export is refused.
- Rolling refresh covers every TMDB row, so titles leaving the top N are refreshed, not expired; growth is
  bounded by the 600 MB cap (least popular unsaved rows first, legacy NULL-popularity rows before them).
  The 180-day expiry only removes rows whose refresh keeps failing. Replaces "remain until the 6-month limit".
- A TMDB 404, adult/softcore flag or lost IMDb id deletes that TMDB row unless saved; a changed IMDb id moves
  the data to the new id and drops the old row unless saved. Legacy IMDb-only rows are never refreshed or
  expired (no TMDB data in them).
- `prune` is a fifth job (runs last). `--limit` = titles for `tmdb-initial` and `wikidata`.
- `scripts/migrate-pi.mjs` (outside the declared budget, forced by the schema change) imports older additive
  D1 schemas; see `ADR.md`.

## Phase 3 — Daily schedule and catch-up after power-off (Pi)
- Compose service `sync`, same image, `NODE_OPTIONS=--max-semi-space-size=1 --max-old-space-size=48`
  (measured in phase 2): `node sync.mjs` loop (to write: today only `--once` exists); at start and hourly runs every job due
  (> 24 h or never); `tmdb-initial` advances in slices until complete. Avoid the 04:20 backup. Separate
  process so the API is not blocked; coexists through WAL + the existing `timeout: 5000`.
- Keys in Pi `infra/.env` and `.env.example` (empty values), passed to `sync`/`api`.
- Docs: `infra/README.md` (keys, `docker compose run --rm sync node sync.mjs <job> --once`, logs),
  `infra/AGENTS.md`, `infra/ADR.md`.
Verification on the Pi after a verified backup: initial load progress, time, peak RAM (`docker stats`),
DB size; kill mid-run → resumes; reboot with an old `last_success` → runs at start; `/api/profiles`
responsive during sync; 04:20 backup still valid. Commit + deploy.

Status: **deployed to the Pi 2026-12-18 (`2cf9d8e`); initial load running.**
- `sync.mjs` with no args = daemon: `dueJobs` (never succeeded or > 24 h) at start and every hour; `tick` runs them
  in job order, `tmdb-initial` in 1,000-title slices back to back until done; starts nothing at local hour 4
  (`TZ`, default `Europe/Madrid`; host backup cron 04:20). Failed jobs retry the next hour.
- Compose `sync`: `build: *api-build`, `init: true`, `depends_on: api (service_healthy)` so only `api` migrates
  (two migrators could race on `ALTER TABLE`). `TMDB_API_KEY` → `sync`, `OMDB_API_KEY` → `api` (unused until phase 4).
- Local evidence: `npm test` 35/35 (new daemon test: backup hour, slices, retry, catch-up). Container on a copy of
  `api-player-20261217-250.sqlite` with real key: RSS 72-74 MB during `tmdb-initial`; first slice 145 s incl. export
  (≈ 3 h for 75k at this rate); `docker kill` at cursor 1120 → restart resumed from 1120 (1300 after 30 s, export not
  re-downloaded); `docker stop` exits at once (143); integrity ok, profiles/lists/progress unchanged.
- Pi (backup `api-pre-sync-20261218T083911Z.sqlite`, copied to the workstation, integrity ok): keys added to
  `infra/.env`, pulled `6f71286` → `2cf9d8e`, `up -d --build api sync` (22 s). `api` applied `0005`; profiles 2,
  lists 5, progress 8 unchanged. `tmdb-initial` ≈ 7.5 titles/s (1,000-title slice 194 s incl. export → ≈ 2.8 h for
  75k); `sync` RSS 113 MB, peak 122 MB (Pi has no cgroup memory stats: read `/proc/<pid>/status`); `/api/profiles`
  ~10 ms during the load. `docker compose kill sync` at cursor 1360 → restart resumed (1660 after 45 s). Manual
  `backup.mjs` while sync writes: verified. The Pi had rebooted ~3 min before the deploy (throttled=0x50000: past
  undervoltage), not caused by it.
- Pi results 2026-12-18: `tmdb-initial` done 12:38 CET (≈ 3 h incl. three power-related reboots, each resumed
  from its cursor) → 68,930 `media` rows; `tmdb-changes` 2,798 changed / 2,500 refreshed (637 s); `imdb-ratings`
  63,889 updated (107 s); `prune` ok. DB 60 MB + 17 MB WAL; `sync` RSS 113 MB, peak 137 MB. Verified copy on the
  workstation: `infra/backups/api-catalog-20261218T120315Z.sqlite` (integrity ok, sha256 matches the Pi).
  The reboots were undervoltage (Pi temporarily on PS5 USB power); `throttled=0x0` since 13:22.
- `wikidata` fails every hourly run (WDQS `HTTP 502` / 60 s timeout; the study measured 1.5 s per 200-id batch),
  stuck at 31,200 / 68,930. Isolated failure: other jobs unaffected, finished batches kept. Nothing reads
  `extra.wikidata` yet and TMDB already covers Spanish titles and cross ids. **Decision (user, 2026-12-18): leave
  it as is**; in phase 4 decide whether it is needed (if so: per-batch retries + smaller batches; else drop it).
  The job panel must show its `last_error`. Also: `tmdb-initial-queue` cursor (~720 KB) is left in `sync_state`
  after completion; clear it in phase 4.
- Still to check: the next 04:20 cron backup (`backups/backup.log`) and that nothing started 04:00-04:59
  (`docker compose logs sync`).

## Phase 4 — API: paging, enriched data, featured, OMDb on demand
- `GET /api/media` accepts `page` (≥ 1) → fixed page + `next`. Without `page`: identical to today. Items
  gain optional `titleEs`, `overview`, `genres`, `backdrop`; `poster` from DB, Cinemeta only as fallback.
- `GET /api/media/featured?type=&page=` ordered by `featured_rank`.
- `GET /api/media/:imdb`: OMDb when `extra.omdb` is missing/stale and quota remains (8 s timeout);
  otherwise stored data. The title page never fails because of OMDb.
- Update `backend/AGENTS.md` (Media) and root `AGENTS.md`.
Verification: HTTP tests (`page`, `featured`, validation, unchanged response without params; OMDb fresh →
no call, stale → call, quota exhausted → no call, error → stored data). p95 latency on the Pi before/after.
Commit + deploy API.

Decisions (user, 2026-12-18; evidence from `api-catalog-20261218T120315Z.sqlite`):
- Wikidata job **removed** (job, config, test, docs). It only added a new Spanish title to ~4 % of checked rows
  (1,140 / 27,000) and WDQS kept failing. Stored `extra.wikidata` and `wikidata_at` are left unread (no schema change);
  phase 6 writes its own SPARQL query. The objective's "Wikidata extras" is dropped.
- `page` size 60, ordered by TMDB `popularity DESC` (NULL = 2,172 legacy IMDb-only rows last), then votes. Without
  `page`: still 250 by votes; items only gain fields; no `next`.
- `name` also matches `title_es`, with or without `page` (adds matches only).
- `genres` served as Spanish names from a static TMDB id map in `providers.json` (`tmdb.genres`, from
  `/genre/{movie,tv}/list?language=es-ES`; TMDB leaves TV-only genres in English, translated by hand).
- `featured` uses the same page size; without `type` movies and series interleave by rank.
- OMDb "not found" stores an empty `extra.omdb` (waits for the TTL); any other error or `Response: False`
  sets the day's quota to the cap. Detail adds `omdb` only when it has fields.
- `tmdb-initial-queue` is deleted once the queue is finished; the cursor keeps `total` for the 7-day reload rule.
- Pi offline during the session (power): the "before" p95 is taken from the deployed version before updating.

Status: **deployed to the Pi 2026-12-18 (`17fc9f7`)**. The Pi was offline ~16:30-18:43 CET (power) and was rebooted by the user.
- `npm test` 45/45: two new HTTP tests (paging by popularity, `next`, legacy list unchanged and without Cinemeta for
  stored posters, `title_es` search, Spanish genres, featured order/filter, validation; OMDb no key / fresh / 30-day and
  7-day TTL / cap / HTTP error stops the day / refusal stops the day / not found stored as `{}` / `extra.wikidata` kept).
  The existing media tests pass unchanged. Sync tests: Wikidata test removed; queue dropped when finished, no export
  download before `reloadDays`.
- Real run on a copy of `api-catalog-20261218T120315Z.sqlite` with real keys (workstation): page 1 = 60 items, `next` 2;
  featured movies 58; `name=vengadores` 18 matches by Spanish title; OMDb for tt0133093 stored RT 83 % / Metacritic 73;
  `/api/media` 250 items, 0 Cinemeta requests (was up to 250), 206 KB. Workstation p95: `/api/media` 4 ms, `page=1` 7 ms,
  `page=500` 64 ms, `name=star&page=1` 7 ms, featured 2 ms, detail 1 ms. Compose `api` image builds and loads.
- Pi deploy: backup `api-pre-phase4-20261218T183320Z.sqlite` (copied to the workstation, sha256 matches, integrity ok,
  profiles 2 / lists 5 / progress 8 / media 68,930); pulled `1a85d4a` → `17fc9f7` (also applies `0006_torrents.sql` from
  `a7e0246`), `up -d --build api sync` 24 s; counts unchanged afterwards. p95 on the Pi (20 requests, via Nginx on the Pi):
  `/api/media` **8.09 s → 0.057 s** (p50 1.52 s → 0.044 s), `name=star` 2.49 s → 0.52 s, detail 0.011 s → 0.008 s;
  new: `page=1` 0.060 s, `page=500` 0.46 s, featured 0.027 s. Matrix detail served OMDb data (quota `omdb` used 1).
- Still to check: `tmdb-initial-queue` row (720 KB) is deleted at the next `tmdb-initial` run (due ~2026-12-19 12:39 CET);
  the stale `wikidata` `sync_state` row is harmless (no job reads it); phase 3's 04:20 backup check.

## Phase 5 — Frontend: paging, Destacados, Spanish data, attribution
- `frontend/src/media.js` (`page`, featured), `app.jsx` (page state), Destacados row with `TitleCard`
  and the `ContinueWatching` pattern, focusable "Cargar más" button, `TitleDrawer` uses API data and keeps
  Cinemeta for episodes, TMDB/OMDb attribution visible. Pages unchanged (no API).
Verification: `npm ci && npm test && npm run build`; HTTP browser at 390/1366/1920 (TV UA): arrows,
Enter, Escape/10009, focus after "Cargar más", Destacados → title → sources → play; Pages makes no `/api`
requests; WGT on the TV. Commit + push + Pages check.

Decisions (2026-12-18, while implementing; defaults that follow the phase-4 user choices):
- The new frontend always asks `page` (popularity order); the default "Orden" for IMDb becomes "Populares" (server
  order) instead of client "Mejor valoradas", so "Cargar más" appends in a stable order. Other orders and the genre
  filter still act on the loaded pages only (server-side filters stay a future proposal).
- Genres for IMDb cards come from the API's Spanish names, mapped to the existing `genero=` keys; Cinemeta per card
  only for legacy rows without `genres`.
- Destacados: `#featured` row of the first 20 featured titles (current type), catalog view, IMDb source, no search.
  Remote: its own row between Continuar viendo and the grid.
- "Cargar más" (`#more`) at the end of `#grid`; after loading, focus moves to the first new card.
- TitleDrawer: `GET /api/media/:imdb` for Spanish texts, genres, backdrop and OMDb; Cinemeta stays for runtime,
  episodes and as fallback when the API has no overview.
- Attribution: TMDB logo (official SVG inlined) + required notice, IMDb and OMDb credit, in the catalog footer.

Status: **pushed 2026-12-18 (`0ae3fa8`): Pages and the Pi serve it (bundle checked); signed WGT rebuilt and installed on the Q70A 2026-12-18 (launch OK); real remote check pending.**
- `npm test` 105/105 (new: API genres without Cinemeta + Spanish A–Z; default order keeps API order; `page`/featured paths;
  remote: Destacados row between Continuar viendo and the grid, `#more` after the last row). `npm run build` ok.
  `ux-check.cjs` (Playwright, mocked API) passes at 390/768/1366/1920 TV.
- Browser on a copy of the Pi DB (`api-pre-phase4-…`) with the real OMDb key: page 1 = 60 cards + 20 Destacados in
  Spanish; Cargar más → 120 and focus on card 61 (keyboard Enter); Dune drawer shows Spanish title/overview, genres,
  Dirección/Reparto/Premios from OMDb; Escape closes and focus returns to the card. TV UA 1920: featured ↓ filters,
  ↑ featured, Enter → drawer (`#mclose` focused), 10009 closes, last card ↓ `#more`, Enter → focus on the first new card.
  0 page errors at 390/1366/1920. Static entry on a non-dev host: only direct RarBg requests, no `/api`, no Destacados.
- Cinemeta still serves Continuar viendo artwork (list entries) and legacy rows without TMDB data (by design).
- Drawer sources failed locally only because the workstation's DNS resolves therarbg.to to ::1 (known ISP block).
- Installed (2026-12-18): signed WGT on the Q70A, `tizen run` launched it. Pending: real remote check
  (Destacados, Cargar más, ficha, Back).
## Phase 6 — Russian catalog (Kinopoisk ids via Wikidata) — **DEPLOYED to the Pi 2026-12-18 (`7de2537`)**
Objective: Russian/Soviet films and series outside the TMDB top N appear in the catalog with the same
data as other titles (Spanish texts when TMDB has them), served by IMDb id like every other title.
Study (2026-12-18, `DATA-STUDY.md` §10): 11,303 works with a Kinopoisk id (P2603) and country Russia/USSR;
10,889 with an IMDb id; 972 already in the catalog, **9,917 missing**. TMDB `/find` has 92 % of them, only 4 % with
Spanish text, and only **1.6 % have RarBg torrents** with the app's lookup (0 by Russian title). The 414 without an
IMDb id stay out (public id is IMDb). Discarded: the Kinopoisk APIs (kinopoisk.dev, kinopoiskapiunofficial.tech) add
nothing servable; loading all ~9.1k (cards with no sources); marking rows (existing refresh and pruning keep them).
Decision (user, 2026-12-18): add **only titles with torrents** (ADR "Russian titles only with torrents").
Implemented: `russian-titles` job in `catalog-sync.mjs` (config `providers.json` → `russian`): Wikidata list minus
`media` ids → per candidate TMDB `/find`, RarBg with the same query/match as `mediaService.torrents`, TMDB detail +
`store()` on a hit. Resumable queue (`russian-titles-queue` + cursor, like `tmdb-initial`), 1,000 per run (hourly
while `done:false`), rebuilt every 30 days. `sync` service DNS 1.1.1.1. No schema change.
Verification: `npm test` 46/46 (new fixture test: filter, resume after a RarBg error, no requests when fresh, monthly
rebuild skips added titles; daemon test lists the job). Real run on a copy of `api-pre-phase4-…` in a container with
1.1.1.1 DNS: queue 9,919, `--limit 100` → 8 added in 163 s (oldest ids first: 1920s classics);
`/api/media/tt0014646/torrents` 2 sources, detail in Spanish. Rating stays 0 until the next `imdb-ratings`.
Pi deploy (2026-12-18 23:49 CET): backup `api-pre-phase6-20261218T224851Z.sqlite` (copied to the workstation, sha256
matches, integrity ok, profiles 2 / lists 5 / progress 11 / media 68,930); pulled `bd7bb5d` → `7de2537`,
`up -d --build sync` 21 s (also recreated `api`, same image; healthy). From `sync`: therarbg.to resolves to Cloudflare,
HTTP 200. First run after ~5 min: 167/9,919 checked, 12 added, no error; `sync` RSS 110 MB.
Still to check: the first runs' log lines (`added`, `remaining`, errors) until `done`, then total added and DB size.

---

## Future UI/UX proposals (compatible, not included)
- Shelves by genre/type/decade from the same endpoint (`genres` stored).
- Server-side rating/year/genre filters in `FilterSheet` (API already accepts `rating`, `year`).
- Cast/trailer (TMDB `credits`/`videos`) and TMDB seasons instead of Cinemeta.
- Critic badges (RT/Metacritic) on cards when stored.
- "New episode" for series in lists/progress (TMDB `last_episode_to_air`).
- Settings panel with job status and the day's OMDb quota.
- Per-title torrent cache in DB if the live lookup proves slow.

## Risks
- TMDB "no derivatives" clause is a grey area for a private DB; keep data private and purge on termination.
- Power-related reboots during loads: short batches, cursor, idempotency.
- Pi latency for TMDB/OMDb was measured from the workstation LAN; confirm on the Pi in phase 3.
- OMDb quota-exhausted response not observed; own counter stops first.
- `russian-titles` depends on RarBg availability; a RarBg error stops the run and it resumes from its cursor next hour.

## Handoff for the next session
Phases 1-4 are deployed to the Pi; phase 5 is pushed (Pages + Pi) and the WGT is installed on the TV (real remote
check pending). Phase 6 is deployed (`7de2537`); its queue runs ~10 hourly runs (see its section for the open checks). Time-based checks still open:
phase 3's 04:20 backup (2026-12-19) and phase 4's `tmdb-initial-queue` deletion (next `tmdb-initial`, ~2026-12-19
12:39 CET). Code: `backend/catalog-sync.mjs`, `sync.mjs`, `providers.json`, `migrations/0005_catalog_sync.sql`;
CLI usage in `backend/README.md` → Catalog sync. Read `infra/AGENTS.md` and `infra/README.md` (backup, Compose)
before deploying. Keys: `set -a; . infra/.env; set +a` (never print them).
