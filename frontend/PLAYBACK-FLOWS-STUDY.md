# Playback flows: TV Center, Netflix and Disney+

Date: 2026-12-22. Status: analysis and recommendations; no implementation approved
or performed by this document.

## Scope and evidence

Document the current paths to watching a movie or series, compare their interaction
model with Netflix and Disney+, and identify the changes with the greatest effect
on everyday TV use.

TV Center findings come from the current frontend code and project contracts.
Netflix and Disney+ references are official help pages consulted on 2026-12-21.
Their layouts and feature availability vary by country, device and subscription.
This is a code-based flow study, not a usability test or a playback benchmark.

No application files, API contracts, stored data or generated assets change as
part of this study. Recommendations below need their own implementation scope
and verification before development.

## Main finding

TV Center already provides title details, seasons, episodes, automatic source
selection, watch progress and playback controls. A movie can reach playback with
few decisions. Series continuity still requires repeated intervention.

The main gap is how titles connect to playable versions and saved progress.
The IMDb catalog presents a movie or series, while lists and progress retain a
specific torrent and file. Changing versions can therefore lose the apparent
continuity of the same content.

## Current entry points

| Entry | Path to playback | Main friction or condition |
| --- | --- | --- |
| IMDb movie or Featured | Title → detail drawer → Reproducir → prepare source → player | A catalog entry does not guarantee a playable source. |
| IMDb series | Title → season → select episode → Reproducir → prepare source → player | Selecting an episode does not play it; the primary button is a separate action. |
| Direct torrent search | Specific release → source dialog → Reproducir → player or file picker | Users choose a release; the same title can appear several times. |
| Mi lista, Vistos or wishlist | Saved release → source dialog → Reproducir | Reopens the saved torrent rather than the title drawer. |
| Continuar viendo | Unfinished entry → re-add source if necessary → player | Resumes the same torrent/file five seconds before the saved position. Requires a profile. |
| Siguiente episode card | Suggested episode → source dialog → Reproducir → matching file or file picker | Needs another confirmation and does not establish a continuous playback queue. |
| Descargas | Server torrent → automatic playback for one unambiguous movie, otherwise file picker | Exposes file paths, cache and server status. |
| URL or magnet | Open URL → enter link → player or torrent file picker | Direct URLs and `?play=` do not record profile progress; files played through the download flow can. |

### Title drawer and source selection

The title drawer groups audio languages, offers automatic or explicit quality,
and recommends a release using language evidence, seeds and quality. Automatic
quality prefers 1080p among otherwise equally ranked candidates; this selects a
release and is not adaptive bitrate playback.

It filters formats the device reports it cannot play. Language information can
come from a release name or verified tracks, with different evidence levels.
Unknown information is not equivalent to verified compatibility.

Playback adds the source to TorrServer and requests its files. The app selects a
unique movie file or a unique exact episode. Ambiguous files keep the manual
picker. The user does not always have to choose a torrent or file manually.

For series, the main recommendation requires an episode selection. Season and
episode information depends on external metadata. A season pack needs evidence
that it contains the selected episode before it can become the recommendation;
explicit metadata inspection is available through source options.

### Progress and return visits

- Progress belongs to a profile, torrent hash and TorrServer file ID.
- Playback reports progress periodically and on pause, end and close. Background
  save failures are ignored, so local progress does not prove cross-device persistence.
- A file is considered finished at 90% of its duration.
- Completing a recognized episode does not mark its entire torrent as watched.
- Continuar viendo displays up to six entries. It is not consolidated by IMDb
  title, and multiple unfinished files can produce multiple cards.
- The next-episode suggestion increments the episode number in the same season.
  It does not check season boundaries, series completion or actual availability.
- Audio and subtitle choices are not persisted as playback preferences.

### Platform differences

| Environment | Available experience |
| --- | --- |
| Raspberry Pi / configured Tizen app | IMDb catalog, API-backed profiles/lists/progress and configured TorrServer streaming. |
| GitHub Pages | Direct torrent browsing by default; no configured API for IMDb, profiles, lists or progress. Torrent playback requires a suitable configured TorrServer. |

