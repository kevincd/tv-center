# Frontend (React, static)

Global rules and cross-stack contracts are in the root `AGENTS.md`. Read **Stack rules** and
**App shell**, then only the module sections your change touches.

## Stack rules
- React 19 + React DOM are the only runtime packages; esbuild is the only build tool. No router,
  UI kit, state library or CDN runtime.
- `src/app.jsx` holds all shared state and wiring; one file per component in `src/components/`
  (new UI goes in its own file); shared logic in plain modules in `src/`. Options are passed explicitly,
  not through shared mutable state.
- Style: `var`, `function () {}` callbacks, no semicolons, Promise chains (`async` only in `torrserver.js`).
- Build: `npm run build` → `build.mjs` bundles `src/app.jsx` into `assets/app.js` + `assets/app.css`
  (minified, target `chrome55` for old Tizen: no newer syntax survives, no polyfills are added) and
  rewrites `index.html` (`./assets/` → `./frontend/assets/`) into root `index.html`. One bundle, no code splitting:
  Tizen's Chrome 55 has no dynamic `import()` (redesign phase 8 decision; the drawer and URL dialog are not lazy). `npm run dev` watches
  and serves at http://127.0.0.1:8000.
- `index.html` is the canonical entry (`<div id="app">`, relative asset paths so it works under
  `/tv-center/` and at the Pi root).
- Tests: `npm test` runs `node --test` on an explicit file list in `package.json`; add new test files there.
  Tests stub `fetch` and a minimal `document`; there is no DOM library.

## App shell (`src/app.jsx`)
- The only stateful component, `App`. Adds `html.tv` when the UA matches `Tizen|SMART-TV|Web0S`.
- State by module:
  - Search: `source`, `type`, `lang`, `languages` (table), `minSeeds`, `draft` → `query` (250 ms debounce; Enter in `#q` applies now),
    `items`, `searchStatus`; IMDb catalog paging `next`, `more` (Cargar más status), refs `searchKey`, `focusAt`; `featured`.
  - Custom sources: `sources`, `sourcesOpen`.
  - Profiles/lists: `profiles` (null = loading), `profileId`, `lists` (null = none loaded), `accountStatus`,
    `profileError`, `profileOpen`, `listBusy`; refs `profileReq` (version counter that drops stale
    responses) and `listLock` (one list toggle at a time).
  - Downloads: `server` (TorrServer base), `download` (open DownloadDialog), `removed` (remount counter).
  - Views/dialogs: `view` (`catalog` | `downloads` | `favorites` | `downloaded` | `wishlist`),
    `torrent` (open TorrentDialog), `player` (`{ url }`, seeded from `?play=`).
- `AppHeader`: `#q` (Ctrl/Cmd+K outside dialogs), `#vopen`, `#profile` (opens `#pnew` and profiles),
  `#settings` (opens `#view`, `#source`, `#sopen`). FilterBar: `#type`, genres, `#lang`, `#quality`, `#order`. Settings include `#seeds`. Status line `#account-status`. Grid `#grid`.
- On mount: if `apiBase` is set, loads `/api/sources` and `/api/languages` (errors ignored) and profiles.
- Phase 8 polish: `src/cache.js` `remember(key, load)` keeps catalog searches and drawer sources 10 min in memory
  (failures are forgotten, so Reintentar refetches). The grid shows 12 skeleton cards while loading and an error block
  with Reintentar (`retry`) when a source fails. A hidden `role=status` announces "N títulos"; `Toast` (`#toast`,
  always mounted live region) confirms list changes and Quitar with Deshacer for 5 s (`toggleWithToast`, `latest` ref).
  Layout stability: the filter bar is two fixed rows (genres scroll horizontally), `#account-status` and
  `.catalog-count` reserve their height, the first 6 posters load eagerly with high priority, and `index.html`
  preconnects to the TMDB image, poster and Cinemeta hosts. Headings: the logo is the page's only `<h1>`.
- The global `keydown` listener calls `remoteKey` and maps the open dialog id to its close action.

## Catalog search
Files: `src/catalog.js` (`searchTorrents`, `keep`, `titleOf`, `fmtSize`, `magnetFor`), `components/TitleCard.jsx`,
search state in `app.jsx`. Tests: `catalog.test.mjs`.

Business rules:
- Controls: `#source` (`rarbg` | `ybt` | `csv` | custom source id), `#lang` (a key of the languages table:
  `Spanish` | `English` | `Russian`, or `all` = "Cualquiera"), `#seeds` (0, 1, 5, 10, 25, 50, 100), `#q`.
  Defaults: IMDb, `Spanish` (also on IMDb), seeds ≥ 5; RarBg remains the static fallback.
- Languages come from `backend/languages.mjs` (imported into the bundle as the default, replaced by
  `GET /api/languages` on load; if the current key disappears, the first key is selected). Each entry:
  `label` (option text), `query` (empty-search term), `wiki` (poster Wikipedia), and regex sources
  `prefer`, `include`, `exclude` (case-insensitive). The key is sent as The RarBg `language`.
- Language selection is a condition evaluated by `src/releases.js` for both direct releases and drawer sources.
  Audio or associated non-forced subtitles may satisfy it. Names and file paths are declarations; probed tracks
  (`item.probe`, IMDb titles only) are proof. `Spanish` (label Español) groups Spain and unknown-variant audio;
  Latin-only declarations are excluded and Spanish subtitles still need explicit Castellano/Spain (VOSE has its own key).
  MULTI/DUAL and Cyrillic/title words do not prove a language. Unknowns stay in a closed review section;
  declared incompatible variants are excluded. `all` removes the language condition.
