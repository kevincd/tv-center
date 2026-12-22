# React frontend migration

Status: accepted by the request to move the frontend to lightweight React.

The frontend moves from imperative DOM updates in `index.html` to React
components in `frontend/src/app.jsx`. Existing catalog logic, styling, API contracts,
profile preference keys, media URLs and remote controls are retained. The
backend and database schema do not change.

React and React DOM provide rendering and state. esbuild is the only frontend
build tool. Bundled JS/CSS are committed in `frontend/assets/`, preserving GitHub Pages
publication from the root of `main` and the Pi's static Nginx deployment. This
replaces the former no-framework/no-build rule at the user's explicit request.
A new hosting workflow, router, UI kit and a Preact substitution are unnecessary.

The frontend package, tests, dependencies, canonical HTML and source live in
`frontend/`. The build generates root `index.html` with relative asset paths
for the existing Pages URL. Docker mounts the canonical frontend entry and assets.

Forward: from `frontend/`, install with `npm ci`, run `npm test` and `npm run build`, verify the UI
and Docker, and publish source plus assets together. Existing deployed vanilla
clients and the new React client use the same backend concurrently.

Rollback: revert the migration commit as one unit (entry, source, assets,
tooling and Docker mount/config changes). The previous frontend is at `8902e33`.
Recreate the web container after a rollback. No data migration or reset is needed;
keep the TorrServer volume and media directory.

Device-specific codec and remote behavior remain a hardware verification step.

## Packaged Tizen app alongside the web

Accepted by the explicit request to create a Tizen app while retaining web
compatibility. Bundle the existing frontend into a local WGT with Tizen 6.0 as
the minimum version for the user's 2021 Q70A. Reuse shared click handlers, dialogs,
storage keys and APIs. Complete remote traversal and expose pause/seek as normal
buttons. Only the package loads `tizen/start.js` for key registration, root Back
and background pause. Keep pointing-device support enabled. Reject a hosted-only
wrapper: it depends on loading remote code and has additional Samsung restrictions.

`npm run build:tizen --prefix frontend` generates the existing web assets plus an
ignored unsigned WGT. Signing remains local to the Samsung certificate owner;
On-device interaction and playback testing are pending. Distribution is personal
Developer Mode installation, not Samsung Store publication.

The local package needs an explicit TorrServer URL rather than the web's relative
proxy. It may also need opaque/local origins allowed by the Worker. Automatic
approval review rejected adding `null,file://`; the Worker configuration remains
unchanged. Approval and the TV's actual Origin are pending before that change or
deployment. See `tizen/README.md` for the concrete proposal and installation steps.
No schema, list format or authentication changes. Uninstall/revert to roll back.

Local verification: 53 tests pass and both builds complete. Chrome checks at
390/1366/1920 px (TV UA at 1920) pass for clicks, grid/header/dialog navigation,
OK/Back and player traversal; API responses and playback are simulated. The
local file entry prompts for TorrServer configuration. The unsigned archive has
valid XML, matching web assets and only the intended package files. These checks
do not establish signing, live API access or on-device playback. Subsequent local
setup installed the official Tizen CLI, Samsung TV tools and Samsung Certificate
Extension 2.0.75. `tizen build-web` succeeds against the generated app. Certificate
Manager launches. The owner enabled Developer Mode and created the Samsung
certificate profile `kevincd`. The Q70A confirms Tizen 6.0; the app is signed,
installed and launched successfully as `TVCenter01.TVCenter`. Installation first
failed with an empty platform log; granting `tizen install-permit` and using the
space-free `TV-Center.wgt` filename succeeded. Updated the installation guide.
Private certificates remain outside the repository; the SDK's local workspace
metadata is ignored. Rendered behavior, real remote input, live API access and
playback on the TV remain unverified. Worker CORS is unchanged.

## IMDb-first media browsing

