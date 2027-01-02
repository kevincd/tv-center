# TV Center

TV-friendly torrent browser. Static React frontend served by GitHub Pages from `main`
at https://kevincd.github.io/tv-center/ and by Nginx on a Raspberry Pi. Shared anonymous
profiles, lists and custom sources use a Node.js/SQLite API on the Pi. Cloudflare
Worker + D1 remains only for the migration/rollback window; Pages is static-only.
TorrServer (Pi only) turns torrents into HTTP streams.

This file holds the global rules and cross-stack contracts. Business logic and
implementation details live in one `AGENTS.md` per stack, split by module. Read only
the files your change affects (table below); open source files only for the detail you edit.

## Where to read
| The change affects | Read |
|---|---|
| Search, filters, sources, posters, cards | `frontend/AGENTS.md` → Catalog search, Posters |
| Library details, watch progress, resume | `frontend/AGENTS.md` → Profiles and lists, Player; `backend/AGENTS.md` → Lists, Progress |
| Profiles or lists (UI) | `frontend/AGENTS.md` → Profiles and lists; plus `backend/AGENTS.md` if the API changes |
| Custom sources | `frontend/AGENTS.md` → Custom sources; `backend/AGENTS.md` → Sources |
| Downloads / TorrServer | `frontend/AGENTS.md` → Downloads; `infra/AGENTS.md` if a new TorrServer endpoint is used |
| Video player, `?play=` | `frontend/AGENTS.md` → Player |
| Remote keys, focus, a new dialog | `frontend/AGENTS.md` → Remote navigation and dialogs |
| Layout, theme, TV/phone | `frontend/AGENTS.md` → Layout and styles |
| API route, validation, CORS, SQL, schema | `backend/AGENTS.md` |
| Languages (labels, markers, empty-search terms) | `backend/languages.mjs`; `frontend/AGENTS.md` → Catalog search |
| RarBg DNS fallback | `frontend/AGENTS.md` → Catalog search; `backend/AGENTS.md` → RarBg proxy |
| Docker, Nginx, Pi, public access (DuckDNS/HTTPS) | `infra/AGENTS.md` |
| IMDb catalog, Destacados, paging, OMDb details | `frontend/AGENTS.md` → IMDb media catalog; `backend/AGENTS.md` → Media |
| Catalog sync jobs (TMDB, IMDb, Russian titles) | `backend/AGENTS.md` → Media; plan `backend/CATALOG-SYNC-PLAN.md`; `infra/AGENTS.md` → `sync` |
| Verified torrent audio/subtitle languages | `backend/AGENTS.md` → Torrent probes; plan `backend/TORRENT-PROBE-PLAN.md` |
| Subtitle translation (EN→ES, Cloudflare Workers AI) | flow and open points `backend/SUBTITLE-FLOW.md`; plan `backend/SUBTITLE-TRANSLATION-PLAN.md`; `backend/AGENTS.md` → HTTP layer (`/api/subtitles`) |
| Samsung Tizen app packaging/install | `tizen/README.md`; `frontend/AGENTS.md` → Remote navigation and dialogs, Player |

Human guides (setup steps) are each folder's `README.md`; decisions and rollbacks are in each `ADR.md`.

## Hard constraints (all stacks)
- Smallest diff that fully works; mirror the existing style (`var`, `function`, no semicolons);
  no new abstractions or dependencies. Backend has no runtime deps; Wrangler and esbuild are tooling.
- Keep hosting on free plans. Never commit secrets, local databases, `.dev.vars`, `.wrangler/` or `infra/.env`.
- The catalog must keep working statically on GitHub Pages without the backend and without TorrServer.
- UI text and API error messages are in Spanish; code, comments, commits and docs in English.
- Target is a Tizen TV with a remote. Any new interactive UI must keep remote navigation working
  (see `frontend/AGENTS.md`). Real TV compatibility still needs a device check.
- Generated files are never hand-edited: `frontend/assets/*` and root `index.html`.

## Cross-stack contracts (changing one is a contract change: update every side)
- **Torrent item** `{ id: infohash, title, description: 'size · N seeds', magnet, seeds, size, imdb? }`:
  produced by `frontend/src/catalog.js`, sent to TorrServer as `magnet` + `title`. `/api/media/:imdb/torrents` adds an optional
  `probe: { audio: [{ lang, title, codec }], subs: [{ lang, title, forced }] }` (verified tracks in stream order; `lang` ISO 639-2 or null;
  `codec` ffprobe name or null),
  never stored in lists. Saved in a list it becomes a
  **library entry**: plus optional `poster` (HTTPS), `name`, `year`, `source`, `lang` (`libraryItem` in
  `catalog.js`), validated by `itemInput` in `backend/worker.mjs`, stored as JSON in SQLite (D1 during rollback compatibility); the API adds `savedAt`.
- **Media item** (IMDb id) from `GET /api/media`, `/api/media/featured`, `/api/media/:imdb`: legacy fields
  `{ id, title, originalTitle, type, year, rating, votes, poster }` never change (installed TV app); optional `titleEs`,
  `overview`, `genres`, `backdrop`, detail-only `omdb`; `page` adds `next`. Backend `media-service.mjs`, frontend `media.js`.
