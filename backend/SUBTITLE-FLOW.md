# Subtitle flow: search, download and translation

Written 2026-12-23 so the flow can be reviewed from zero context. It describes what the code does, then what looks wrong.
The user approved the
decisions below the same day. History, measurements and prompt: `SUBTITLE-TRANSLATION-PLAN.md`.

## State of the code
| Where | Version |
|---|---|
| `main`, GitHub Pages and the Pi | `bd9f3c3`: the old flow (Spanish hides translations, season-pack bug, no Russian) |
| Working tree (uncommitted) | The flow described here |
| Installed TV app (WGT) | Older build, without this feature; needs a reinstall |

The three keys (`SUBDL_API_KEY`, `CF_ACCOUNT_ID`, `CF_API_TOKEN`) are set in the Pi's `infra/.env`.

## Where things live
| Step | Code |
|---|---|
| Selector, search button, polling | `frontend/src/components/SubtitleControls.jsx` |
| Torrent companion subtitles | `frontend/src/torrserver.js` (`subs`, `subtitle`), served by TorrServer |
| Route `GET /api/subtitles` | `worker.mjs` → `subtitles.mjs` (validation, `search`, `download`) |
| Translation jobs | `subtitle-translate.mjs` (`translator`); models and limits in `providers.json` `cloudflare` |
| Disk caches, daily quota, synopsis | `server.mjs` (`diskCache`), `media-repository.mjs` (`usedQuota`, `addQuota`) |

## User decisions (2026-12-23)
- Spanish inside the torrent goes first and is the only offer: no search, download or translation.
- Otherwise SubDL's Spanish files are listed with the translations below them.
- English is the translation source even when it is not the original language; Russian only when there is neither Spanish nor English.

## Current flow
```
 Player opens: lists the torrent's companion subtitle files, Spanish first (nothing is selected)
                        |
        Spanish companion? (read from its name, not forced)
               | yes                                | no, or it failed to load
               v                                    v
     No SubDL button: use that one        Viewer presses "Buscar en SubDL"
                                                    |
                                    SubDL search es + en (30 results each)
                                                    |
                                    neither? -> search ru; nothing -> message
                                                    |
                   Filter: SRT/VTT, language, season/episode, no commentary or making-of
                   Order: Spanish, then translations; the closest release name first in each
                                                    |
                                             Viewer picks one
                          | Spanish                                 | "Castellano (traducido del inglés/ruso)"
                          v                                         v
               On disk? else download                 Translation on disk? -> show it, end
                          |                           Else get the original (disk or SubDL)
                          |                           >5 % of cues with U+FFFD -> 502, nothing spent
                          |                                         |
                          |                           Show the ORIGINAL at once; translate 150-cue chunks
                          |                           from the watched position, then the earlier ones
                          |                           (two jobs already running -> "En cola")
                          |                                         |
                          |                           Player polls every 10 s and swaps the text;
                          |                           after a failure every 30 s, 3 in a row stop it
                          v                                         v
                        Shown; the timing against the video is never checked, the viewer is told to
```

Per chunk: Gemma, Gemma again, then Mistral. A retry asks only for missing cues and their neighbours, or for overlong lines
when there are too many. The cap (8,000 neurons per UTC day) is checked before every call. At most 2 jobs run at once.

Limits: SubDL calls 10 s, bodies 2 MiB; Nginx cuts `/api/` at 30 s. Caches beside the DB: `subtitles/` (128 files) and
`translations/` (2,000 files). Unfinished chunks live only in memory.

## Is it fast enough?
| Case | Time | Basis |
|---|---|---|
| Spanish SubDL file | 0.2–0.4 s | 12 real downloads from the workstation |
| First Spanish text of a translation | ~46 s + up to 10 s of polling; the original meanwhile | measured on the Pi |
| Whole 29-min episode (391 cues) | 126 s | measured on the Pi |
| Whole 112-min film (~1,700 cues, 12 chunks) | ~9 min | extrapolated |
| Already translated | 17 ms | measured on the Pi |

A chunk covers ~10 minutes of video and takes ~45 s, so translation stays ahead of normal playback. It does not after a long seek
(the running chunk finishes first: up to ~2 min in the original language) or when the model hangs (180 s timeout × 3 attempts = up to 9 min
on one chunk).

## Known gaps
- **Embedded MKV subtitles are not used.** The selector cannot activate them, so SubDL is still offered when the only Spanish track is
  embedded. `probe.subs` knows them for probed torrents. HLS browsers may offer them natively.
- **Spanish companions with no language in their name** are not recognised (TorrServer reports `und`), so the search stays available.
- **Release matching is by words of the name**, never by timing. It orders the list; it does not certify a file.
- Spanish files in ASS or SUB format on SubDL are ignored.
- A track picked before the resume seek sends position 0, so the first chunk translates the beginning.
- Closing the player does not stop the job: it finishes and stays cached.
- A file picked by hand in Descargas has no IMDb id, so there is no SubDL search and no explanation.
- `S01 E02` and `S01.E02` are not recognised by the subtitle route; series fail with a clear message.
- **Russian quality is not blind-tested.** In one real run Gemma moved text to neighbouring cues; the later ones, with and without the added
  alignment rule, did not. The rule is a precaution, not a proven fix. The English prompt is unchanged.

## Checked and not checked
- Backend and frontend tests; mocked browser check at 390, 1366 and 1920 px (TV remote).
- Real SubDL: The Method 1x01 has no Spanish and offers English; the parser failures seen in 2 of 12 real files are now skipped cues.
- Real Cloudflare: 40 Russian cues, ~21 neurons and ~13 s per call.
- Friends 5x03: SubDL has no Spanish for it.
- Not checked: timing with a real video, the TV itself, a whole Russian episode, two subtitles shown at once in HLS browsers.
