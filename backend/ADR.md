# Anonymous profiles and persistent lists

## On-demand subtitles (2026-12-22)

The user approved implementing SubDL before account creation. Keep its key on
the Pi (`SUBDL_API_KEY`); the retained Worker does not implement this integration.
`GET /api/subtitles?imdb=tt…&file=…&lang=es|en|fr|de|it` returns
`{ tracks: [{ id, name, lang }] }`; the same request with `track=<id>` downloads
only that offered file and returns `{ text: <WebVTT> }`. CORS remains unchanged.
Search by IMDb and the actual basename's SxxEyy/1xyy, never the pack's first file.
Reject ambiguous multi-episode files, different title fallbacks and wrong episodes.
Use SubDL API v2 and its unpacked raw SRT/VTT files; no ZIP/ASS parser, hash reads
or paid filename matching/translation. Approximate release matches remain explicit.
The existing player selector attaches both torrent and SubDL tracks as Blob VTT;
selection must not change the video source, position or watch progress. Static
Pages and unidentified direct streams retain existing torrent subtitles.

Search results live in a bounded ten-minute process cache. Selected VTT files
persist beside the SQLite database in `subtitles/`, atomically replaced, with
128 files retained (oldest writes evicted). Existing API data and schema do not
change. Credential-free fixtures verify the flow; live provider contract, quotas,
Spanish coverage and real-TV synchronization remain pending account setup.
References: https://subdl.com/developers and https://subdl.com/api-doc.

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

## Custom torrent sources

At the user's request, visitors can add torrent sources that are stored globally in
D1 (`sources` table, migration `0002_sources.sql`), not per profile. The three
built-in sources stay in frontend code because each has custom parsing and
filtering. A custom source is configuration, not code: an HTTPS URL template with
`{q}` and dot paths to the results array and to infohash, name, seeds and size.
The browser fetches it directly, so it must allow CORS.

Like profiles, the list has no authentication: any visitor can add or delete a
source for everyone. The Worker validates the shape, requires HTTPS and caps the
list at 50 entries. The frontend treats source responses as untrusted: it keeps
only 40-character hex infohashes, renders names as text and builds every magnet
itself. Editing is delete and re-add. Rollback: revert the code; the extra table
is unused by older code and can stay.

## The RarBg fallback proxy

Some Spanish ISP DNS servers resolve `therarbg.to` to localhost. The frontend still
calls The RarBg directly and only on failure repeats the query through
`GET /api/rarbg`, which fetches the fixed upstream with whitelisted parameters and
a 60 s edge cache. Unblocked networks and Pages without the backend are unchanged;
blocked users share the upstream's 30 req/min limit through Cloudflare egress.

## Library details and watch progress

At the user's request, list entries store more library detail and each profile keeps watch progress in D1.
List entries stay one JSON row per item: the Worker accepts optional `poster` (HTTPS), `name`, `year`, `size`,
`source` and `lang`, and `lists()` exposes the row's `created_at` as `savedAt`. No list schema change is needed.

Progress is a new table (`0003_progress.sql`) keyed by profile, torrent infohash and TorrServer file id, so
episodes of one torrent keep separate positions and progress is independent of list membership. The client
sends `{ path, position, duration }` while playing from Descargas; the Worker validates it and computes
`finished` at 90 %. Only our player reports progress: external players cannot. Writes happen on
pause, end, close and every 15 s (30 s before redesign phase 5), well inside the D1 free write quota for a household.

At the user's request (redesign phase 5, "Quitar de Continuar viendo"), `DELETE /api/profiles/:id/progress/:hash/:file`
removes one entry, idempotently. Discarded: faking removal by saving position = duration, which would show the
title as watched. Older Workers answer 405; the frontend keeps the entry and shows the error.

The change is additive: older clients ignore the new fields and route, and the new client ignores a missing
progress route. Deploy order: `migrate:remote`, Worker, then frontend. Rollback: revert the code; the extra
fields are ignored by older code and the `progress` table can stay unused.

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

## IMDb media catalog

