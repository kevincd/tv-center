# Backend (Node.js + SQLite; Worker compatibility)

Global rules and cross-stack contracts are in the root `AGENTS.md`. Read **Stack rules** and
**HTTP layer**, then only the module sections your change touches. Setup steps: `README.md`;
decisions and rollback: `ADR.md`.

## Stack rules
- Family API: Node.js 24 + native SQLite in Docker on the Pi. No runtime dependencies.
  `server.mjs` adapts Node HTTP to the existing Worker handler; `sqlite.mjs` adapts the existing DB subset.
  Worker/D1 Free tooling remains for migration/rollback; do not deploy it for routine Pi updates.
- Layering: `worker.mjs` = HTTP, routing, CORS and validation; `data.mjs` = `repository(db)` for profiles/lists/sources/progress;
  `media-repository.mjs` owns media SQL; `migrations/NNNN_name.sql` = schema. Do not put SQL in the Worker or HTTP in `data.mjs`.
- Style: `var`, `function`, no semicolons, `async` handlers; errors via `fail(status, spanishMessage)`.
- Config: `wrangler.jsonc` (D1 binding `DB`, database `tv-center`, `ALLOWED_ORIGINS`). API keys stay server-side;
  `.dev.vars` and `.wrangler/` are local only.
- Local: `DB_PATH=./tv-center.sqlite npm run dev` (port 8787). Migrations apply once automatically.
  `dev:worker` and `migrate:local` retain the old Wrangler/D1 workflow, separate from SQLite.
- `READ_ONLY=1` blocks POST/PUT/DELETE with a Spanish 503; set it for both writers during transfer.
  Local restart reloads env. `ALLOWED_ORIGINS` comes from Compose for the Pi, Wrangler vars for the old Worker.
- Local migrations use `local_migrations(name)`; refuse existing databases without a ledger.
  Import trusted D1 SQL with `scripts/migrate-pi.mjs` into a fresh path, never directly over live data.

## HTTP layer (`worker.mjs`)

- Pi-only subtitles: `GET /api/subtitles?imdb=tt…&file=<actual path>&lang=es|en|fr|de|it`
  lists raw SRT/VTT matches; `track=<returned id>` downloads only the selected file as
  `{ text: WebVTT }`. `subtitles.mjs` validates title/episode/language and fixed SubDL
  hosts, bounds bodies to 2 MiB and requests to 10 s (search + download fit the 30 s proxy). `server.mjs` supplies
  `SUBDL_API_KEY` and the atomic, 128-file disk cache beside the DB. No key -> Spanish
  503; no provider credentials/URLs reach clients. Tests: `subtitles.test.mjs`.
  Files in a season pack may report season 0; the pack's own season is used then. Full flow and open points: `SUBTITLE-FLOW.md`.
- Subtitle translation (`subtitle-translate.mjs`, plan `SUBTITLE-TRANSLATION-PLAN.md`): with `CF_ACCOUNT_ID` + `CF_API_TOKEN`,
  a `lang=es` search lists Spanish files, then the English ones as `{ id, name, lang: 'es', translated: true, from: 'en' }`; with neither, Russian (`from: 'ru'`).
  `track=<id>&translated=1&at=<seconds>` (`translated=ru` for Russian) starts or polls the job and never waits for the model:
  `{ text, pending, total, queued?, error? }`, where `text` is complete WebVTT with the original text in the untranslated cues and
  `pending`/`total` count chunks. An `error` is reported once; the next request resumes the missing chunks.
  Models, chunk size and the daily neuron cap live in `providers.json` `cloudflare`; usage is the `quota` row `cloudflare`
  of the UTC day. Finished tracks are cached in `translations/` beside the DB (2,000 files); unfinished chunks only in memory.
  Tests: `subtitle-translate.test.mjs` (mocked `fetch`, no neurons).