The public static site cannot be used as evidence that the full Pi/Tizen flow
behaves the same way.

## Comparison with Netflix and Disney+

| User task | TV Center | Reference experience |
| --- | --- | --- |
| Find something to watch | Featured, catalog and filters; alternative searches by torrent source. | Netflix and Disney+ organize discovery around titles, collections and personalized recommendations. [1][2] |
| Start a movie | The app picks a release when it has enough evidence; ambiguity can expose source/file selection. | Technical release selection is handled by the service rather than offered as a torrent decision. |
| Resume watching | Strongest path is the same saved torrent/file through Continuar viendo. | Disney+ presents continuation of movies, episodes and seasons from its home collection. [3] |
| Watch another episode | Leave the player and use a suggestion or select another episode. | Netflix provides configurable next-episode autoplay; Disney+ exposes autoplay in profile settings. [4][5] |
| Set audio and subtitles | Available controls depend on tracks, server and device support; choices are not remembered. | Both services document playback language selection and saved preferences, subject to availability and profile exceptions. [6][7] |
| Save for later | A saved entry retains a particular torrent; adding from the title drawer requires an eligible release. | Disney+ Watchlist saves movies and series per profile. [8] |
| Use downloads | TorrServer retains sources and a streaming cache, not a permanent offline video copy. | Netflix documents downloaded episodes for offline viewing on supported devices. [9] |

## Findings and recommended order

### 1. Complete the series playback loop

Current behavior: opening a normal series drawer does not select the pending
episode from progress. Selecting an episode and playing it are separate actions.
At the end, the player only reports progress and stays stopped. The home
suggestion then opens the source dialog before playback can begin.

Recommended outcome: a series offers a clear primary action such as
`Continuar T2 · E5` or `Empezar T1 · E1`; episode actions can start playback
directly; the player offers the next valid episode without requiring a trip home.
Autoplay should be an explicit product decision, not inferred from this study.

The next episode must follow actual series metadata and account for season
boundaries, missing sources and the end of the series. Preserve a clear fallback
when availability cannot be established.

### 2. Preserve continuity when a release changes

Current behavior: switching to another torrent of the same movie or episode does
not automatically recover its previous position. Episode markers in file names
also affect recognition.

Recommended outcome: users can recognize the same title/episode across versions
and resume consistently. This needs a separate design for identity, migration
and compatibility with installed clients; equivalent timestamps across different
edits must not be assumed.

### 3. Make saving a title independent of a playable release

Current behavior: the drawer cannot add a new favorite without a recommended
source. Lists save torrents, and reopening an entry leads to the source dialog.

Recommended outcome: save a movie or series for later even when no playable
source exists, and reopen its title context. Preserve existing saved magnets and
their ability to work when an index no longer returns them. This would cross the
current storage/API contract and needs separate planning.

### 4. Remove conflicting episode selection state

Current behavior: changing the visible season updates `season` without clearing
the previously selected `episode`. The main action can retain an episode from a
different season than the displayed list.

Recommended outcome: the displayed season, selected episode and primary playback
label always agree. This is a focused correctness fix independent of a larger
series redesign.

### 5. Retain playback preferences and simplify player entry

Current behavior: the player starts compact, includes a URL form even when opened
from a title, and does not persist audio/subtitle selections. Continuar viendo
does not carry the original audio choice.

Recommended outcome: normal title playback prioritizes the video and its
controls; manual URL entry stays available through its existing entry point.
Remember language preferences and apply them only when suitable tracks exist.
Device support, direct streams and HLS need explicit validation.

### 6. Explain readiness without requiring technical diagnosis

Current behavior: metadata, source evidence, peers, file discovery and codec
support can each block a title that is visible in the catalog. Some paths expose
seeds, cache bytes and file names as the recovery interface.

Recommended outcome: distinguish loading, unavailable content, ambiguous files
and playback failure, with a relevant recovery action at each stage. Keep source
inspection and manual selection available when automatic selection is uncertain.

## Code evidence