- `keep` retains the legacy source-marker rules for older callers. App searches use `includeUnknown: true`,
  retain unknowns, and apply the shared evaluator when rendering. RarBg combines language discovery and
  unfiltered results (deduplicated, maximum 250), preserving success if either query fails. Its language
  parameter helps discovery only; it is never evidence. Candidates take priority over unknowns at the cap.
- Minimum seeds applies to direct searches; drawer candidates below it require explicit disclosure and
  never back the primary action. Quality is required for drawer recommendations.
- Empty query: The RarBg browses the top seeded titles of the language; the other sources need a term
  and search the language's `query` (`castellano`, `english`, `rus`) or `1080p` (all).
- Results are filtered and capped at 250. One card per torrent, so the same title can repeat.
- `#type` filters the source query: Todos (`all`, default), Películas (`movie`), Series (`series`). Changing
  it starts a new search. Never filter returned torrents by Cinemeta's classification: unidentified results
  must remain visible. RarBg uses `category=movies,tv|movies|tv`; YourBittorrent uses no category, `1` or `3`.
  The control is hidden outside the catalog and disabled with Todos for CSV/custom sources, which have no
  supported type query. The chosen type is retained for returning to a supported catalog source.

Sources (client-side, must allow CORS):
- Source JSON requests time out after 8 s, including response bodies. RarBg with a proxy retries there after
  4 s without a direct response; the proxy gets 8 s. AbortController cancels timed-out requests when supported;
  older Tizen still stops waiting. Language discovery preserves the other query's results on timeout.
- The RarBg: `https://therarbg.to/api/v1/search/?category=movies,tv&sort=seeders&limit=250&q=&language=Spanish|English|Russian&min_seeders=N`.
  Returns `infoHash`, `magnet`, `seeders`, `size`, `imdb`. No key, 30 req/min. If the direct request fails
  (some Spanish ISP DNS resolve it to 127.0.0.1), the same query string is retried via `options.proxy`
  = `apiBase && apiBase + '/api/rarbg'`; Pages has no API and never retries a relative proxy.
- YourBittorrent: `https://yourbittorrent.com/api/search.json?sort=seeds&limit=250&q=` plus optional
  `category=1` (movies) or `category=3` (television). Returns `infohash`,
  `magnet`, `seeds`, `size_bytes`.
- torrents-csv: `https://torrents-csv.com/service/search?size=250&q=`. Returns `infohash`, `name`,
  `size_bytes`, `seeders` (max 25). The magnet is built with `magnetFor` (3 public trackers).
- Do NOT use: knaben, apibay.org, yts.mx (no CORS), solidtorrents/bitsearch (unreachable),
  public CORS proxies (rate-limited or key-gated).

Implementation details:
- `searchTorrents`/`keep` options: `{ source, custom, proxy, type, lang, languages, minSeeds, query, includeUnknown? }`.
- Each `searchX` normalizes to the torrent item (root `AGENTS.md`); `searchTorrents` picks
  `{ rarbg, ybt, csv }[source]` or falls back to `searchCustom`.
- The search effect cancels stale results with an `active` flag; it reruns on
  `[source, searchType, lang, minSeeds, query, view]` and only while `view === 'catalog'`.
- `titleOf(name)` → `"Title year"`: drops site prefixes, extensions and bracketed tags, and cuts at the
  first quality/codec token (`JUNK`) or at the year.
- `TitleCard`: click/Enter on the poster opens `TorrentDialog`. The sibling `.card-options` button toggles Visto.
  Missing or broken images show the title on a color derived from its text.
- Cards resolve `catalogMatch` for an informational Película / Serie / Sin identificar label. Pending lookup
  shows Identificando…; no match, ambiguity, failure or a 10 s timeout shows Sin identificar.
- Status texts: `Cargando…`, `Sin resultados con estos filtros`, `No se pudo cargar la fuente…`.
- Limitation: source discovery remains one page; not finding a suitable release does not prove none exists.
  Unlabelled releases remain reviewable, without initiating torrent inspection until requested.

## Posters
Files: `posterFor(it, wiki)`, `metadataFor(it)`, `wikiPoster` in `src/catalog.js`; used by `TitleCard` (`wiki` prop
from the selected language, `en` for `all`). Tests: `catalog.test.mjs`.
- Cinemeta (`https://v3-cinemeta.strem.io/`, no key): queries both `meta/movie|series/<imdb>.json` for valid
  IMDb IDs, else `catalog/movie|series/top/search=<clean title without year>.json`. `metadataFor` returns
  `{ type, poster }` or null. IMDb matches require the returned ID and type; if both endpoints match, title/year
  must disambiguate (the wrong-type endpoint can return unrelated content with the requested ID).
  A partial IMDb response also requires title/year corroboration. Cached IMDb responses are disambiguated
  separately for each release title, so a translated release cannot poison another release's classification.
  Title searches require a unique exact title (ignoring accents, case and punctuation) and, when provided,
  matching release year. Series use their first release year. A poster is optional and never evidence of type.
  Pending/resolved response promises are shared in memory by IMDb or cleaned title, including empty results;
  queries time out after 10 s. Images come from `images.metahub.space`.
- Fallback: Wikipedia `generator=search` + `pageimages` on the language's `wiki` subdomain; takes
  the first result whose description looks like a film/series or contains the year.
- Cache: module-level `posters` map, key `imdb` or `<wiki lang>|<titleOf>`; stores the URL or `null`.
  Only in memory, never persisted.
