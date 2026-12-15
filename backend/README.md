# TV Center API

Cloudflare Workers + D1, using the Free plan. No runtime dependencies. Wrangler is
development/deployment tooling only; the React frontend is built separately in `frontend/`.
Use Node.js 24+ for local tooling and the SQLite-backed tests.

## Run locally

From `backend/`:

```sh
npm ci
npm run migrate:local
npm run dev
```

In another terminal, serve the repository root with `python3 -m http.server 8000`
and open **http://localhost:8000**. The frontend automatically uses
`http://localhost:8787` when previewed on localhost. Wrangler persists local D1
data in the ignored `.wrangler/` directory. No IP header or secret is required.
`file://` still supports the catalog, but use HTTP for the account API and CORS.

## Deploy for free

Current deployment: `https://tv-center-api.tv-center-api.workers.dev`, D1 database
`tv-center`. The repository configuration includes its database ID. For this
account, reuse that database; do not repeat creation on routine deployments.

Create a Cloudflare account on **Workers Free**. No purchased domain is needed.
Do not enable the Paid plan for this application. The current free quotas include
100,000 Worker requests/day and D1's 5 million row reads/day, 100,000 row writes/day,
and 5 GB total storage. Exceeding free quotas produces errors rather than paid
overages; the UI preserves existing data and reports failed operations.

From `backend/`:

1. Authenticate and create the database:

   ```sh
   npm exec wrangler login
   npm exec wrangler d1 create tv-center
   ```

2. Copy the returned `database_id` into the existing D1 entry in
   `wrangler.jsonc`, keeping `binding: "DB"`. The ID is not a secret. When deploying
   to another account, replace the current deployment's ID with the new one.

3. Initialize the production database and deploy:

   ```sh
   npm run migrate:remote
   npm run deploy
   ```

4. Set `API_BASE` in `frontend/src/api.js` to the HTTPS `workers.dev` URL printed by deploy,
   without a trailing slash. Run `npm run build --prefix frontend` at the repository root and publish
   the source and generated `frontend/assets/` and root `index.html` changes to GitHub Pages.

5. Open the published site, create two profiles, add a torrent to each list,
   switch users, reload and reopen the saved magnet. Select the same profiles on
   the TV, mobile and another network to verify shared access.

The production CORS origins are `https://kevincd.github.io` and the Raspberry Pi
(`http://192.168.1.140:8080`, `http://tv-center.local:8080`); origins have no path.
Adjust `ALLOWED_ORIGINS` if the frontend domain changes. Future code deployments
use `npm run deploy`; schema changes first use a new versioned migration and
`npm run migrate:remote`. GitHub Pages deploys only the frontend, not the Worker.

## API contract

All responses are JSON with `Cache-Control: no-store`; errors are
`{ "error": "Spanish message" }`. Writes require `Content-Type: application/json`;
request bodies are limited to 8 KiB. No cookies or account passwords are used.

| Method | Path | Body / response |
| --- | --- | --- |
| GET | `/api/languages` | `{ languages: { Spanish: { label, query, wiki, prefer, include, exclude }, … } }` from `languages.mjs` |
| GET | `/api/profiles` | `{ profiles: [{ id, name }] }` shared across all devices and networks |
| POST | `/api/profiles` | `{ name }` → `{ profile: { id, name } }`; retrying the same alias returns the existing profile |
| GET | `/api/profiles/:id/lists` | `{ lists: { favorites: [], downloaded: [], wishlist: [] } }` |
| PUT | `/api/profiles/:id/lists/:list/:infohash` | Torrent metadata; adds/updates one entry idempotently |
| DELETE | `/api/profiles/:id/lists/:list/:infohash` | Removes one entry idempotently |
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

`worker.mjs` handles HTTP, validation and profile existence checks.
`data.mjs` owns D1/SQL for profiles, lists, progress and sources;
`media-repository.mjs` owns the IMDb catalog SQL. Replace the relevant repository
when changing storage while retaining its small contract.

## Shared profiles

All visitors see the same profiles, regardless of IP, device or network. Anyone
who can access the application can select any profile and read or change its
lists without a password. CORS is not authentication. Each profile still has its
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
npm exec wrangler deploy -- --dry-run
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
by IMDb vote count descending then ID, capped at 24. Fields: `id` (IMDb ID),
`title`, `originalTitle`, `type`, nullable `year`, `rating`, `votes`.

IMDb datasets are daily snapshots for personal, non-commercial use:
https://data.imdb.com/non-commercial-datasets/ . This application imports the
20,000 most-voted rated non-adult movies/series, not the complete IMDb catalog.
No daily import runs automatically. To initialize or refresh from `backend/`:

```sh
curl -fL https://datasets.imdbws.com/title.basics.tsv.gz -o /tmp/tv-imdb-basics.tsv.gz
curl -fL https://datasets.imdbws.com/title.ratings.tsv.gz -o /tmp/tv-imdb-ratings.tsv.gz
node scripts/import-imdb.mjs /tmp/tv-imdb-basics.tsv.gz /tmp/tv-imdb-ratings.tsv.gz /tmp/tv-imdb.sql
npm run migrate:remote
npx wrangler d1 execute DB --remote --file /tmp/tv-imdb.sql
npm run deploy
```

The script reads gzip TSV streams offline with Node built-ins, joins by tconst,
maps `tvSeries`/`tvMiniSeries` to `series` and preserves `\\N` years as null.
SQL merges by ID, updates only changed values and retains previously imported
titles. It never writes profiles/lists. Check remaining Free write quota before
refreshing (initial 20k rows plus indexes is about 80k writes); do not run it
repeatedly in one day. Keep datasets and generated SQL outside the repository.

Media list entries also include nullable `poster`, resolved using Cinemeta's typed
IMDb endpoint (one-hour edge cache, eight-second timeout). Unavailable/invalid
artwork returns null without hiding the title. No language is sent.
`GET /api/media/:imdb/torrents` searches The RarBg by the stored title and category
(60-second edge cache), retains only exact returned IMDb matches, and returns
`{ items: [torrent] }` in the existing library-compatible format. Magnets are rebuilt
from validated hashes; missing/unverified IMDb associations are omitted. An unknown
title returns 404, upstream failure returns a retryable Spanish 502. An empty list
means no verified releases, not necessarily that no torrents exist anywhere.