| Area | Current implementation |
| --- | --- |
| Entry points, saved lists and dialog wiring | [src/app.jsx](src/app.jsx) |
| Title actions, season/episode state and source presentation | [TitleDrawer.jsx](src/components/TitleDrawer.jsx) |
| Source details and explicit metadata inspection | [TorrentDialog.jsx](src/components/TorrentDialog.jsx) |
| Download status, automatic file selection and picker | [Downloads.jsx](src/components/Downloads.jsx) |
| Source ranking and audio options | [src/filters.js](src/filters.js), [src/releases.js](src/releases.js) |
| Exact file selection and TorrServer requests | [src/torrserver.js](src/torrserver.js) |
| Continue cards and next-episode arithmetic | `continueItems` in [src/catalog.js](src/catalog.js) |
| Playback controls and end behavior | [PlayerDialog.jsx](src/components/PlayerDialog.jsx) |

Some existing AGENTS descriptions differ from current code, especially the
next-episode shortcut. This study follows the implementation: the suggestion
opens a source dialog rather than starting the next episode immediately.

## Verification limits and follow-up

Reviewed code paths and official platform documentation. No code changes,
automated test runs, deployment, live source availability checks or real-device
playback were performed for this study. No click counts or startup times were
measured.

Before implementing a selected recommendation, define its file budget, storage
impact and acceptance checks. For series continuity, cover a new series, partial
episode, completed episode, season finale, final episode, missing source and a
change of release. Validate arrows, OK, Back and focus restoration on Tizen;
browser checks alone cannot establish real audio/video compatibility.

## References