Default to the new backend media catalog with only the existing type filter wired
for now. Keep direct torrent sources as selectable static alternatives and fall
back to RarBg if the media API fails. Media cards use backend identity/type/poster;
opening one fetches verified releases lazily in a remote-compatible dialog, then
hands a torrent to the existing dialog. Never save an IMDb title as a torrent list
entry. Language and seeds controls remain for direct sources and are disabled in
IMDb mode. Keep the read-only search input focusable for the existing grid bridge.
No runtime dependencies, storage keys or player contracts change. Revert this
frontend commit to return to the direct torrent default; the additive backend
catalog can remain deployed. Backend phase/release evidence lives in MEDIA-PLAN.md.

## Streaming-style UI redesign (phases 0-8, 2026-12-16)

Decided (owner's phased spec `Prompt por fases — rediseño TV Center.md`, one `feat(ui): fase N` commit per phase,
each reviewed before the next): replace the 9-control top bar with a streaming-style interface **without losing any
function and without changing existing logic** (API calls, profiles, URL playback, filters, downloaded marks); only
presentation changes unless a logic change was proposed first. Same stack, no UI libraries.
- Single dark theme from CSS tokens (colors, Inter/Space Grotesk local fonts, 4 px spacing, radii, 40/44 px controls,
  SVG icons, 4.5:1 contrast); no hand-written values outside the tokens (phase 1).
- Sticky header: sections Inicio/Películas/Series/Mi lista/Descargados, title search, play URL/magnet dialog,
  settings (source, custom sources, view) and profile menu; every old control has a new place (phase 2).
- Filter bar: type segment, genre chips, Idioma/Calidad/Orden; "Seeds ≥" moves to Ajustes and applies to the title's
  sources; filter state lives in the URL so Back and links work (phase 3).
- One `TitleCard` with quality/language/rating badges and a Visto toggle that reuses the downloaded-mark logic;
  the card's "Ver torrents" button is removed, sources live in the drawer (phase 4).
- Continuar viendo: per-profile progress shared through the API (new progress DELETE route), up to 6 items,
  resume from the saved position, saved every 15 s, > 90 % marks Visto and series move to the next episode (phase 5).
- `TitleDrawer` (`?titulo=`) replaces the torrents screen: focus trap, Back/Esc closes, sources ranked by the
  profile's language/quality then seeds, first one "Recomendada"; `parseReleaseName` is pure and tested (phase 6).
- Tablet/phone layouts: icon header, "Filtros" bottom sheet, bottom navigation, 3-column grid, 44 px targets;
  desktop and TV unchanged (phase 7).
- Accessibility and stability: 10-minute in-memory caches, skeletons and retryable errors, announced result counts,
  undoable toasts, reserved layout space (desktop CLS 0.865 → 0.001), visible copy says "fuente" not "torrent" (phase 8).
TV remote follow-ups (explicit input editing, exit confirmation, selectors, direct playback) are in `UX-PLAN.md`.
Rollback: revert the phase commits from the newest (`48c1b06`) back to `1ea1035`; storage keys and API contracts
are unchanged except the additive progress DELETE route.

## Paged catalog, Destacados and stored title data (catalog sync phase 5, 2026-12-18)

Replaces part of "IMDb-first media browsing": the IMDb catalog now asks `GET /api/media?page=N` (60 per page, TMDB
popularity order) and "Cargar más" appends pages, so the default "Orden" becomes **Populares** (server order) instead
of the client-side "Mejor valoradas"; other orders and genres act only on the loaded pages (server-side filters are a
future proposal). Destacados is one row of the first 20 `GET /api/media/featured` titles (TMDB weekly trending, user
choice: popularity only), shown only in the catalog view without a search. Cards and the title drawer use the API's
Spanish title/overview, genres, stored poster/backdrop and OMDb data; Cinemeta remains only for episodes, runtime,
legacy rows and Continuar viendo artwork. TMDB/OMDb attribution is in the catalog footer (TMDB terms). Remote order:
Continuar viendo → Destacados → grid → Cargar más; after loading, focus moves to the first new card.
Pages stays static (no API calls there). Rollback: revert `0ae3fa8`; the API keeps serving the legacy list without
`page`. Evidence: `backend/CATALOG-SYNC-PLAN.md` → Phase 5.