- CORS: `Origin` must be in `ALLOWED_ORIGINS` (exact, comma-separated; currently GitHub Pages,
  localhost/127.0.0.1 on 8000 and 8080, the Pi and local widget origins `null` / `file://`). Unknown origins → 403. Requests without `Origin` pass. The Pi proxy preserves Origin and Compose lists its LAN/public/widget origins.
  Allowed methods: GET, POST, PUT, DELETE, OPTIONS; preflight cached 86400 s. CORS is not authentication.
- Responses: JSON, `Cache-Control: no-store`, `Vary: Origin`, `nosniff`.
  Errors: `{ error: '<Spanish message>' }` with `fail`'s status; unexpected errors → 503 with a generic message.
- `bodyJSON`: requires `Content-Type: application/json`, streams the body with an 8 KiB cap (413),
  must be a JSON object (400).
- `text(value, max)`: non-empty after trim, ≤ max, no control characters.
- Routing in `route()` is by path then method: 405 for a wrong method, 404 for unknown paths or profiles.

## Profiles
- `GET /api/profiles` → `{ profiles: [{ id, name }] }` ordered by creation.
- `POST /api/profiles { name }` (1-40 chars) → `{ profile: { id, name } }`. Creating an existing alias
  (case-insensitive) returns the oldest profile with that name instead of failing.
- Business rules: shared globally, no password, any visitor can use any profile. New rows use
  `household_key = 'shared'`; the column is legacy (IP-era households) and only kept so old ids and lists
  survive without a migration. Do not use it for access control or drop it.

## Lists
- `GET /api/profiles/:uuid/lists` → `{ lists: { favorites: [], downloaded: [], wishlist: [] } }`, newest first.
- `PUT /api/profiles/:uuid/lists/:list/:hash` with the torrent item (root `AGENTS.md`) → `{ ok: true }`;
  upsert, idempotent. `DELETE` same path → `{ ok: true }`, idempotent.
- `:list` is `favorites|downloaded|wishlist`; `:hash` is 40-hex or 32-char base32, stored lowercase.
  The profile must exist (404 otherwise).