- Wikipedia remains an artwork fallback only and never classifies content. Saved posters are retained.
- Limitations: translated titles or episode years differing from a series' first year can remain unidentified;
  Wikipedia's fallback can still show unrelated art. Metadata failures are retried on page reload.

## Profiles and lists
Files: `src/config.js` (platform API/server defaults), `src/api.js` (`api`, `apiBase`, `listNames`, `rememberedProfile`), `components/ProfileDialog.jsx`,
list buttons in `components/TorrentDialog.jsx`, `selectProfile` / `loadProfiles` / `toggleList` / `saveProgress` /
`progressOf` / `resumeProgress` / `removeProgress` in `app.jsx`, `libraryItem` / `progressItem` / `continueItems` in `src/catalog.js`,
progress bar in `components/TitleCard.jsx`, `components/ContinueWatching.jsx`.
Backend side: `backend/AGENTS.md` → Profiles, Lists, Progress. Tests: `catalog.test.mjs` (`libraryItem`).

Business rules:
- Anonymous, password-less profiles shared by every device and network. Three independent lists per
  profile: Favoritos, Vistos (stored as `downloaded`, a manual mark, unrelated to TorrServer), Lista de deseos.
- The selected profile is remembered per backend in `localStorage['tv-center-profile:' + apiBase]`;
  on load it is reselected if it still exists, otherwise the first profile.
- The profile panel shows the first 8 ID characters for each alias. Mi lista opens Favoritos.
- `titles` loads IMDb favorites independently from legacy `lists`. `favoriteItems` merges them for display/counts,
  preferring snapshots and deduplicating known IMDb identities while retaining unmatched releases. Catalog
  + Mi lista does not require sources or episodes; it uses bodyless PUT/DELETE on `/profiles/:id/titles/:imdb`.
  New title cards reopen their snapshot if detail loading fails. Known legacy favorites open the title drawer
  on supported APIs, falling back to their torrent dialog if details fail. Older APIs retain legacy lists,
  disable title saving and offer Reintentar Mi lista. Undo restores removed title/release memberships via
  their separate routes; partial failures are retryable. Profile versions guard late loads/mutations/Undo.
  `favorites-check.cjs` runs disposable real-API browser QA without production access.
- `#view` shows a list instead of the catalog; list options are disabled until `lists` loads and show counts.
- Without `API_BASE` the status reads `Listas no disponibles…` and the catalog still works.
- Library: saving a release stores the torrent plus its resolved poster, clean name and year, size, the source
  and language it was found with, and the save date. List cards show the saved poster and name without
  resolving them again.
- Watch progress is saved per profile and TorrServer file while playing from Descargas (needs a selected
  profile). Cards (catalog and lists) show a red bar with the latest file's progress ("Visto N%", full when
  finished); DownloadDialog file buttons show "Visto N%" / "Visto". Opening an unfinished file resumes 5 s
  before the saved position.
- Continuar viendo (`#continue`, above the filters): only in the catalog view with a profile and no search query.
  Up to 6 unfinished entries or next-episode/manual follow-ups, newest first. Title/poster come from a saved
  source, else the file name. `parseReleaseName` recognizes the episode in its path. OK on unfinished progress
  re-adds the source and resumes the same file 5 s earlier. With a saved IMDb identity, metadata restores the
  player's series context, even when it arrives after playback starts; resume does not wait for it.
  The latest finished episode of a torrent offers only a catalog-confirmed successor, including season transitions.
  Its action reuses source ranking and exact-file selection. Known final episodes disappear from the row without
  deleting progress. Missing metadata offers Ver episodios (IMDb title drawer) or Ver archivos (manual picker
  without IMDb), never E+1. `continueMetadata` in App caches these lookups in memory; `seriesContext` in media.js
  checks the saved IMDb identity and matching catalog episode. No title identity is inferred from a hash.
  Options open `#hpanel`: Ver ficha opens the title drawer when IMDb is known, else TorrentDialog. Quitar uses
  existing progress DELETE routes; finished follow-ups remove all finished entries of the same hash, without undo.
  A finished episode never marks the whole torrent as Visto (movies still do).

Implementation details:
- `api(path, method, body)`: JSON fetch with `cache: 'no-store'`; throws `Error(data.error)`; network
  errors become `No se pudo conectar al servicio de usuarios…`. A 401 (packaged app behind the public Basic-auth
  entry) dispatches `tv-center-login`, which opens `LoginDialog` (`#ldlg`); it saves the header with `saveLogin`
  (`src/media.js`), checks `/api/languages` and reloads. `authFor` adds it to API and TorrServer requests only for
  the configured `apiBase` origin.
- `selectProfile` bumps `profileReq` so late responses for another profile are ignored.
- `toggleList(name)` compares hashes in lowercase; when adding it first builds the entry with
  `libraryItem(item, { source, lang, wiki })` (existing fields win, so re-saving a list item keeps its source;
  `posterFor` returns `item.poster` directly when present). Then it sends `PUT` (whole entry) or `DELETE`
  `/api/profiles/:id/lists/:name/:hash`, then updates `lists` locally (new items first). `listLock` +
  `listBusy` disable the buttons during a request.
- `progress` state (newest first) loads with the profile (`GET …/progress`, errors ignored for older Workers) and
  is reset when the profile changes. `progressOf(hash, file?)` = latest entry. `saveProgress(target, position,
  duration)` updates the state optimistically and `PUT`s in the background (errors ignored); nothing is saved
  without a profile.
- `ProfileDialog` → `POST /api/profiles { name }` (max 40), then `loadProfiles(newId)`.
  If profile loading fails, `#pnew` turns into "Reintentar usuarios".