## Separate deployment configuration

Accepted by the request for remote, Pi and TV configuration and the owner's
explicit approval of local-origin CORS. Keep one shared app bundle and load
`frontend/config/remote.js`, `rpi.js` or `tv.js` before it. The Pages entry is
generated with the remote path; Docker serves the Pi path; Tizen copies its
configuration into the WGT. Keep localhost's Wrangler override and all existing
storage keys. Saved valid server addresses retain priority.

Remote has no default TorrServer because HTTPS Pages cannot use the HTTP LAN
proxy. Pi uses `/torrent`; TV uses `http://192.168.1.140:8080/torrent` because
8090 is not published. No public streaming infrastructure is added.

This supersedes the pending approval above: the owner authorized `null,file://`
for the Worker and only the three scoped Nginx torrent routes. Those origins
also cover other local/opaque pages. Authentication and the schema are unchanged.
Deploy the Worker, recreate the Pi web container and rebuild/reinstall the TV
package to activate all parts. Hardware playback and live origins still need
verification. Roll back configuration, entry/build wiring and Nginx changes
together, redeploy/recreate/reinstall; no stored data needs migration.

Local verification for separate configuration: 55 frontend/Tizen tests and 15
backend tests pass; web and unsigned WGT builds succeed. Compose validates with
the example environment and Nginx passes `nginx -t`. An isolated Nginx container
serves the Pi configuration without caching, permits both widget origins on
all three preflights, omits CORS permission for unrelated sites, enforces route
methods, keeps admin paths at 404 and includes CORS on upstream errors. WGT
inspection confirms the TV configuration, script order and matching app bundle.
No live deployment, TV reinstall or hardware playback test was performed here.


## Language selection and metadata inspection (2026-12-17)

Language is a selection condition for movies and series, satisfied by declared
audio or usable associated subtitles. Release names are declarations, never
proof of actual tracks. Spain Spanish requires explicit Castellano/Spain;
generic Spanish and VOSE have an unconfirmed variant. MULTI/DUAL imply no
language. Unknown evidence remains reviewable; errors never prove compatibility
or incompatibility. Any language removes only the linguistic condition.

Internal evaluation: `{ state, reasons, audio, subtitles }`, state is candidate,
unknown or incompatible; evidence retains origin (name or metadata path).
Ranking exposes shown candidates, hidden low-seed candidates and unknown rows;
no consumer may assume the first arbitrary source is playable. Quality and seeds
are mandatory for recommendations; stable ties retain input order.
Inspection: validated server + torrent -> `{ hash, files }` with normalized
`{ id, path, length }`; no internal track claims. Shared pending requests and
successful ten-minute memory cache only. Errors retry. No persistent data changes.
Only one video or one exact episode match may autoplay. Ambiguity asks the user.

Phase ownership: rules owns release parsing/evaluation, filters/catalog and their
tests; metadata owns torrserver.js and torrserver.test.mjs. Integration owns app,
dialogs, badges/styles and interaction checks after both branches merge.
Both branches start from this phase-0 commit in separate /tmp worktrees.
No API, D1, deployment configuration, dependencies or storage keys change.

Baseline: 74 frontend/Tizen and 15 backend tests pass on Node 26. Existing tests
characterize IMDb/direct source filtering, library serialization, continue items,
progress, downloads and subtitles. Metadata inspection remains disconnected until
an isolated MatriX.152 fixture demonstrates zero downloaded content pieces.
Real TV playback, external subtitles and remote acceptance remain a release gate.
Rollback is the complete frontend change, preserving lists/progress/torrents.