- `itemInput` validation: `title` ≤ 500, `magnet` ≤ 4000 and a `magnet:` URL whose `xt` equals
  `urn:btih:<hash>`, `description` string ≤ 300, `seeds` safe integer ≥ 0, `imdb` `tt\d{5,12}` or null.
  Optional library details (omitted by older clients, stored only when present): `poster` HTTPS URL ≤ 1000,
  `name` ≤ 300, `year` 1900-2100, `size` bytes (safe integer ≥ 0), `source` ≤ 40, `lang` ≤ 40.
  Any other field is dropped. `lists()` adds `savedAt` (the row's `created_at`, kept on re-save).
- Business rule: entries keep title and magnet so they can be opened when a source no longer returns them.
  "Descargados" is a manual mark.

## Title favorites
- `GET /api/profiles/:uuid/titles` returns `{ items }` with canonical media fields and savedAt.
- Bodyless `PUT /api/profiles/:uuid/titles/:imdb` validates `tt\d{5,12}`, reads the stored media row,
  snapshots `mediaCard` without OMDb/upstream access, and returns `{ ok: true, item }`. Supplied body data is rejected.
- `DELETE` uses D1 `batch` (a synchronous atomic transaction in the SQLite adapter) to remove the title row
  and only that profile's legacy favorites whose JSON IMDb matches. Other lists/progress are untouched.
  Missing profile/title on PUT is 404; DELETE is idempotent. Standard CORS/method/READ_ONLY handling applies.
- Migration `0007_title_favorites.sql` is additive. `title_favorites(profile_id, imdb, item_json, created_at)`
  has profile FK/cascade and a composite key. Upserts retain savedAt; canonical snapshots survive detail failures.
  Catalog pruning protects these IDs. Import/export includes this table and accepts older exports without it.
  No automatic conversion/deletion of legacy entries. New title-only saves require a newer frontend.

## Progress (watch time)
- `GET /api/profiles/:uuid/progress` → `{ progress: [{ id, file, path, position, duration, finished, updatedAt, imdb, settings }] }`,
  newest first.
- `PUT /api/profiles/:uuid/progress/:hash/:file` (`:hash` 40-hex, stored lowercase; `:file` TorrServer file id ≥ 1)
  with `{ path, position, duration, imdb?, settings? }` → `{ ok: true }`; upsert per (profile, torrent, file), refreshes `updated_at`.
  `DELETE` same path → `{ ok: true }`, idempotent (Continuar viendo → Quitar). Other methods 405. Profile must exist (404).
- `progressInput`: `path` 1-500 chars; `position`/`duration` numbers in seconds, 0 < duration ≤ 360000,
  0 ≤ position ≤ duration. `finished` is computed here: position ≥ 90 % of duration.
  `imdb` is optional (`tt` + 5-12 digits, else 400; column added by `0008_progress_imdb.sql`, null in older rows); omitting it keeps the stored value.
  `settings` (`settingsInput`, column `settings_json` from `0009_progress_settings.sql`) follows the same rule; unknown keys are dropped, invalid values are 400.
- Business rules: progress belongs to the profile, not to a list, so it survives removing the title from a list
  and also exists for titles in no list. One entry per file, so each episode keeps its own position.

## Sources (custom torrent sources)
- `GET /api/sources` → `{ sources: [{ id, name, url, results, hash, title, seeds, size }] }` by creation.
- `POST /api/sources` → `{ source }`. `DELETE /api/sources/:uuid` → `{ ok: true }`.
- `sourceInput` validation: `name` 1-40; `url` ≤ 500, contains `{q}`, HTTPS once `{q}` is replaced;
  `results` string (may be empty) and `hash`, `title`, `seeds` (required) and `size` (optional) match
  `^[\w.-]{1,100}$`.
- Limits: 50 sources total (409); unique name, case-insensitive (409). No editing: delete and re-add.
- Global and unauthenticated (`shortcut:` comment in `route`); the frontend treats responses as untrusted.

## Languages
- `languages.mjs`: the search languages table (format in the file header and root `AGENTS.md`). Plain data, no
  validation needed beyond review: it is code, not user input.
- `GET /api/languages` → `{ languages }`; other methods 405. Runs before the repository is created (no D1).
- The frontend bundles the same file as its default, so a change needs a Worker deploy (live) and a frontend
  build + push (offline copy). Keys are sent to The RarBg as `language`, so use its values (`Spanish`, `French`, …).

## RarBg proxy
- `GET /api/rarbg?…` forwards only `category, sort, limit, q, language, min_seeders` (each ≤ 200 chars) to the
  fixed `https://therarbg.to/api/v1/search/`, with a 60 s process cache on the Pi (edge cache on the retained Worker). Upstream failure → 502.
- Exists because some Spanish ISP DNS servers hide therarbg.to; the frontend uses it only after the direct
  request fails. It must never become an open proxy (fixed host, whitelisted params). It runs before the D1
  repository is created, so it works without DB access.

## Data and schema (`data.mjs`, `migrations/`)
- `repository(db)`: `profiles()`, `createProfile(name)`, `profile(id)`, `lists(profileId)`,
  `save(profileId, list, item)`, `remove(profileId, list, id)`, `progress(profileId)`,
  `saveProgress(profileId, hash, file, entry)`, `sources()`, `createSource(config)` (null when the
  name is taken), `removeSource(id)`. Ids are `crypto.randomUUID()`.
- `0001_profiles.sql`:
  - `profiles(id PK, household_key, name NOCASE, created_at)` with `UNIQUE(household_key, name)`.
  - `list_items(profile_id FK CASCADE, list CHECK IN (favorites, downloaded, wishlist), item_id, item_json, created_at)`,
    PK `(profile_id, list, item_id)`.
- `0002_sources.sql`: `sources(id PK, name UNIQUE NOCASE, config_json, created_at)`.
- `0003_progress.sql`: `progress(profile_id FK CASCADE, item_id, file_id, path, position REAL, duration REAL,
  finished 0/1, updated_at)`, PK `(profile_id, item_id, file_id)`.
- Items and source configs are stored as JSON text; the Worker validates before storing.
- `0005_catalog_sync.sql` (additive): `media` gains TMDB/sync columns (`tmdb_id`, `title_es`, `overview`,
  `poster`/`backdrop` TMDB paths, `genres` JSON TMDB ids, `popularity`, `release_date`, `featured_rank`,
  `extra` JSON `{ wikidata?, omdb? }`, `omdb_at`, `wikidata_at`, `updated_at`); `sync_state(job, cursor,
  last_success, last_error)`; `quota(provider, day, used)`. Legacy IMDb rows keep these NULL.
- Schema changes: add a new numbered migration (never edit an applied one), add it to the `migration`
  array in `worker.test.mjs`, then `npm run migrate:local` / `migrate:remote`. Prefer additive changes:
  older frontends and Worker versions share the same database.

## Tests
- `npm test` (`node --test`): `catalog-sync.test.mjs` covers the sync jobs; `worker.test.mjs` runs the real Worker against a D1 fake built on
  `node:sqlite` with the migrations applied. Covers CORS, validation, shared profiles, lists, sources,
  legacy data and the RarBg proxy (stubbed `fetch`). Add one test per changed behavior there.

## Deploy
- Production: `https://tv-center-api.tv-center-api.workers.dev`, D1 `tv-center` (id in `wrangler.jsonc`; reuse it).
- Pi: build/recreate the internal `api` service after a verified backup; no host API port.
  Data and recovery commands live in `infra/README.md`.
- Worker rollback only: `npm run deploy`. Schema: `npm run migrate:remote` first if required.
  Preserve its READ_ONLY freeze after Pi cutover; deleting Worker/D1 requires separate authorization.
- A new frontend origin needs `ALLOWED_ORIGINS` updated and a deploy. Changing the Worker URL needs
  `apiBase` in `frontend/config/*.js` plus a frontend build.
- Free quotas: 100k requests/day, D1 5M row reads, 100k writes/day, 5 GB. Over quota → errors, never charges.

## Media (IMDb catalog)
- `media-controller.mjs` validates GET `/api/media` filters (`name` in title/original/Spanish title, `type=movie|series`,
  minimum `rating`, exact `year`, `page` 1-9999); `media-service.mjs` orchestrates; `media-repository.mjs`
  owns the module's SQL. Catalog results and title releases are capped at 250; upstream requests
  ask for 250 releases, but sources may return fewer. This is the requested exception to the existing single `data.mjs` repository.
- `0004_media.sql` is additive. `scripts/import-imdb.mjs` streams official basics/ratings gzip
  files offline and merges the 20k most-voted eligible titles. No imported data in git.
- IMDb IDs identify media, infohashes identify torrent releases: media snapshots use the title-favorites route,
  never legacy torrent list/download APIs.
- Plan/recovery: `MEDIA-PLAN.md`. Import commands, subset and quota caveats: `README.md`.
- Daily-synced catalog (TMDB + IMDb + OMDb). Plan, decisions and next phase: `CATALOG-SYNC-PLAN.md`;
  measurements and provider terms: `DATA-STUDY.md`.
- Items: `{ id, title, originalTitle, type, year, rating, votes, poster }` plus, only when stored, `titleEs`, `overview`,
  `genres` (Spanish names from `providers.json` `tmdb.genres`) and `backdrop` (full TMDB image URLs). `poster` = stored
  TMDB image, a direct Metahub image URL when the row has none (no upstream artwork request). Without `page`: `{ items }`, the 250 most-voted (installed TV app);
  with `page`: `{ items, next }`, 60 per page by TMDB `popularity` (legacy NULL rows last), `next` null on the last page.
- GET `/api/media/featured?type=&page=` → `{ items, next }` by `featured_rank` (TMDB weekly trending; without `type`
  movies and series interleave).
- OMDb (detail only): `item.omdb = { rated, awards, director, actors, metacritic, rottenTomatoes }` when stored. Refreshed
  on GET `/api/media/:imdb` when `omdb_at` is older than 30 days (7 if released < 90 days ago), `OMDB_API_KEY` is set and
  the `quota` row of the UTC day is below 900. "Not found" stores `{}`; any other error sets the day's quota to the cap.
  The title never fails because of OMDb.
- Sync (`catalog-sync.mjs` logic + SQL, `sync.mjs` CLI, `providers.json` URLs/limits/`map` dot paths):
  jobs `tmdb-initial`, `tmdb-changes`, `russian-titles` (Wikidata Kinopoisk list, added only with RarBg torrents), `imdb-ratings`, `prune`. It writes `media`, `sync_state`
  and nothing else; it reads `list_items` only to never delete saved titles. Merge priority: IMDb →
  `rating/votes`; TMDB → identity, texts, images, popularity; OMDb → `extra` only (written by the API).
  `extra.wikidata`/`wikidata_at` are legacy (job removed in phase 4) and unread. Validate every
  provider value (`tt\d{5,12}`, control-free bounded text, finite numbers, image paths only).
  Tests: `catalog-sync.test.mjs` with `fixtures/` and an injected `fetch`.

- GET `/api/media/:imdb` → `{ item }` (fields above + `omdb`, 404 if not stored) serves shared `?titulo=` links.
  GET `/api/media/:imdb/torrents` lazily queries the fixed RarBg host by stored title/category,
  keeps exact IMDb associations and rebuilds magnets. No language filter; finished probes are attached as `probe`, and probed
  torrents of the title that the search misses (e.g. releases named in Spanish) are added with their last known seeds. Eight-second upstream
  timeout; artwork errors preserve titles, torrent errors are 502. No client-supplied upstream URLs.
  A Cyrillic original title also searches Rutor (`rutor.mjs`, HTML page, fixed host): exact title + year, video releases only,
  `source: 'rutor'` and ` RUS` appended to the name so every client's language rules read it; its magnets add Rutor's tracker. 502 only when RarBg fails and Rutor adds nothing.

## Torrent probes (verified tracks)
- Plan, decisions, usage: `TORRENT-PROBE-PLAN.md`. CLI `torrent-probe.mjs` (`scan`, `catalog`, `probe`, `merge`),
  run from a workstation with spare RAM, never as a Pi daemon. Owns the SQL of `torrents` and `torrent_probe` (`0006`).
- Infohash content never changes: an `ok`/`no_video` probe is final and `merge` never replaces it. Seeds are
  volatile (`seeds_at`, newer wins). A known IMDb id is never replaced by a missing one.
- Validate RarBg (40-hex hash, `tt\d{5,12}`, bounded text) and TorrServer (matching hash, 1-based file ids).
  Probing must `rem` every torrent it adds and never one that was already in TorrServer's list.
- Read by `GET /api/media/:imdb/torrents` (`repository.probes(imdb)`, `ok` rows only → optional `probe` per item; a database
  without `0006` returns no probes). Tests: `torrent-probe.test.mjs` (injected `fetch`), the probe case in `worker.test.mjs`.

## SQLite migration and backup verification

`npm test` also covers real Node HTTP, persistence/restart, write freeze, bounded
upstream cache, schema ledger, import parity and reverse SQL snapshots. Run
`node --test ../infra/scripts/backup.test.mjs` for live-WAL snapshots and integrity
refusal. All import/export/backup outputs require new paths; no overwrites.
Keep off-device copies and rehearse restore before claiming disaster recovery.