The requested media module uses controller → service → repository. The controller
owns query validation, the service owns enrichment, and media-repository.mjs owns
its SQL. Existing profile/list/source persistence stays in data.mjs.

Redesign phase 6 adds `GET /api/media/:imdb` (the stored title plus its Cinemeta poster) so a shared
`?titulo=` link opens the drawer for titles outside the loaded page. Additive; older Workers answer 404 and the
link then only works for loaded titles. Discarded: guessing the type from Cinemeta, whose wrong-type endpoints
can return unrelated content.

Import official non-commercial IMDb title.basics/title.ratings TSV snapshots with
an offline Node streaming script. Do not fetch/decompress the complete datasets in
a Free Worker request. Import the 20,000 most-voted non-adult movies and TV series
(including miniseries), merging by IMDb ID without touching user data. This bounds
initial indexed writes within D1 Free quotas; refresh only changed records and keep
previously imported titles. The catalog is a subset, not the complete IMDb database.
The dataset has no artwork: Cinemeta supplies posters by known IMDb ID and type.
Fetch torrent releases only when opening a title; do not make a torrent query per
card or filter this module by language. Preserve existing static torrent browsing
when the backend is unavailable. Follow the non-commercial dataset terms and show
IMDb attribution in the UI. See MEDIA-PLAN.md for phases and release evidence.

Rollback: revert the relevant code commit; leave the additive media table unused.
Deploy migrations and import before the Worker, then deploy frontend separately.

## Daily-synced catalog: schema and sync jobs (catalog sync phase 2)

Plan and decision log: `CATALOG-SYNC-PLAN.md`; evidence: `DATA-STUDY.md`. `0005_catalog_sync.sql` only adds
columns and tables: older API versions keep reading `media` through explicit column lists, and legacy IMDb rows
stay valid with the new columns NULL. Sync runs as a separate CLI process (`sync.mjs`, same image) writing only
`media` and `sync_state` through `catalog-sync.mjs`, which owns that SQL (the API's media SQL stays in
`media-repository.mjs`). Providers, URLs, limits and the field map live in `providers.json` so a mapping change is
data, not code; translation choice and validation stay in code. The public id stays the IMDb id: TMDB titles
without one are not stored. Saved titles (any `list_items` entry whose JSON `imdb` matches) are never deleted.

`scripts/migrate-pi.mjs import` now accepts a source schema whose columns are a prefix of the current ones, so a
D1 export taken before `0005` still imports. The reverse export includes the new columns: a D1 rollback needs
`migrate:remote` first and a trimmed `media` table to stay inside Free write quotas.

Rollback: revert the code; the added columns and tables are unused by older code and can stay.

## Catalog API: paging, featured, stored artwork, OMDb on demand (catalog sync phase 4)

`/api/media` without `page` keeps its contract (250 by votes, `{ items }`) for the installed Tizen app; items only gain
optional fields, and `name` also matches the Spanish title. `page` and `/api/media/featured` are opt-in and return
`next`. Paged results follow TMDB popularity (user choice) instead of votes. Artwork comes from stored TMDB paths
(Cinemeta remains the fallback for rows without one), so a catalog page no longer fans out to Cinemeta. Genres are
served as Spanish names from a static map in `providers.json` (TMDB's list rarely changes; no daily request).

OMDb is called by the API, not a sync job, because the daily quota (900 own cap of 1,000) only fits on-demand titles.
The `quota` upsert counts atomically in SQLite; any error or refusal sets the day to the cap, so a broken key or a
quota answer never retries in a loop. "Not found" is stored as `{}` so unknown ids wait for the TTL instead of
stopping OMDb for everyone. The API now writes `media.extra`/`omdb_at`/`quota`; the sync never writes those columns
(`store()` leaves `extra` alone), so both writers coexist under WAL.

The Wikidata job was removed (user decision): it kept failing and added ~4 % Spanish titles. Its columns stay.

Rollback: revert the code; older API versions ignore the new columns and the stored `extra.omdb`.

## Russian titles only with torrents (catalog sync phase 6)

Evidence in `DATA-STUDY.md` §10: 9,917 Russian/Soviet titles with a Kinopoisk and IMDb id on Wikidata are outside the
TMDB subset; TMDB has 92 %, but only 1.6 % return torrents with the app's lookup (RarBg by English title, matched by
IMDb id) and 0 by their Russian title. The user chose to add only titles that open with sources. The `russian-titles`
job takes the list from Wikidata (no key; replaces the planned Kinopoisk API, which adds nothing servable), asks TMDB
`/find` and RarBg with the same query as `mediaService.torrents`, and stores hits with the normal TMDB `store()`, so
the existing changes/rolling refresh, ratings and pruning maintain them. No schema change. The `sync` service now
uses 1.1.1.1 DNS like `api`, because the ISP DNS resolves the torrent index to localhost. Candidates without
torrents are checked again when the list is rebuilt (30 days), about 9.9k RarBg requests at 1/s per month.