Integration verification (2026-12-17): isolated MatriX.152 image
sha256:26f49986c8ddac8f16027cfc704f26d1e1e527dbc1e60ae412b0b2d3ddd5327d
returned Fixture.Castellano.mp4 (ID 1, 79200 bytes) by stat magnet. After ten
seconds with an active controlled BEP9 peer: one metadata request, zero piece
requests, zero content bytes sent. A subsequent explicit play positive control
requested five pieces and received 79200 bytes. Inspection can be connected for
this tested request shape; this is not a guarantee about other server versions.
Repeated against the same pinned image during final integration: one metadata request,
zero content piece requests/bytes, followed by five positive-control piece requests (79200 bytes).
The reusable assert-based fixture is `frontend/metadata-gate.py`; it requires a disposable server
on 127.0.0.1:18090 with peer port 18093, DHT disabled and RetrackersMode=0. It starts only a local
tracker/peer on 18091/18092. Never run its explicit-play positive control against production.
Latest local evidence: /tmp/tv-content-check-amnrub1t/result.jsonl.
The disposable server was removed without touching production torrents.
HTTP checks cover 390/768/1366/1920 (Tizen UA), disclosure Enter/arrows, warning,
Back and explicit confirmation. Real TV playback/subtitles/progress acceptance
remains pending; the owner subsequently authorized publication and device updates
before completing that manual acceptance (2026-12-17).

Final integration keeps Spanish as the default for IMDb and direct sources; phone filters preserve
an explicit all-language selection. Metadata results update the open drawer and direct catalog without
persisting verification. Forced subtitles alone do not satisfy a full translation. A foreign audio tag
alone leaves other-language tracks/subtitles unknown, rather than proving their absence. Legacy
Latin-only Spanish declarations remain incompatible with Spain Spanish.

Review fixed title words being read as languages, metadata borrowed from another movie/directory,
subtitle roles applied to all languages, and resolution tags being mistaken for episode ranges.
RarBg uses two discovery queries when language is selected: preferred language plus unfiltered,
deduplicated before the 48-result cap. Either success survives the other's failure. The upstream
language is an optimization, not evidence; this avoids losing the existing static-language discovery.

Final local checks: reproducible npm ci, 95 frontend/Tizen tests, web build and unsigned Tizen package
pass; backend remains 15/15 with no backend edits. Browser checks cover all four widths, default
Spanish, English/Russian, phone all-language/reset, warning focus/Enter/Back, ambiguous movies,
exact episode IDs, metadata promotion/retry/stale responses and static fallback without the Worker.
Existing navigation/selector browser checks also pass. No dependencies or public schemas changed.
The owner authorized publishing source/assets and updating Pi/Tizen on 2026-12-17.
Real-device playback, subtitle rendering and progress acceptance remain unverified; names and metadata never certify actual track contents.


## Partial track inspection experiment (2026-12-17)

The owner reports that repeated source warnings hurt UX and asks to try a small
content download. This replaces the metadata-only scope for this experiment;
no production UI or API has changed yet. Keep one eventual check-and-play action
instead of repeated warnings. Inspect one selected source/file, never every row.

`python3 frontend/partial-probe.py` generates controlled media and asserts local
ffprobe extraction of embedded tracks: 64 KiB identifies MKV English/Spanish audio
and Russian subtitle tracks; 256 KiB identifies faststart MP4 audio. A normal MP4
with its moov at the end fails with a 1 MiB prefix, but succeeds with a sparse file
containing 64 KiB head + 256 KiB tail (327680 bytes read, offsets preserved).
Missing language tags do not establish a language or Spanish regional variant.
The fixture carries synthetic tones: this verifies tag extraction, not detection
of the language actually spoken or real-TV track selection.

