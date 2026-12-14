# Anonymous profiles and persistent lists

## Decision

Keep the static frontend on GitHub Pages. Add a Cloudflare Worker API with D1
on the Free plan. The user approved D1 instead of the originally requested JSON
files to obtain free persistent storage. The frontend remains dependency-free.
Wrangler is development/deployment tooling confined to `backend/`.

`worker.mjs` owns HTTP, validation and profile existence checks.
`data.mjs` owns all SQL and is the replacement point for another database.
Versioned SQL migrations define the persistence format.

Profiles are globally shared and selected without passwords. At the user's
explicit request, this replaces the original IP-household grouping so a profile
can be selected from a TV, mobile or another home. Any visitor can read and modify
any profile's lists. CORS allows the deployed frontend and local previews; it is
not authentication. The Worker no longer reads IP headers or needs an HMAC secret.

Preserve all existing profile IDs and list entries, including profiles with the
same alias from different former IP groups. The frontend distinguishes duplicate
aliases using short IDs. Repeated creation of an alias returns the oldest match.
Keep the legacy household column and use `shared` for new records, avoiding any
destructive schema migration. No stored household key is used for access. The old
production secret can remain unused to preserve the option to roll back the code.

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
global access across IPs, independent lists, legacy data preservation, concurrent
entry writes, restart persistence and validation.
Also check local Wrangler/D1 and browser profile/list/remote-control flows.
Cloud deployment requires a Cloudflare account and D1 binding;
the frontend needs the resulting API URL. See `README.md` for exact steps.