Rollback: revert the code; added rows are ordinary TMDB rows and age out with the 180-day prune if no longer refreshed.

## Torrent probes: verified tracks per infohash (torrent probe phase 1)

Plan and decision log: `TORRENT-PROBE-PLAN.md`. Release names only declare languages; the container's tracks
prove them. `0006_torrents.sql` adds `torrents` and `torrent_probe`, keyed by infohash: content never changes, so
a finished probe is kept forever and merges never conflict; seeds are separate volatile data.

Probing needs RAM the Pi lacks (its TorrServer peaked at 244 MB of ~334 MB free during the spike), so
`torrent-probe.mjs` is a CLI run from a workstation with the same image and its own TorrServer, writing a local
SQLite that `merge` copies into the Pi database. This replaces the catalog plan's "No torrent harvesting":
the user chose to scan the most-seeded RarBg torrents. Each probe joins the swarm from the running machine's IP and
downloads a few MB. The tables are Pi-only: `scripts/migrate-pi.mjs` exports a fixed table list that excludes them.

Rollback: revert the code; the added tables are unused by older code and can stay.

## Probe results on title torrents (language flow phase 1, 2026-12-19)

`GET /api/media/:imdb/torrents` attaches an optional `probe: { audio: [{ lang, title }], subs: [{ lang, title, forced }] }`
to each live RarBg item that has an `ok` probe, so the drawer can prefer verified tracks over release names. The field is
additive: the installed TV app ignores it, and list storage drops it (`itemInput`). The live RarBg list stays the source of
truth; a database without `0006` (the retained D1) returns no probes. Hashes are bound as one JSON array, which stays under
D1's bound-parameter limit.

Rollback: revert the code; clients without probes fall back to names.

## Rutor for Russian titles (2026-12-23)

RarBg has almost no Russian series (0 torrents for Интерны, Универ, СашаТаня, Деффчонки), while Rutor lists them without an
account. `GET /api/media/:imdb/torrents` therefore also reads Rutor's search page when the original title is in Cyrillic.
Rutor has no API or IMDb ids: identity is the exact normalized title plus the year, so two works with the same title and
compatible years can mix. The item shape is unchanged, so installed clients need no update. Discarded: custom sources
(JSON only), RuTracker (needs an account). The `russian-titles` job still adds titles only by RarBg.

Known gap: many packs name files without `S01E01` ("Сезон №1. Серия №001"), so the viewer picks the file by hand.

Rollback: remove `rutor.mjs` and its call in `media-service.mjs`; nothing is stored.

## Title-based Mi lista (2026-12-23)

Status: implemented; merge and Pi deployment authorized on 2026-12-24.

### Context and outcome

Mi lista currently stores torrent releases in `list_items`. A movie or series
cannot be saved without an eligible release. The requested outcome is to save a
catalog title even with no sources or selected episode, reopen its detail drawer,
and choose a source later. Existing saved magnets and installed clients must work.

### Proposed contract

- Add one additive SQLite/D1 migration for `title_favorites(profile_id, imdb,
  item_json, created_at)`, keyed by profile and IMDb, with the existing profile
  foreign key/cascade. Only Mi lista is expanded; Vistos and wishlist stay as-is.