- **Watch progress** `{ id: infohash, file, path, position, duration, finished, updatedAt, imdb?, settings? }` per profile, torrent and
  TorrServer file id: `PUT/GET/DELETE /api/profiles/:id/progress` (API), `progress` table, `saveProgress` /
  `progressOf` in `app.jsx`, `PlayerDialog` `onProgress`. `finished` = position ≥ 90 % of duration (server-side).
  Optional `imdb` (0008) lets Continuar viendo offer SubDL subtitles and the next episode for titles in no list; a PUT without it keeps the stored one.
  Optional `settings` (0009) `{ subtitle, subtitleLang, offset, audio: { index?, device?, lang } }` = the file's last player choices, same rule
  (`subtitle`: TorrServer index, `subdl:<id>` or `''` = off; `index` = stream position for HLS, `device` = `video.audioTracks` position).
- **List names** `favorites`, `downloaded`, `wishlist`: `frontend/src/api.js` (`listNames`),
  the Worker route regex and the `list_items.list` CHECK constraint.
- **Title favorites**: `GET /api/profiles/:id/titles` → `{ items: [Media item + savedAt] }`;
  bodyless `PUT /api/profiles/:id/titles/:imdb` saves a canonical stored-media snapshot and returns `{ ok, item }`.
  `DELETE` removes that membership and matching legacy favorites atomically, retaining other lists/progress.
  Stored separately in `title_favorites` (0007); legacy torrent list/progress payloads never receive IMDb items.
  Frontend `titles` state and `favoriteItems` merge known IMDb identities for Mi lista. Older clients see only
  their legacy releases; older APIs disable title saving without replacing it with a torrent save.
- **Languages** `backend/languages.mjs`: `{ <RarBg language key>: { label, query, wiki, prefer?, include?, exclude? } }`.
  Served by `GET /api/languages` and bundled into the frontend as the offline default; the key is the `#lang`
  value and The RarBg `language` parameter. Adding or changing a language means editing only this file,
  then rebuilding/recreating the Pi API and rebuilding/pushing the frontend (for the offline copy).
- **Custom source config** `{ name, url, results, hash, title, seeds, size }`: `SourcesDialog` form,
  `sourceInput` in the Worker, `searchCustom` in `catalog.js`.
- **API base**: `apiBase` in `frontend/config/remote.js`, `rpi.js` (`location.origin`, proxied by the Pi's Nginx `/api/`),
  `tv.js`; localhost uses `http://localhost:8787`.
  Pi API origins are configured by Compose `ALLOWED_ORIGINS`; packaged TV uses the Pi LAN API,
  or the public host with Basic auth (LoginDialog) when built with `TV_CENTER_URL` (`tizen/README.md`).
  Pages has an empty API base. `backend/wrangler.jsonc` applies only to the retained Worker.
- **TorrServer base**: configured per platform in `frontend/config/*.js`: Pi `/torrent`, remote empty,
  TV absolute Pi proxy. A valid URL stored per browser takes priority; HTTPS pages need HTTPS/CORS.
  Browsers other than the TV use its `/gst/<hash>/…` HLS (AAC audio) when `<base>/gst/echo` works (Pi Nginx `/torrent/gst/`).
- **Browser storage keys** (never rename): `tv-center-profile:<apiBase>`, `tv-center-torrserver`,
  `tv-center-continue:<profile id>` (`'1'` when that profile last had Continuar viendo items; reserves its skeleton),
  `tv-center-auth:<apiBase>` (`Basic …` header saved by LoginDialog; sent only to that origin).

## Verify
- Frontend: `cd frontend && npm ci && npm test && npm run build` (Node.js 24+).
- Backend: `cd backend && npm test`.
- UI changes: serve over HTTP and check 390, 1366 and 1920 px (TV UA), arrows, Enter,
  Escape/Back (`10009`), and the flows of the module you changed.

## Deploy
- Frontend: `npm run build --prefix frontend`, commit source + `frontend/assets/` + root `index.html`,
  `git push origin main`. Pages updates in ~30-60 s; verify with
  `curl -s "https://kevincd.github.io/tv-center/?v=$RANDOM" | grep -q frontend/assets/app.js`.
- Raspberry Pi: build/recreate `api` for backend changes; recreate `web` for pulled Nginx file mounts.
  Preserve `infra/data/` and take a verified backup before updates (see `infra/README.md`).
- Worker/D1: retained read-only during migration; deployment is separate and never part of routine Pi updates.

## Known limitations (global)
- Profiles, lists and custom sources are shared without authentication: any visitor can change them.
- Direct torrent sources have no pagination: one page per source, capped at 250 cards; the same title can appear
  once per torrent. The IMDb catalog (Pi API) pages by 60; on GitHub Pages it is unavailable (no API).
- IMDb catalog titles open with sources only when RarBg indexes a torrent with their IMDb id or, for titles whose original
  title is in Cyrillic, when Rutor lists a release with exactly that title and a compatible year.
- These are public torrent indexes; the content is the source's and the user's responsibility.