A separate local-only BEP9 peer served the 42126573-byte MKV to disposable
MatriX.152 image sha256:26f49986c8ddac8f16027cfc704f26d1e1e527dbc1e60ae412b0b2d3ddd5327d.
Metadata downloaded zero content. A subsequent Range bytes=0-65535 play request
returned HTTP 206 and the expected 65536-byte prefix; ffprobe found eng audio and
spa audio titled Castellano. The peer sent 5242880 content bytes (320 requests),
not 65536, due to buffering/read-ahead. With ReaderReadAHead=0 and ResponsiveMode
false in the disposable server only, it still sent 4112384 bytes (251 requests).
These are observations, not strict torrent download limits. Production settings,
existing torrents, database and UI were untouched. Evidence and full controlled
peer live at /tmp/tv-partial-probe/torrent.py and torrent-result.json; the latter
contains the second run. Disposable server is removed after testing.

Pi prerequisite check: neither ffprobe nor ffmpeg is installed on its host.
Production integration needs an explicitly approved system dependency (ffprobe),
a fixed local TorrServer target, bounded time/HTTP reads and concurrency, no
client-controlled probing URL, no invented track languages on timeout, and no
assumption that a found track can be selected in the current HTML video player.
The owner has been asked to approve ffprobe because root AGENTS forbids new
dependencies. No API/container/deployment changes until that decision.

## Grouped audio options backed by probes (2026-12-19)

Replaces two 2026-12-17 decisions above, at the user's request: "Spain Spanish requires explicit Castellano/Spain"
(now Español groups Spain and unknown variant; Latino is a separate option) and the "Continuar con esta fuente"
confirmation before add (removed: the drawer plays its choice directly). Trigger: Project Hail Mary showed "No hay
candidatas" while a DUAL ESP-ENG release had 606 seeds, and the drawer ignored the probes already on the Pi.

The drawer works like a streaming platform: one Reproducir, an Audio and a Calidad selector, and the app picks the
torrent. Evidence tiers (`languageTier`): first probed audio track > name/file declaration > secondary probed track.
The last tier exists because the player cannot switch audio tracks (`infra/ADR.md` audio phase 2): a REMUX with Spanish
as its third track plays in English, so it is chosen only when nothing better exists (user decision). Stream order stands
in for the default disposition, which probes do not store. Untagged tracks never verify a language; a fully tagged probe
without it makes the source incompatible. Sizes are not ranked (a 43 GB REMUX can win if it is the only verified source).

Verification: 108 frontend tests (including the real Hail Mary names/probes) and build; local API with a copy of the Pi
catalog plus merged probes; Chrome at 1366, 1920 with `html.tv` (remote: Reproducir → Audio → modal → Inglés) and
390 px (iframe, no overflow). Direct play reached TorrServer without TorrentDialog. Real TV acceptance pending.
Rollback: revert the frontend change; the API's `probe` field is optional.

## Hide sources the device cannot play (2026-12-20)

Decided (user): a source the device cannot play is useless, so the title drawer hides it and only reports how many were
hidden. Trigger: an iPhone failed on a 48 GB REMUX whose first audio track is DTS-HD; the stream itself was served (206).
Evidence first: the Q70A answers `canPlayType` aac/ac-3/ec-3/mp3/opus/flac "probably" and dtsc/dtsh/mlpa "" (Samsung
dropped DTS in 2018), so the device's own answer is used instead of per-model lists. Only the default audio track is
judged (the player cannot switch tracks); the container is not (the TV answers "" for Matroska yet plays it).
`/api/media/:imdb/torrents` now passes the stored probe `codec` (additive, optional). Unprobed sources are hidden only when
the name declares DTS/TrueHD (user choice); other unknowns stay visible. Video codec is not probed, so HEVC/10-bit is not
judged. Direct torrent search cards are unchanged.
Verification: frontend 109 and backend 46 tests; Chrome with emulated `canPlayType` at 390/1366/1920 (iPhone-like hides
the two DTS sources and shows the count; full support shows all four); real TV `canPlayType` read over DevTools.
Rollback: revert the drawer filter; the `codec` field is optional and ignored by older clients.

## Browsers play TorrServer's HLS with AAC audio (2026-12-21)

