# Anonymous profiles and persistent lists

## Decision

Keep the static frontend on GitHub Pages. Add a Cloudflare Worker API with D1
on the Free plan. The user approved D1 instead of the originally requested JSON
files to obtain free persistent storage. The frontend remains dependency-free.
Wrangler is development/deployment tooling confined to `backend/`.

`worker.mjs` owns HTTP, validation and household/profile access checks.
`data.mjs` owns all SQL and is the replacement point for another database.
Versioned SQL migrations define the persistence format.

The public IP identifies a household, with multiple named profiles selected without
passwords. Store an HMAC-SHA256 of Cloudflare's `CF-Connecting-IP`, never the raw IP.
Keep the HMAC secret stable and outside git. Every profile access is scoped to
the requesting household. CORS allows the deployed frontend and local previews;
it is not authentication. People sharing an IP can access the same profiles.
IP changes, VPNs and IPv6 privacy addresses can make previous profiles inaccessible.
This is pseudonymous grouping, not a guarantee of anonymity or private accounts.

Each profile has three independent lists: favorites, downloaded and wishlist.
Downloaded is a manual mark, not a download-client integration. Entries are torrent
releases keyed by their infohash, preserving title, magnet and metadata so saved
items can be opened even when the search source no longer returns them. PUT/DELETE
are idempotent and individual entries are updated without replacing a whole list.

## Alternatives

- JSON files: no persistent filesystem in Workers; free ephemeral servers risk loss.
- KV JSON blobs: concurrent whole-list writes can overwrite each other; D1 provides
  indexed reads and atomic writes with adequate free quotas.
- Accounts and passwords: outside the requested anonymous first version.

## Verification and release

Exercise the HTTP API against SQLite with the actual migration and SQL, checking
IP/profile isolation, concurrent entry writes, restart persistence and validation.
Also check local Wrangler/D1 and browser profile/list/remote-control flows.
Cloud deployment requires a Cloudflare account, D1 binding and production secret;
the frontend needs the resulting API URL. See `README.md` for exact steps.