## Custom sources
Files: `components/SourcesDialog.jsx` (`#sdlg`), `searchCustom` + `field` in `src/catalog.js`, `sources` state in
`app.jsx`. Backend side: `backend/AGENTS.md` → Sources. Tests: `catalog.test.mjs`.
- A global list in D1, shared by all users; the three built-in sources are fixed in code.
- Config: HTTPS URL template with `{q}` (replaced with the encoded term), `results` dot path to the array
  (empty = the response is the array), dot paths for `hash`, `title`, `seeds` and optional `size` (bytes).
- Responses are untrusted: only 40-hex infohashes and non-empty string names are kept, seeds are clamped to
  integers ≥ 0, names are rendered as text, and the magnet is always built with `magnetFor`.
- Filtering is the same as YourBittorrent/torrents-csv (name markers). The source must allow CORS.
- Editing is delete + re-add. Deleting the selected source switches `source` back to `rarbg`.

## Downloads (TorrServer)
Files: `src/torrserver.js`, `components/Downloads.jsx` (`Downloads`, `DownloadDialog`), `onDownload` in `app.jsx`.
Infra side: `infra/AGENTS.md`. Tests: `torrserver.test.mjs`.

Business rules:
- "Reproducir" in `TorrentDialog` uses the existing autoplay pipeline, requiring
  a single video or the episode parsed from the release name; multiple unknown
  videos keep the file picker. Download cards use the single-video shortcut too.
- "Descargar" in `TorrentDialog` sends the magnet to TorrServer, then switches to `view = 'downloads'` and
  opens that download. No profile or Worker is needed; downloads belong to the TorrServer, not to a profile.
- `Ver → Descargas` lists the server's torrents (including earlier visits) every 5 s; a card opens
  `DownloadDialog`, which polls `stat` every 5 s, lists video files and plays one in `PlayerDialog`.
- TorrServer keeps entries and a streaming cache, not complete videos; cache bytes are not progress.
- Defaults come from `config/rpi.js` (`/torrent`), `config/remote.js` (empty) or `config/tv.js`
  (absolute Pi proxy URL). GitHub Pages needs HTTPS with CORS. Stored in `localStorage['tv-center-torrserver']`.

Implementation details:
- `torrServerUrl(value, pageUrl)`: `mediaUrl` rules plus no credentials, query or hash; strips the trailing slash.
- `torrRequest(base, action, item)`:
  - `add`: `POST /torrents { action, link: magnet, title, save_to_db: true }`; requires a `btih` magnet.
  - `list`: `POST /torrents { action: 'list' }` → array (`null` → `[]`).
  - `stat`: `GET /stream?link=<hash>&stat` → torrent with `file_stats`.
  - `rem`: `POST /torrents { action: 'rem', hash }`; empty response.
  - Timeouts: 15 s, 90 s for `stat`. Every returned hash must be 40-hex. Errors are Spanish messages.