- Add GET `/api/profiles/:id/titles` and idempotent PUT/DELETE
  `/api/profiles/:id/titles/:imdb`. PUT takes no client metadata: the backend
  validates the profile and IMDb ID, reads the stored media row and saves its
  snapshot without fetching third-party metadata or requiring torrent availability.
  GET returns `{ items }` with `savedAt`. Errors remain Spanish; existing CORS,
  method limits and READ_ONLY behavior apply.
- Keep torrent list/progress routes and their payloads unchanged. No automatic
  migration or deletion of existing entries. Protect saved title IDs from catalog
  pruning as well as retaining the snapshot.
- The updated frontend combines title favorites and existing torrent favorites,
  displaying a known IMDb title once and preserving unmatched legacy sources.
  Adding a title does not delete or replace its saved magnets. An explicit remove
  from that title's Mi lista removes its new membership and matching legacy
  favorites transactionally, affecting no other list or progress. Undo retains
  and restores the original saved release entries through their existing routes.
- Older TV clients keep their torrent favorites; title-only additions require
  the updated frontend. New frontends against an older API retain existing lists
  and show title saving as unavailable, without silently saving a different item.
- Reopening a saved title uses its stored snapshot if detail loading fails. It
  never sends the IMDb item to a torrent/download API.

### Implementation budget and checks after approval

Use the existing repository/Worker layers: `data.mjs`, `worker.mjs`, the next
numbered migration, migration coverage and catalog pruning/tests. Frontend:
profile/list wiring, TitleDrawer/TitleCard and existing list tests/browser fixtures.
Update root and stack contracts and rebuild web assets. No dependency or production
configuration changes. Reconcile with ongoing subtitle integration before merging.

Necessary compatibility footprint: SQLite's D1 adapter gains transactional batch
support for removal; import/export includes title favorites when present and still
accepts older exports without that table. Update adapter/server/migration tests.
PUT returns `{ ok: true, item }` with the stored canonical snapshot and savedAt,
avoiding a second request to recover the result of a successful save.

Test saving without sources/episode, reopening, idempotency, invalid input,
READ_ONLY, legacy-only profiles, matched/unmatched favorites, explicit removal
and undo, catalog pruning, old clients/API, and profile/request races. All databases
are disposable local fixtures. Approving this design does not authorize deployment.

### Compatibility, rollback and excluded work

Before a future live update, take and verify an off-Pi backup using the established
procedure. Roll back application code without dropping the additive table; title
favorites remain stored for re-upgrade while older clients continue using legacy
lists. Never rewrite hashes as IMDb IDs or discard saved magnets automatically.

Logical cross-release progress needs a separate identity/backfill decision and
ADR; approximate positions cannot guarantee equal timelines across cuts. Source
recovery and remembered track preferences are separate changes. No social/addon
features, server-wide transcoding, new authentication or new dependencies are
required for this proposal.

## IMDb id in watch progress (2027-01-02)

Resuming from Continuar viendo a title saved in no list lost its identity: progress stored only hash, file and path,
so the player could not offer SubDL subtitles (found with a Russian film started on a phone and resumed on the TV).

Decision: additive nullable column `progress.imdb` (`0008_progress_imdb.sql`), optional in the PUT and returned by the GET.
A PUT without it keeps the stored value, so older clients never erase it. Existing rows stay null until the title is played
once from its details page. Discarded: resolving it from `torrents` by hash (Rutor releases are not there), matching by title
(Cinemeta has no Russian names) and browser storage (not shared between devices).

Rollback: revert the code and keep the column; older code names its columns and ignores it. An export made afterwards
needs `0008` applied in the target D1 schema. Remembering the chosen subtitle and its timing is a separate change.

## Player choices in watch progress (2027-01-02)

The viewer had to search, pick and re-time the same subtitle on every playback. Decision: additive nullable JSON column
`progress.settings_json` (`0009_progress_settings.sql`), sent with the existing progress PUT, so it follows the profile across
devices and needs no extra route. Per file, because subtitle ids and timing only fit one release. Discarded: browser storage
(phone and TV would differ) and one global preference (a timing shift is wrong for any other file).
Rollback: as for `0008`; older code ignores the column.