1. [Netflix: searching and browsing](https://help.netflix.com/es-es/node/47765)
2. [Disney+: navigating the app](https://help.disneyplus.com/article/disneyplus-navigate-app)
3. [Disney+: Home menu and Continue Watching](https://help.disneyplus.com/article/disneyplus-home-menu)
4. [Netflix: next-episode autoplay](https://help.netflix.com/es-es/node/121518)
5. [Disney+: profile settings](https://help.disneyplus.com/en-GB/article/disneyplus-en-ps-profiles)
6. [Netflix: audio and subtitles](https://help.netflix.com/es-es/node/372)
7. [Disney+: audio and subtitle languages](https://help.disneyplus.com/article/disneyplus-video-language)
8. [Disney+: personalization and Watchlist](https://help.disneyplus.com/en-GB/article/disneyplus-en-tn-personalization)
9. [Netflix: Download Next Episode](https://help.netflix.com/es-es/node/101262)

## Local implementation: series entry and next episode

Status: implemented and verified; saved in a local commit, not deployed.

Context: the drawer kept an episode selected after switching its visible season,
and the player stopped at the end of each episode. Catalog metadata and existing
torrent/file progress are sufficient to improve these paths without a migration.

Objective: a new series offers its first catalog episode, an unfinished episode
can be resumed through the existing file progress, and a finished episode offers
the next catalog episode, including season transitions. A season change selects
its first available episode so the list and playback action agree.

Approach and budget (tier 1): `src/media.js`, `src/app.jsx`,
`src/components/{TitleDrawer,PlayerDialog}.jsx`, `player.test.mjs`, an optional
`series-check.cjs` browser check, `AGENTS.md`, this log, and rebuilt web assets.
No backend, schema, API payload, storage key, dependency or platform config changes.

Decisions:

- Next episode is an explicit action after `ended`, never autoplay. It uses
  ordered catalog episodes, skips specials and known future releases, and stops
  at the end of the available metadata. Metadata does not guarantee a source.
- Source ranking, language/quality eligibility, device checks and exact file
  selection reuse the existing functions. Missing sources leave the ended player
  open with an explanation and a retryable next action. Closing during preparation
  ignores late responses. A manual file mismatch discards the next-episode context.
- The drawer's language and quality carry over within consecutive playback.
  An unfinished episode prefers its existing eligible release to preserve file
  progress; choosing a different release does not transfer its position.
  Player track changes, subtitle preferences, cross-release progress, independent
  title saving and the existing Home next-card shortcut are deferred.
- All checks use mocked API, metadata, TorrServer and media events. Do not push,
  update the Pi, rebuild/install Tizen or contact production services for QA: the
  user may be watching. The previously installed TV app stays in use.

Verification: unit checks for episode order, future/special episodes, gaps, season
boundaries, completion and progress selection; browser checks at 390/768/1366/1920
pixels (TV UA at 1920), season selectors, focus, Enter/Back, resume, missing sources,
manual file mismatches and closing while the next source is being prepared.
Run the frontend suite and web build. Real decoding and TV acceptance are deferred
until deployment is explicitly authorized.

Results: 124 frontend tests passed and the web build passed. Browser checks passed
at all four widths, including fullscreen next-episode focus, a season transition,
the last known episode, same-file resume five seconds earlier (also when another
release ranks higher), missing sources, manual file mismatch and ignoring late
responses after closing. All service traffic and media events were simulated;
no production data, Pi services, published site or installed TV package changed.

## Local follow-up: Continue Watching

Status: implemented and verified; repository publication authorized. The preceding
block is commit `e4c1ba7`. Pi and installed Tizen deployment remain deferred.

Context: Home still invents E+1 for finished episodes and same-file resume does
not restore the catalog context needed by the player's next action.

Objective: Home uses the actual next catalog episode across season boundaries,
drops a completed entry when its catalog has no next episode, and restores the
series context when resuming an unfinished file. Missing metadata must not block
same-file resume or manufacture an episode number.

Approach and budget (tier 1): `src/app.jsx`, `src/{catalog,media}.js`,
`components/ContinueWatching.jsx`, `catalog.test.mjs`, `player.test.mjs`,
`series-check.cjs`, `AGENTS.md`, this log and rebuilt web assets. Reuse catalog
metadata caching, next-episode selection, source ranking and file progress.
No backend, schema, API payload, storage key, dependency or platform config changes.

Decisions: unavailable metadata offers title details when the saved source has
an IMDb identity, or the manual file picker otherwise. Resume remains immediate
and upgrades its player context when delayed metadata arrives. Next-source
preparation ignores superseded clicks, profile changes and a closed player.
Preferences use the saved source language when present, otherwise the current
filter; persistent preferences and cross-release positions remain deferred.

Verification: unit checks for finale transitions, last episodes, metadata failures,
legacy items without IMDb and unfinished movies; browser checks for Home resume,
delayed metadata, next actions, missing sources, manual fallback, removal, and
profile/cancellation races. All services are mocked. No push or live deployment.

Results: 126 frontend tests and the web build passed. The four-width series
regression and Home TV-browser checks passed, covering actual season transitions,
last episodes, metadata failure/late arrival, same-file resume, legacy manual
selection, missing sources, removal of a finished pack's progress, profile changes
and superseded playback preparation. Metadata continues loading for entries that
become visible after the first six finished series are removed. Tests isolate
browser storage and intercept every service request; no production data changed.

Publication scope: push both frontend blocks to `main` and verify GitHub Pages.
Do not pull on the Pi, rebuild/install Tizen or update backend services: the user
has not authorized interrupting their current use.

## Local follow-up: playback entry and catalog scope

Status: implemented and verified on `local/ux-player-catalog`, isolated from
uncommitted subtitle integration in the main checkout. No deployment authorized.

Context: normal file playback exposes URL editing and starts compact. Catalog
genre/order filters operate on loaded pages, and an empty filtered page hides the
only action that could load a matching title from the next page.

Objective: tracked file playback starts fullscreen with playback controls; Back
returns to a compact player without exposing URL editing, then closes it. Manual
URL/magnet entry remains available at its existing entry point. IMDb filters
explain their scope, and Cargar más remains reachable after an empty filtered page.

Approach/budget (tier 1): `src/app.jsx`, `components/{PlayerDialog,FilterBar,
FilterSheet}.jsx`, `src/styles.css`, `series-check.cjs`, a focused mocked browser
check, `AGENTS.md`, this log, and rebuilt web assets. No dependency, API, schema,
storage key or platform configuration changes. Existing subtitle changes are not
part of this branch. Contract changes for title saving/cross-release progress
require a proposed ADR before implementation.

Verification: frontend tests and web build; browser checks at 390/768/1366/1920
pixels (TV UA at 1920), fullscreen/compact Back, URL entry, remote focus, and paging
after a genre produces no results. Intercept every service request; do not contact
or change the Pi, TV, backend or public site.

Results: 126 frontend tests and the web build passed. Browser checks at all four
widths passed for tracked-file fullscreen entry, compact/fullscreen Back, omitted
URL editing, manual URL playback, filter scope, empty-genre paging, paging failure
and retry, focus on a newly visible match, and the complete series regression.
Screenshots of phone catalog and TV player were inspected. The result is retained
in a local branch commit only; no deployment or original-checkout changes.

Next contract step (tier 4, proposal only): see backend/ADR.md, "Proposed:
title-based Mi lista". Its budget is that ADR; no backend runtime or migration
files are edited before approval. Cross-release progress, recovery at an approximate
position and persistent playback preferences remain separate follow-ups. Preference
work must be reconciled with the subtitle integration currently in progress.

## Local implementation: title favorites

Status: approved and implemented locally on `local/ux-player-catalog`. No deployment.

Context/objective: save a catalog movie or series in Mi lista without requiring a
torrent or episode, reopen its snapshot, and retain every legacy saved magnet.
The contract decision is recorded in backend/ADR.md, "Proposed: title-based Mi lista".

Budget: root/stack contracts and relevant README/ADR; backend data/Worker, media
card export, migration 0007, SQLite batch adapter, catalog pruning, migration/export
tools and tests; frontend API status, app list wiring, catalog merging, TitleDrawer,
catalog tests, browser fixtures and rebuilt web assets. No dependency, service,
platform configuration, installed package or original-checkout changes.

Decisions: title snapshots come from stored server metadata, never client bodies
or upstream lookups. Deleting a title and matching legacy favorites is atomic;
Vistos/wishlist/progress and other profiles stay intact. Undo restores original
release entries and is retryable after partial network failure. Older APIs keep
legacy lists and disable title saving. New title-only entries need an updated client.
Saved releases remain eligible in the drawer if the live index is unavailable.

Verification: 51 backend tests and 127 frontend tests passed; the web build passed.
Disposable real HTTP/SQLite browser checks passed at 390/768/1366/1920 pixels for
save/reopen, source-less movies and episode-less series, detail snapshots, merging,
removal, title-only/legacy-only/mixed Undo, partial Undo retry, old APIs and profile
races. Unit/integration checks cover canonical validation, write freeze, atomic
rollback, pruning and export/import parity/timestamps. External requests are
blocked in browser tests. No production data was read or modified.
The entry/paging and series playback browser regressions also passed at all four
widths, including resume, next episode, Back and profile/request races.

## Local follow-up: playback failure recovery

Context: the player reports a generic failure and offers no reload action for a
tracked file; controls may hide while the video is waiting for data or has failed.
Objective: distinguish waiting, network/format failures and blocked autoplay;
retry the same stream at its current position with remote-accessible controls.
Closing during a retry must still discard pending callbacks.

Approach/budget (tier 1): `components/PlayerDialog.jsx`, the existing entry/series
browser checks, frontend contracts/README, this log and rebuilt web assets. Reuse
the existing play/resume path and HLS-to-direct fallback. No new dependency,
backend, API, schema, storage, automatic retry or alternative-source selection.
Persistent language preferences remain deferred until subtitle work is reconciled;
cross-release continuity still requires its own identity/compatibility ADR.

Verification: simulate waiting/recovery, media errors, autoplay rejection, retry
with position and pending resume, HLS fallback and close races; run frontend tests,
build and four-width browser regressions with all services intercepted. Actual
TV decoding and live services remain outside this local-only phase.

Results: 127 frontend tests and the Chrome 55-targeted build passed. Entry and
series browser checks passed at 390/768/1366/1920 pixels (TV UA at 1920), covering
waiting status/visible controls, network/format/generic failures, blocked autoplay,
remote retry focus/Enter, same-file position/progress/next-episode context, manual
URL retry versus unsubmitted/new URL, HLS fallback only once, repeated failures
before metadata and late metadata/play rejection after close. The manual URL
test first exposed a lost position when its source reload reset currentTime;
the shared seek path now restores it and clears it for a different URL.
Phone and TV-browser screenshots were inspected. No backend code, production
data, running service, installed TV package or original checkout was changed.