- `DownloadDialog` props add `progress(fileId)` and call `onPlay(url, file)` so App knows the file being played.
- `videoFiles(torrent)`: `file_stats` with integer `id ≥ 1` and a video extension. `torrentStream(base, hash, id)`
  → `/stream?link=<hash>&index=<id>&play` (`id` is TorrServer's 1-based file id, not the list position).
- `downloadStatus` maps `stat` 0-5 to Spanish states plus cache size and speed.
- Removing a download remounts `Downloads` (`key={removed}`) to refresh immediately.

## Player
Files: `src/media.js` (`mediaUrl`), `components/PlayerDialog.jsx` (`#vdlg`),
`components/SubtitleControls.jsx`, `components/AudioControls.jsx`, `src/torrserver.js`. Tests: `player.test.mjs`, `torrserver.test.mjs`.
- "Reproducir desde URL o magnet" (`#vopen`) or `?play=<url>` opens the player; DownloadDialog also opens it with a stream URL.
- Only explicit form submission can add a magnet. `torrRequest(server, 'add', ...)` validates the BTIH,
  then `onDownload` opens the existing download file picker. Closing the player ignores late responses.
- Props: `initialUrl`, `start` (resume seconds, applied on `loadedmetadata`), `onProgress(position, duration)`,
  optional `subtitles: { base, hash, file }` supplied only when playing a file from Descargas.
  `direct` is true for tracked files: start fullscreen and omit URL editing in fullscreen and compact views.
  Back restores compact playback before closing. Manual URL/magnet entry and `?play=` keep the existing form.
  App passes `player.target = { hash, file, path }` only for DownloadDialog plays; `?play=` and typed URLs
  are not tracked, and typing another URL in the dialog stops tracking.
- Progress reports: on pause, on end, on close (before the source is cleared), on switching URL and every 15 s
  of `timeupdate` (redesign phase 5). The 15 s timer starts when playback starts, so position 0 is never saved before the resume seek.
- Series started from TitleDrawer carry their catalog episodes and chosen language/quality in memory through
  DownloadDialog. After `ended`, `#vnext` offers the next catalog episode, including season boundaries, with
  focus on that action; it never autoplays. Missing sources retain the player and a retryable explanation.
  Closing ignores late preparation responses. A manual file mismatch discards this context. Home resume
  reconstructs it from a saved IMDb identity; direct torrent/URL entry does not. Player instances are keyed by
  URL to reset per-file state. Home next-source preparation also ignores superseded clicks, profile changes
  and navigation away from the original catalog view.
- `mediaUrl`: HTTP/HTTPS only (no magnet, data or script URLs); relative URLs resolve against the page
  (e.g. `/media/x.mp4` on the Pi); an HTTPS page rejects HTTP media.
- `PlayerDialog` sets `video.src`, calls `play()` and shows Spanish errors (autoplay blocked, format not
  supported). On close it pauses, removes `src` and calls `load()` to end the HTTP connection.
  Waiting for data shows an explicit status; waiting/failure keeps controls visible. A media/play failure
  focuses `#vretry`, which reloads the same stream and resumes its position (including pending seeks),
  retaining tracking, subtitles and series context. Manual URL retry ignores unsent input; submitting
  a different URL starts at zero and remains untracked. Network/format/autoplay errors have distinct
  messages. Late metadata/play rejections after close are ignored. No automatic retry or source switch.
  `entry-check.cjs` and `series-check.cjs` simulate these flows, including HLS-to-direct fallback.
- Layout: video, then `#vcontrols` = `#vstatus`, one bar `#vbar` (pause, ±10 s, restart, contextual Reintentar/Siguiente | VLC,
  `#vtracks`, `#vfullscreen`) and the audio/subtitle options, closed until `#vtracks` "Audio y subtítulos" (`aria-expanded`) opens them.
  Closed means `.tracks-closed` CSS only: both components stay mounted, and warnings or progress of a chosen track stay visible;
  informative notes use `.track-note` and hide with the panel. New occasional options go in the panel, not in the bar.
  Spacing uses margins (the TV's Chromium has no flex gap). `#vclose` is the form's top-right button.
- `#vfullscreen` expands the player to the app viewport with controls/subtitles overlaid; Back first
  restores the compact view (an open subtitle selector keeps priority). No native Fullscreen API required.
  `#vrestart` seeks to zero, cancels any pending resume seek, reports progress and resumes playback;
  the same button remains available in compact and fullscreen views.
  Fullscreen controls hide after 4 s while playing, remain visible when paused and reappear on
  keyboard/remote or pointer activity. The first ordinary key/click only reveals them; Back and
  Play/Pause retain their actions. Open selectors prevent hiding; focus returns to Pause on reveal.
  TV uses app playback buttons, initially focusing `#vpause`; native video controls remain on desktop
  only in compact view.
- Remembered choices: `settings` (progress entry, every device of the profile) restores the file's last subtitle, timing and audio track
  on resume, silently and only if the viewer has not chosen first. SubDL choices repeat the search; one that is gone leaves subtitles off.
  `choose` only updates a ref: the next progress report (≤ 15 s, pause, close) saves it. A probed source opened from the drawer
  uses the drawer's audio; `savedTrack` applies without a probe. Another episode or release starts with its own settings.
- Audio conversion (outside the TV): a TorrServer file (`subtitles` prop present) plays the server's GStreamer HLS
  (`hlsStream(base, hash, file, audio)` → `<base>/gst/<hash>/master.m3u8?index=<file>[&audio=<n>]`, video copied, audio as AAC)
  when `convertsAudio(base)` is true: not `html.tv`, `canPlayType('application/vnd.apple.mpegurl')` and `gstReady(base)`
  (`GET <base>/gst/echo` → `gstreamer.works`, once per base, failures = false). `audio` is the 0-based probed track of the
  drawer's audio key (`audioTrack(item, key)` in `releases.js`, `#lang` from TorrentDialog, 0 when unknown or resumed from
  Continuar viendo). An HLS error falls back once to the direct stream. Progress, resume, external subtitles and the VLC
  button keep using the direct stream's identity. The TV keeps direct playback (it decodes Dolby and skips DTS/TrueHD tracks).
- `AudioControls` (`#vaudio`) uses the shared `Select` (TV modal included). Direct playback lists the live
  `video.audioTracks`, follows metadata/add/remove/change events and enables only the selected track without
  reloading. Unsupported devices get a disabled selector and a Spanish explanation. HLS lists the source's
  existing `probe.audio` in stream order (passed by App); switching reloads HLS with `audio=<index>` while
  preserving position, pause and progress identity. Without a source probe only native tracks can be listed;
  downloads/resume/typed URLs do not invent tracks. HLS failure restores direct playback and native options.
  Direct playback starts on the drawer's probed track (`probed` + `selected`) once the device lists its tracks (`deviceTrack`:
  same position when the counts match, all or only the decodable ones, else first of its language; the Q70A drops undecodable
  tracks and reports `es` for `spa`); failing that it says another track plays. Continuar viendo has no
  probe, so it starts on the default track. The selector remains available in fullscreen and follows its control visibility. The choice is remembered per file.
  Optional browser check: `node audio-check.cjs /path/to/playwright-core` (mock tracks/streams, no audio decoding).
- Direct playback: the browser must support the container and codecs. On Android (not TV) `#vvlc` "Abrir en VLC" pauses and
  opens the same stream through an `intent:` URL (`vlcIntent` in `src/media.js`): phone/tablet browsers play Dolby/DTS audio silent.
  Behind the public Basic-auth host VLC asks for the credentials itself.
- External subtitles (phase 1): `SubtitleControls` lists `GET <base>/subs/<hash>/<file>` and fetches only the
  selected track with `?track=<index>&format=vtt&encoding=utf8`. File and track IDs are TorrServer's returned
  1-based indexes, never array positions. Upstream `url` fields are ignored. Invalid/duplicate tracks are dropped.
  A subtitle must have a WebVTT header and at most 2 Mi characters. Fetches time out after 70 s (including
  reading the body); listing uses 15 s. Empty lists and errors do not interrupt video playback; Actualizar
  subtítulos retries the list. An old server's 404 is a subtitle error, not a video error.
