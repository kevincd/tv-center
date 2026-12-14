# TV Center API

Cloudflare Workers + D1, using the Free plan. No runtime dependencies. Wrangler is
development/deployment tooling only; the frontend still has no build or dependencies.
Use Node.js 24+ for local tooling and the SQLite-backed tests.

## Run locally

From `backend/`:

```sh
npm ci
cp .dev.vars.example .dev.vars
npm run migrate:local
npm run dev
```

In another terminal, serve the repository root with `python3 -m http.server 8000`
and open **http://localhost:8000**. The frontend automatically uses
`http://localhost:8787` when previewed on localhost. Wrangler supplies the local IP
header and persists local D1 data in the ignored `.wrangler/` directory.
`file://` still supports the catalog, but use HTTP for the account API and CORS.

## Deploy for free

Current deployment: `https://tv-center-api.tv-center-api.workers.dev`, D1 database
`tv-center`. The repository configuration includes its database ID. For this
account, reuse that database and keep the existing production secret; do not
repeat creation or rotate the secret on routine code deployments.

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

4. Generate a random secret of at least 32 characters, for example with
   `openssl rand -hex 32`, and paste it into Wrangler's secret prompt:

   ```sh
   npm exec wrangler secret put IP_HASH_SECRET
   ```

   Back up this secret privately and keep it stable: changing it changes the
   household lookup keys and makes existing profiles inaccessible. The Worker
   refuses account operations until the secret is configured. Never put it in
   the frontend, `wrangler.jsonc`, git, or GitHub Pages.

5. Set `API_BASE` in `index.html` to the HTTPS `workers.dev` URL printed by deploy,
   without a trailing slash. Publish that frontend change to GitHub Pages.

6. Open the published site, create two profiles, add a torrent to each list,
   switch users, reload and reopen the saved magnet. Test again on the TV.

The production CORS origin is `https://kevincd.github.io` (origins have no path).
Adjust `ALLOWED_ORIGINS` if the frontend domain changes. Future code deployments
use `npm run deploy`; schema changes first use a new versioned migration and
`npm run migrate:remote`. GitHub Pages deploys only the frontend, not the Worker.

## API contract

All responses are JSON with `Cache-Control: no-store`; errors are
`{ "error": "Spanish message" }`. Writes require `Content-Type: application/json`;
request bodies are limited to 8 KiB. No cookies or account passwords are used.

| Method | Path | Body / response |
| --- | --- | --- |
| GET | `/api/profiles` | `{ profiles: [{ id, name }] }` for the request IP |
| POST | `/api/profiles` | `{ name }` → `{ profile: { id, name } }`; retrying the same alias returns the existing profile |
| GET | `/api/profiles/:id/lists` | `{ lists: { favorites: [], downloaded: [], wishlist: [] } }` |
| PUT | `/api/profiles/:id/lists/:list/:infohash` | Torrent metadata; adds/updates one entry idempotently |
| DELETE | `/api/profiles/:id/lists/:list/:infohash` | Removes one entry idempotently |

Torrent metadata: `{ id, title, description, magnet, seeds, imdb? }`.
An infohash is a 40-character hexadecimal or 32-character base32 BTIH. The magnet's
`xt` must match the URL infohash. Lists are independent and identify the specific
torrent release, not all editions of a movie. Saved lists do not depend on the
current catalog's language/seeds filters or availability of the search source.

`worker.mjs` handles HTTP, validation and household access.
`data.mjs` is the only module that knows D1 and SQL. Replace that module when
changing storage while retaining its small repository contract.

## Identity limitations

Cloudflare's trusted `CF-Connecting-IP` is converted to an HMAC-SHA256 with the
private secret. The application stores the HMAC, not the raw IP. The selected
profile ID is remembered in localStorage only as a selection preference; the
server always verifies that it belongs to the current IP.

This is pseudonymous household grouping, not secure personal accounts. People
sharing a public IP (including carrier NAT) can access the same profiles.
Changing IP, VPN use or different IPv6 addresses can reveal a different profile
group. There is no cross-IP recovery or linking in this first version. Cloudflare
still processes network information; avoiding raw IP storage in D1 does not make
the connection anonymous to the hosting provider.

Downloaded is manually marked. The app does not download files or inspect the
external BitTorrent client's progress.

## Verification

```sh
npm test
npm exec wrangler deploy -- --dry-run
```

The Node test suite invokes the real Worker handler and repository against SQLite
with the actual migration (only the D1 result envelope is adapted). It covers
restart persistence, duplicate aliases, independent lists, IP/profile isolation,
concurrent entry writes, request validation, CORS and unavailable storage.
It does not replace a real Cloudflare deployment or Tizen hardware check.
