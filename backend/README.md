# TV Center API

Family API hosted on the Raspberry Pi with Node.js 24 and SQLite. No runtime
dependencies. The existing Worker handler/repositories and HTTP contract are
reused; Cloudflare Worker + D1 tooling remains for migration and rollback only.
The Pi HTTPS web entry keeps its existing Basic auth. GitHub Pages is a static
catalog alternative without profiles or the imported IMDb catalog.

## Run locally

Use Node.js 24+ (including native `node:sqlite`). From `backend/`:

```sh
DB_PATH=./tv-center.sqlite npm run dev
```

The server listens on port 8787; the frontend's localhost configuration calls
that port. Numbered migrations apply automatically once to a fresh database.
Existing databases without the local migration ledger are rejected: import
D1 into a fresh path with the tool below. Local SQLite files are ignored by Git.

`PORT`, `DB_PATH`, `ALLOWED_ORIGINS` and `READ_ONLY` configure the Node entry.
`READ_ONLY=1` rejects POST/PUT/DELETE with a Spanish 503 maintenance response,
while reads and preflights remain available. Change it by restarting the API.
The same flag is accepted as a Worker env variable for the old writer freeze.

## Docker and migration

See [the Pi guide](../infra/README.md#local-api-migration-and-recovery) for
container startup, final cutover, backup and rollback. The API has no published
port; Nginx forwards `/api/` to it over the Compose network. Persistent SQLite
lives at `/data/tv-center.sqlite`, bound from ignored `infra/data/`.

From a development checkout with Wrangler installed (`npm ci` in `backend/`),
a read-only rehearsal export is (Wrangler warns that export may temporarily
make the D1 database unavailable to queries):

```sh
umask 077
npm exec -- wrangler d1 export DB --remote --output /tmp/tv-center-d1.sql
node scripts/migrate-pi.mjs import /tmp/tv-center-d1.sql /tmp/tv-center-new.sqlite
```

Only use a trusted Wrangler export: the tool executes its SQL in a scratch
database. It validates all application table columns, imports into the current
local schema (an older additive D1 schema, e.g. before `0005`, leaves the new
columns NULL), compares every row and checks foreign keys/integrity before
publishing a new file. Existing destinations are never overwritten. Cloudflare
internal tables are not imported. A live rehearsal export is not the final
cutover snapshot: freeze every old writer and export again for that step.

Reverse export for an offline/frozen SQLite database:

```sh
node scripts/migrate-pi.mjs export /tmp/tv-center-new.sqlite /tmp/tv-center-rollback.sql
```

The output replaces the application tables in an already migrated D1 database,
including `title_favorites` when present. Apply the source schema migrations
(including `0007` for title favorites and `0008`/`0009` for the progress IMDb id and settings) before a future authorized import; a synced catalog
of ~67k titles exceeds D1 Free's 100k daily writes, so trim `media` before a rollback import. Freeze both writers, retain backups, inspect the SQL and check Free
write quota before an authorized remote import. Counts alone do not prove parity.
Do not switch to stale D1 after local writes. No tool automatically deploys,
deletes data or enables a paid plan.

## Cloudflare compatibility

`npm run dev:worker`, `migrate:local`, `migrate:remote` and `deploy` retain the
old Wrangler workflow for the rollback window. They target D1/Workers, not local
SQLite. Never run a Worker deployment or schema command as part of routine Pi
updates. Retain the existing D1 binding/database ID and keep the old Worker
read-only after cutover. Its daily Free quotas still apply while it exists.

## API contract

All responses are JSON with `Cache-Control: no-store`; errors are
`{ "error": "Spanish message" }`. Writes with a JSON body require `Content-Type: application/json`;
JSON bodies are limited to 8 KiB. Title-favorite PUT is bodyless. No cookies or account passwords are used.

| Method | Path | Body / response |
| --- | --- | --- |
| GET | `/api/languages` | `{ languages: { Spanish: { label, query, wiki, prefer, include, exclude }, … } }` from `languages.mjs` |
| GET | `/api/profiles` | `{ profiles: [{ id, name }] }` shared across all devices and networks |
| POST | `/api/profiles` | `{ name }` → `{ profile: { id, name } }`; retrying the same alias returns the existing profile |
| GET | `/api/profiles/:id/lists` | `{ lists: { favorites: [], downloaded: [], wishlist: [] } }` |
| PUT | `/api/profiles/:id/lists/:list/:infohash` | Torrent metadata; adds/updates one entry idempotently |
| DELETE | `/api/profiles/:id/lists/:list/:infohash` | Removes one entry idempotently |
| GET | `/api/profiles/:id/titles` | `{ items: [media snapshot + savedAt] }` |
| PUT | `/api/profiles/:id/titles/:imdb` | No body; canonical stored title → `{ ok: true, item }` |
| DELETE | `/api/profiles/:id/titles/:imdb` | Removes the title and matching legacy favorites atomically; retains other lists/progress |
| GET | `/api/profiles/:id/progress` | `{ progress: [{ id, file, path, position, duration, finished, updatedAt }] }` newest first |
| PUT | `/api/profiles/:id/progress/:infohash/:file` | `{ path, position, duration }` in seconds; upserts one file's watch time |
| GET | `/api/rarbg?q=…` | The RarBg search proxied when the browser's DNS blocks it; only `category`, `sort`, `limit`, `q`, `language`, `min_seeders` are forwarded |
| GET | `/api/sources` | `{ sources: [{ id, name, url, results, hash, title, seeds, size }] }` global custom sources |
| POST | `/api/sources` | Source config (HTTPS `url` with `{q}`, field paths) → `{ source }`; 409 on duplicate name or over 50 sources |
| DELETE | `/api/sources/:id` | Removes one custom source idempotently |

Torrent metadata: `{ id, title, description, magnet, seeds, imdb? }`.
An infohash is a 40-character hexadecimal or 32-character base32 BTIH. The magnet's
`xt` must match the URL infohash. Lists are independent and identify the specific
torrent release, not all editions of a movie. Saved lists do not depend on the
current catalog's language/seeds filters or availability of the search source.

`server.mjs` bridges Node HTTP to `worker.mjs`, which retains validation and profile existence checks.
`data.mjs` owns SQL for profiles, lists, progress and sources;
`media-repository.mjs` owns IMDb catalog SQL. `sqlite.mjs` adapts native SQLite
to the existing small DB interface; repositories are unchanged.

## Shared profiles

All visitors see the same profiles, regardless of IP, device or network. Anyone
who can access the application can select any profile and read or change its
lists without a per-profile password. Public Pi access uses Basic auth; LAN access
is trusted. CORS is not authentication. Each profile still has its
own independent lists; shared visibility does not merge profiles or their data.
The selected profile ID is remembered in localStorage as a device-local preference.

The Worker no longer reads or hashes IP addresses and does not require
`IP_HASH_SECRET`. Existing IP-scoped profiles and lists keep their IDs and data.
The legacy `household_key` column remains for schema compatibility, but is never
used to filter access; new profiles use a fixed `shared` value. No data migration
is needed. The old production secret may remain unused for rollback compatibility.

If profiles from different former IP groups share an alias, both remain separate
and the selector appends a short profile ID to distinguish them. Creating an
existing alias returns the oldest matching profile instead of adding a duplicate.
Changes made on another device are loaded when selecting a profile or reloading.

Downloaded is manually marked. The app does not download files or inspect the
external BitTorrent client's progress.

## Verification

```sh
npm test
node --test ../infra/scripts/backup.test.mjs
```

The Node test suite invokes the real Worker handler and repository against SQLite
with the actual migration (only the D1 result envelope is adapted). It covers
restart persistence, global access across IPs, independent profile lists, legacy
data preservation, duplicate aliases, concurrent writes, validation and CORS.
It does not replace a real Cloudflare deployment or Tizen hardware check.

## IMDb media catalog

`GET /api/media?type=movie&name=matrix&rating=8&year=1999` returns `{ items }`.
Every filter is optional: `type=movie|series`, literal primary/original `name`
substring (up to 200 characters), minimum `rating` 0–10 (one decimal), exact
`year` 1800–2100. Unknown/repeated/empty filters return 400. Results are ordered
by IMDb vote count descending then ID, capped at 250. Fields: `id` (IMDb ID),
`title`, `originalTitle`, `type`, nullable `year`, `rating`, `votes`.

IMDb datasets are daily snapshots for personal, non-commercial use:
https://data.imdb.com/non-commercial-datasets/ . This application imports the
20,000 most-voted rated non-adult movies/series, not the complete IMDb catalog.
No daily import runs automatically. To initialize or refresh from `backend/`:

```sh
curl -fL https://datasets.imdbws.com/title.basics.tsv.gz -o /tmp/tv-imdb-basics.tsv.gz
curl -fL https://datasets.imdbws.com/title.ratings.tsv.gz -o /tmp/tv-imdb-ratings.tsv.gz
node scripts/import-imdb.mjs /tmp/tv-imdb-basics.tsv.gz /tmp/tv-imdb-ratings.tsv.gz /tmp/tv-imdb.sql
DB_PATH=./tv-center.sqlite node --input-type=module -e "import { openDatabase } from './sqlite.mjs'; import { readFileSync } from 'node:fs'; var db = openDatabase(process.env.DB_PATH); try { db.sqlite.exec(readFileSync('/tmp/tv-imdb.sql', 'utf8')) } finally { db.close() }"
```

The script reads gzip TSV streams offline with Node built-ins, joins by tconst,
maps `tvSeries`/`tvMiniSeries` to `series` and preserves `\\N` years as null.
SQL merges by ID, updates only changed values and retains previously imported
titles. It never writes profiles/lists. For a local refresh, keep a verified backup and apply the generated SQL to the
intended SQLite path. For a D1 rollback deployment only, check remaining Free
write quota (initial 20k rows plus indexes is about 80k writes). Keep datasets and generated SQL outside the repository.

Media list entries also include nullable `poster`, resolved using Cinemeta's typed
IMDb endpoint (one-hour process cache on the Pi, edge cache on the retained Worker,
eight-second timeout). Unavailable/invalid
artwork returns null without hiding the title. No language is sent.
`GET /api/media/:imdb/torrents` searches The RarBg by the stored title and category
(60-second process cache on the Pi; edge cache on the retained Worker), retains only exact returned IMDb matches, and returns
`{ items: [torrent] }` in the existing library-compatible format. Magnets are rebuilt
from validated hashes; missing/unverified IMDb associations are omitted. An unknown
title returns 404, upstream failure returns a retryable Spanish 502. An empty list
means no verified releases, not necessarily that no torrents exist anywhere.

## Catalog sync (CLI and Pi daemon)

Plan and status: `CATALOG-SYNC-PLAN.md`. Providers and field mapping: `providers.json`.
Keys come from the environment (`TMDB_API_KEY`; `OMDB_API_KEY` is used from phase 4).
`node sync.mjs` with no arguments is the daemon the Pi `sync` service runs (`infra/README.md` → Catalog sync).
Run single jobs against a copy or after a verified backup:

```sh
set -a; . ../infra/.env; set +a
DB_PATH=./tv-center.sqlite node --max-semi-space-size=1 --max-old-space-size=48 sync.mjs <job|all> --once [--limit N]
```

Jobs: `tmdb-initial` (top 50k movies + 25k series from yesterday's TMDB export, resumable;
`--limit` loads a slice; the ranked queue is dropped once finished), `tmdb-changes` (changes since the last success, max 14 days, plus
the 2,500 oldest rows and featured ranks), `russian-titles` (Russian/Soviet titles with a Kinopoisk id on
Wikidata that are not in the catalog, added only when RarBg has torrents for their IMDb id; 1,000 candidates per run,
~1.6 s each, resumable; the list is rebuilt every 30 days), `imdb-ratings`,
`prune` (TMDB rows older than 180 days, then least popular rows over 600 MB; never titles
saved in a list). Each prints one JSON line and records `sync_state`; a failed job exits 1
without stopping the others. The TMDB export is ranked keeping only the top N (trimmed every 4×N
entries) and IMDb ratings commit every 5,000 rows; with the heap flags peak RSS is ~107 MB (230 MB
before batching, without flags; an idle process is ~57 MB).