- SubDL: `SubtitleControls` also accepts `title: { imdb, path }` from PlayerDialog's `subtitleTitle`.
  With an API and known IMDb/file, Buscar en SubDL explicitly searches the chosen
  language (Spanish default, plus English/French/German/Italian). External results
  share the existing selector and download only on selection through `/api/subtitles`.
  They are approximate release matches, never claimed synchronized. Language/file
  changes and close ignore late requests and clean up tracks. No key leaves local
  torrent subtitles available and displays the server's configuration message.
  A Spanish, non-forced companion (`spanishSubtitle` in `releases.js`) goes first and hides the search, unless it fails to load.
  Results with `translated: true` are listed as `Castellano (traducido del inglés|ruso)`. Selecting one shows the
  text at once (the original where still untranslated), polls every 10 s with the current position (`at`) and swaps the track
  when the text changes; progress and the daily-cap message go to `#substatus`. Failures retry after 30 s, three in a row stop. Closing or changing selection stops polling.
  With a subtitle selected, `#subtitle-sync` moves it in 0.5 s and 5 s steps (+ = shown later) by shifting the loaded cues;
  the adjustment survives translation updates, resets with the selection.
  Optional mocked browser check: `node subtitle-check.cjs /path/to/playwright-core`.
- Subtitles default to Desactivados. The selected UTF-8 WebVTT is attached as a Blob-backed `<track>` so
  cross-origin subtitle fetching uses CORS independently of the video's own request. Selection/off never
  changes the video source or position. Late responses are ignored; tracks and object URLs are removed on
  deselection, refresh, close or changing the typed video URL. The choice is remembered per file.
- Phase 1 handles companion SRT/ASS/SSA/VTT files converted by TorrServer, not embedded MKV tracks or
  embedded audio discovery on devices without `audioTracks`. Nginx must expose the scoped subtitle route (`infra/AGENTS.md`); static hosting still works
  with an HTTPS/CORS TorrServer. Rollout and later audio gates are recorded in `infra/ADR.md`.

## Remote navigation and dialogs

- `Select` keeps native controls outside TV. On TV it opens portalled `#selectdlg`
  above other dialogs: arrows preview enabled options, OK confirms, Back/Cancelar
  discard and restore focus. Subtitles use the same component. Desktop type
  controls live in the header; the repeated type chips remain phone-only.
- Packaged Tizen root Back opens `#xdlg` (ExitDialog), initially focused on
  `#xstay`; Back cancels and only Salir calls the existing Tizen hide action.
  `start.js` delegates Back to App to avoid closing two interaction layers.
- Editable fields use `Input`: TV navigation is read-only until click/OK or physical typing;
  Back leaves editing without clearing text. Blur restores navigation mode.
  `validateInputs` checks required locked fields before form submission. Desktop/touch stay native.
  Handled input events must not reach root Back or dialog navigation.

Files: `src/remote.js` (`remoteKey`), `src/dialog.js` (`useDialogFocus`), key handler in `app.jsx`. Tests: `player.test.mjs`.
- TV (`html.tv`): `remoteKey` uses rendered control rectangles. Left/Right stays in the same row;
  Up/Down enters the nearest row and chooses the control closest to the current horizontal center.
  Edges stop without wrapping. This connects the header, Continuar viendo, Destacados, filters, catalog, Cargar más and
  download configuration in their visual order, including incomplete card rows and retry/empty actions.
  Hidden, disabled and non-focusable loading placeholders are skipped.
- Card options: ArrowRight enters the card's enabled `.card-options`; ArrowLeft returns to the card;
  other arrows navigate from the card. Enter opens the focused card.
- Desktop retains the existing grid column navigation, Search Down shortcut and cycling header controls. Card sections
  top to bottom are `#continue`, `#featured` (one row) and `#grid`; Up/Down past a section enters the next one, Down past
  the last grid row reaches `#more`, Up from `#more` returns to the last card.
  Native selectors keep their platform keys. Text inputs keep Left/Right while editing.
  Body focus recovers to Search on an arrow/Enter; TV initial focus is Search. Key-code-only remotes work.
- Dialogs: Escape or Back (`keyCode 10009`) closes the topmost one, checked in order `#selectdlg`, `#ldlg`, `#xdlg`, `#vdlg`, `#pdlg`, `#sdlg`, `#tdlg`, `#mdlg`, `#fsheet`, `#hpanel`.
  Inside, TV arrows follow the same spatial rules within the topmost dialog. Tab (all platforms) and
  desktop arrows cycle `button:not(:disabled), input, select:not(:disabled), a[href], video` with wraparound;
  Left/Right stay native in editable inputs. Native selectors keep their platform
  keys; TV selectors are buttons until opened and their modal handles preview/commit.
  A focused `<video>` keeps native keys except
  Tab/Up/Down, which leave it. `MediaPlayPause`/10252 activates `#vpause`.
- `TorrentDialog` and `DownloadDialog` share id `#tdlg` (never open together).
- Dialogs render as `<section id=… className="open" role="dialog" aria-modal="true">`.
  | Dialog | Id | Initial focus | Focus returns to |
  |---|---|---|---|
  | HeaderPanel | `#hpanel` | `#view` or first profile button | previous, else `#settings` or `#profile` |
  | TorrentDialog | `#tdlg` | `#tplay` (or `#tinspect` while preparing) | previous element, else `.card, #q` |
  | DownloadDialog | `#tdlg` | `#dclose` | previous, else `.card, #settings` |
  | PlayerDialog | `#vdlg` | `#vpause` on TV / `#player` elsewhere with a URL, else `#vurl` | previous, else `#vopen` |
  | TitleDrawer | `#mdlg` | `#mclose` | previous, else `.card, #q` |
  | ProfileDialog | `#pdlg` | `#pname` | previous, else `#pnew` |
  | FilterSheet (phones) | `#fsheet` | `#fapply` | previous, else `.filters-button` |
  | SourcesDialog | `#sdlg` | `#sname` | previous, else `#sopen` |