Decided (user, option A): every browser except the TV plays TorrServer files through the Pi's GStreamer HLS
(`infra/ADR.md` → Phase 2) whenever the server answers `/gst/echo` and the browser plays HLS natively; the TV keeps the
direct stream. Trigger: Spider-Man: Brand New Day played silent on the tablet (all Spanish releases AC3/E-AC3) and most
sources are not probed, so a probe-only rule (option B) would leave them silent. Replaces, for those browsers, the
2026-12-20 "hide sources the device cannot play" filter (kept on the TV and without the HLS route) and makes the
"secondary track" tier playable: the drawer's audio key selects the probed track (`audioTrack`).
The Android "Abrir en VLC" button (2026-12-20) stays as an extra.
Verification: frontend 113 tests; headless Chrome 159 against the Pi: drawer → Reproducir chose "Español · 720p (audio
comprobado)", the player loaded `/torrent/gst/<hash>/master.m3u8?index=2`, duration 8700 s and ~1 MB of audio decoded in
65 s; Android UA: HLS + VLC button, no hidden-source notice; Tizen UA: direct `/torrent/stream`. The HLS→direct fallback
was not exercised against a refused file (no AVI/VP8 sample). A test progress entry written to the shared profile was deleted.
Rollback: revert this commit; the Pi's HLS route can stay (unused) or be rolled back separately.

## Hide sources whose video the device cannot decode (2026-12-21)

Extends "Hide sources the device cannot play". Trigger: a Linux Chrome 159 laptop failed on a 2160p x265 10-bit DV
release: the Pi's HLS (AAC audio) advertised `hvc1.2.4.L150.90`, Chrome cannot decode HEVC, and the direct fallback failed
too. Evidence: that Chrome answers `canPlayType` "" for HEVC Main/Main10 and "probably" for H.264 and AV1; the Q70A
answers "probably" for HEVC. The drawer now also drops sources whose name declares HEVC (Main10 when 10-bit or HDR) or
AV1 that the device cannot decode, even when HLS converts the audio (it copies video). Video is not probed, so names
without a codec are kept. The notice now says "formato no compatible".
Rollback: revert this commit.

## One order for title sources (2026-12-22)

Decided (user): drop what the device cannot play, then sort by the chosen audio language, quality (highest first) and seeds.
Other audio with subtitles in the language now beats no result, and Reproducir plays it. Replaces "Automática = 1080p first"
and "sizes are not ranked": a quality only leads with ≥ 20 seeds and ≥ 2 per GB (an estimate, pending speed measurements).
Cinema recordings are their own lowest quality: they say "1080p" and had the most seeds (Avengers: Doomsday).
A verified secondary track equals a first one only where the player surely starts on it (HLS). The TV now tries to select it
through `video.audioTracks`, untested on the Q70A: until a device check it stays below subtitles there, and sources whose
first track is DTS/TrueHD stay hidden (1,818 of 2,511 such probes have another decodable track).
Kept: explicit Spain before unknown Spanish variants; Reproducir never picks an unknown language for a chosen one.
Rollback: revert this commit.

## The TV starts on any decodable audio track (2026-12-22)

Closes the device check above. On the Q70A, `video.audioTracks` switching works at start and by hand: a Russian-first release
started on its fourth track (English) and a DTS-first one (La Odisea 4K) played its Spanish AC3. With TrueHD first
(Toy Story 1995) the TV lists only the decodable tracks and names Spanish `es`, so probed tracks are matched by position among
the decodable ones, else by language. Decided (user): secondary tracks now count as first ones on the TV, and a probed
source is hidden only when no track is decodable. Unprobed DTS/TrueHD names stay hidden: their other tracks are unknown.
Seen too: a 33 GB REMUX with 20 seeds got ~11 of the ~34 Mbps it needs; the drawer now says "pocas seeds para su tamaño".
Rollback: revert this commit and reinstall the WGT.