- A new dialog needs: its own id, `useDialogFocus(initial, fallback)`, its id in `remoteKey`'s selector and a
  close branch in App's key handler. New clickable cards need class `card` and `tabIndex={0}`.

## Layout and styles
File: `src/styles.css` (imports `src/styles/tokens.css` and `fonts.css`, bundled to `assets/app.css`).
- Dark, Netflix-like theme; Spanish UI.
- Breakpoints (redesign phase 7): desktop ≥ 1024 px, tablet 768–1023 px, phone < 768 px. The TV is desktop width.
- `#grid.container` uses auto-fill with a 176px minimum; phones use 3 fixed columns and show only the rating badge.
  Downloads retain separate text cards. Remote navigation reads the columns from `#grid`.
- Header is sticky by default (focused cards scroll into view below it). Tablet:
  section labels stay visible in a second header row and filter selects
  take their own line.
- Phone: logo + settings + avatar, full-width search; type chips + "Filtros · N" (`FilterSheet`, `#fsheet`: genres,
  language, quality, order; Aplicar/Limpiar; defaults are not counted). `BottomNav` (`#bottom-nav`, 72 px + safe area,
  phones only) has Inicio, Mi lista, Descargas (TorrServer view) and Abrir URL; the body gets matching bottom padding.
  Continuar viendo becomes a 220 px scroll-snap carousel. Touch targets are ≥ 44 px; `(hover: none)` hides the
  poster play overlay. `index.html` uses `viewport-fit=cover` for `env(safe-area-inset-bottom)`.
- `.tv …` rules (class on `<html>`): bigger fonts and padding, strong blue/red focus ring on cards.
- Check 390, 768, 1366 and 1920 px (with a TV UA) after UI changes.

## IMDb media catalog
- Default source `imdb`: GET `/api/media?page=N` (`mediaPath(type, query, page)` in `src/media.js`) with optional
  `type=movie|series` and `name` (English, original or Spanish title, up to 200 characters); 60 titles per page by TMDB
  popularity, `next` drives "Cargar más" (`#more`, last item of `#grid`; stays enabled while loading so it keeps the focus;
  appends deduplicated titles and then focuses the first new card). Cards represent titles (IMDb IDs), not torrents.
  Item fields: root `AGENTS.md` → Media item. Cards show `titleEs || title`.
- Destacados (`components/Featured.jsx`, `#featured`): first 20 of `GET /api/media/featured` (`featuredPath(type)`) for
  the current type; only in the catalog view, IMDb source and no search; errors hide the row.
- Default "Orden" is Populares (API order); Mejor valoradas / Más recientes / A–Z and genres act on the loaded pages.
  Catalog and phone filter sheet explain that scope. Cargar más remains available when the loaded page has no
  visible matches. After paging, focus uses the IDs of newly visible titles, respecting genre filters and sorting;
  if the final page still has no match, focus returns to Limpiar filtros.
  Genre chips come from the API's Spanish names (`apiGenres` in `filters.js` maps them to `genero=` keys); Cinemeta is
  only asked for legacy titles without `genres`.
- `TitleCard` renders trusted type and backend artwork without client metadata queries.
  `TitleDrawer` (`#mdlg`, redesign phase 6) is a 680 px right drawer (760 px on TV, full width on phones): `GET /api/media/:imdb`
  (Spanish title with the English one below, Spanish overview, genres, backdrop, OMDb Clasificación / Rotten Tomatoes /
  Metacritic / Dirección / Reparto / Premios); Cinemeta typed metadata for runtime, series episodes and as fallback
  (background, synopsis, genres); `/api/media/:imdb/torrents` with skeleton, error + Reintentar and empty states.
  Rating and genres stay visible; extra metadata is in a native "Información del título" disclosure.
  Drawer spacing uses margins rather than flex gap for Chrome 55. Episodes have separate number/name columns.
  `seriesEpisodes` / `seriesStart` / `nextEpisode` in `media.js` use ordered positive catalog episodes, excluding
  specials and dated future releases. The drawer initially offers Empezar, Continuar or Volver a empezar from
  existing title progress; explicit episode choices take priority. Changing season selects its first episode.
  Reopening a series resumes the same eligible source when available; switching releases does not transfer position.
  Torrent list/download routes still receive infohash items; title favorites use the separate IMDb route.
- Attribution (`components/Credits.jsx`, catalog footer with the IMDb source): official TMDB logo (inline SVG) plus the
  required TMDB notice, IMDb and OMDb credit. Keep it when touching the footer (TMDB/OMDb terms).
- Route: opening pushes `?titulo=<imdb>` (state `{ drawer: true }`); ✕/Escape/backdrop go back, Back closes it; a shared
  link loads the title from the loaded page or `GET /api/media/:imdb`. Focus: `#mclose` on open, the card on close.
  The page scroll is locked while open. `openDownload` closes the drawer and replaces the URL.
- Sources: `src/releases.js` owns `parseReleaseName`, language evidence, `evaluateSource` (re-exported by filters.js) and
  `languageTier(evaluation, key)`: 3 = the first probed audio track is the language (plays by default), 2 = declared by the
  name or a file path, 1 = only a secondary probed track has it (switchable only when the device or HLS exposes selection), 0 = none. Untagged
  tracks prove nothing; a fully tagged probe without the language makes the source incompatible. Track titles give the
  Spanish variant ("Castellano", "ES" / "Latin American", "LA"); one untitled Spanish track takes the name's variant.
  Keys: language names, `Latino`, `vose`, `all`.
- Drawer (streaming-platform model): `rankSources(…, { lang: 'all', quality: '' }).rows` (episode rules applied) →
  `audioOptions(rows)` (each audio language once: Español, Español (Latinoamérica), VOSE, Inglés, …; ✓ when a probe proves it)
  → `sortSources(rows, key, minSeeds, switchable)`, the one order of Reproducir and the full list: `languageLevel` (5 verified
  audio, 4 declared by the name, 3 other audio with subtitles in the language, 2 secondary track, 1 unknown, 0 another language;
  `switchable`, i.e. HLS or the TV's `switchesAudio()`, lifts secondary tracks to 5), explicit Spain, enough seeds (≥ 20 and ≥ 2 per GB; packs only ≥ 20),
  quality (4K, 1080p, 720p, SD, unknown, Cine), seeds. `Cine` = CAM/TS/telecine names (`parseReleaseName`).
  `bestSource(rows, key, quality, minSeeds, switchable)` is the first with level ≥ 2, else null. The main **Reproducir** plays it directly; a summary line says the language, quality and a short note
  (audio comprobado / según el nombre del archivo / otro audio con subtítulos / pista secundaria / pocas seeds / pocas seeds para su tamaño). Audio (`#maudio`) and Calidad (`#mquality`)
  use `Select` (TV modal `#selectdlg`); the audio default is the `#lang` filter. Resuming an unfinished episode prefers
  its original source when it still satisfies language, quality and device checks. "Audio disponible" lists the options; all
  sources stay in a closed "Ver todas las fuentes" list. A single untagged probed track whose name shows no dubbing reads
  "V.O. probable" (`likelyOriginal`): a label only, never language evidence. Series without an episode have
  no options. Aggregate title badges never combine releases.
- Device playability: before ranking, the drawer drops sources whose default (first) audio track the device cannot decode
  (`audioPlayable(item, canPlay)` in `releases.js`: probe `codec`, else DTS/TrueHD declared by the name; `canPlayType('')`
  means no; unknown codecs are kept) or whose video, declared by the name, it cannot decode (`videoPlayable`: HEVC, Main10
  when 10-bit/HDR, and AV1), and says "N fuentes ocultas: formato no compatible con este dispositivo". On the TV (`switchesAudio()` in
  `media.js`) a probed source stays when any track is decodable, and `rankSources` `canPlay` drops the tracks that are not from its
  languages; `audioTrack(item, key, canPlay)` starts on a decodable one. The audio check is
  skipped when `convertsAudio(server)` (the drawer's `server` prop) is true; the video check never is (HLS copies video).
- Play/download: Reproducir, a row's play button and TorrentDialog start without a confirmation step; TorrentDialog shows
  "Audio: … · Subtítulos: …" (✓ for probed tracks) and, with a language filter, one plain reason line. Resuming an existing
  file retains file/position.
  `pickVideo` only selects a unique movie or unique exact episode, never largest.
- Explicit metadata inspection uses `inspectMetadata(base,item,signal)` with stat
  magnet only, validated matching hash and files, ten-minute successful memory
  cache and shared pending queries. Closing cancels the waiter; errors retry.
  No add/save/preload/play/rem during inspection. MatriX.152 zero-piece gate and
  positive playback control passed (ADR); real TV acceptance remains pending.
- + Mi lista toggles the title independently of releases. Marcar como visto still toggles a saved release
  with this IMDb id, else the recommendation. Stored releases are merged/deduplicated into the drawer's
  sources so saved magnets remain usable if the live index fails or omits them.
  Episode states (✓ Visto / N %) come from progress on this title's torrents (sources or saved entries) by SxxEyy.
- `#mdlg` uses `useDialogFocus('#mclose', '.card, #q')`, participates in `remoteKey` and App's close mapping (`closeMedia`).
- Typing a search returns to the catalog. Escape clears it. The seed threshold applies to direct sources and to the
  drawer's source list. VOSE is a local release marker, never a RarBg language.
- `src/filters.js` handles web query parameters, genres and sorting on the loaded page.
  IMDb uses a typed Cinemeta lookup per title. Direct sources share the card metadata cache.
  Missing metadata never blocks unfiltered results.
- If media list loading fails, switch to RarBg so static torrent browsing remains available.
- Catalog data (~69k titles, refreshed daily on the Pi): `backend/CATALOG-SYNC-PLAN.md`. Limit: order/genre filters
  are client-side over the loaded pages.

## UX controls

- Familiar playback and close actions use icons with Spanish accessible names.
  Close buttons sit at the top right with at least 44 px targets; Cancelar and
  consequential actions keep visible text. SVGs reuse the existing icons export
  in AppHeader. URL opening uses the link symbol, distinct from playback.
- Player pause/continue icon follows native media events; seek keeps a visible
  10 s label. A supplied URL initially focuses the player, never the URL input.
- Optional browser regression check: see UX-PLAN.md and ux-check.cjs.

## Pi migration platform defaults

`remote.js` has empty API/TorrServer bases: Pages starts with direct RarBg and
uses bundled languages, without shared profile/custom-source/IMDb API requests.
`rpi.js` uses its same origin for the local API; `tv.js` uses the Pi LAN API.
Keep all localStorage key names. A changed TV API base may require reselecting
a profile; the stored server preference retains priority. API/data cutover
is separate from the frontend build and must preserve profile IDs.
