# TV Center: user flows and platform comparison

Date: 2026-12-22  
Status: analysis and proposed priorities; implementation not started.

## Objective and evidence

Make TV Center comfortable to use from a sofa with a TV remote: choose a movie
or episode, play it, and continue later with few technical decisions.

This document records the repository review and comparison with official
Stremio, Plex and Jellyfin documentation. Repository findings come from source
inspection, not a live playback or usability test. Platform capabilities vary
by client and version; the references do not establish parity on every device.

The app already supports title discovery, source selection, playback and watch
progress. The main gap is continuity: some flows operate on movies or series,
while saved lists and progress operate on individual torrents and files.

## Current flows

| Flow | Current behavior | Main limitation |
| --- | --- | --- |
| Discover content | Featured titles, movies, series, search, genres, sorting and paginated IMDb catalog | Genre and sorting operate only on loaded pages, which can suggest an incomplete catalog result |
| Play a movie | Detail drawer with synopsis, ratings, audio, quality and a recommended source | A catalog entry does not guarantee a playable source |
| Watch a series | Season and episode selection, episode progress and watched indicators | Playback does not offer the next episode when the current one ends |
| Save for later | Per-profile favorites, watched list and wishlist | Entries represent torrents; adding from a title drawer requires a recommended source |
| Continue watching | Resume five seconds before the saved position; suggest a next episode | Progress belongs to a torrent and file; switching releases does not automatically transfer it |
| Manage sources | Built-in indexes, custom JSON search sources and explicit file metadata inspection | Users encounter technical concepts such as seeds, magnets and file selection |
| Control playback | Pause, seek, restart, fullscreen, audio and subtitle controls | Available controls depend on the device and playback route; audio selection is not persisted |
| Configure access | Platform defaults, remembered TorrServer address, shared profiles and optional public-host login | Setup and playback failures can require understanding the server configuration |

### Deployment differences

- Pi and packaged TV builds use the Pi API for the IMDb catalog, profiles,
  lists, progress and custom sources.
- GitHub Pages has no API base and starts with direct torrent search. Shared
  profiles and the IMDb catalog are unavailable there. Playback needs a
  separately configured, accessible TorrServer.
- If IMDb catalog loading fails, the app switches to RarBg. This preserves
  browsing but changes cards from titles to individual releases.

### Confirmed details that affect continuity

- The title drawer disables adding to favorites or marking as watched when
  there is no existing saved entry and no recommended source. Series without
  an episode selection can therefore be impossible to save from that drawer.
- Saved list cards open the torrent dialog, rather than consistently reopening
  the catalog title drawer.
- Progress is keyed by profile, torrent hash and TorrServer file ID.
- Continue watching suggests the next episode by adding one to the episode
  number. It does not resolve season transitions or confirm episode existence.
- Selecting that suggestion opens the torrent dialog with an episode selection;
  it does not immediately start the next episode.
- The player's end event reports progress and changes the paused state. It
  does not initiate a next-episode flow.
- Audio selection is not persisted. Resume does not reconstruct the audio
  choice made in the title drawer.
- TorrServer stores sources and a streaming cache, not permanent offline video
  copies. The Downloads screen explains this, but its name can imply otherwise.

## Relevant platform patterns

| Platform | Relevant pattern | Application to TV Center |
| --- | --- | --- |
| Stremio | Catalog and library identity separated from stream providers; progress across devices | Keep the movie or episode as the stable entry point when a release changes |
| Stremio on Samsung | Next-episode player popup and remembered tracks during consecutive playback | Complete the series flow inside playback and preserve language choices |
| Plex | Universal watchlist independent of current playback availability | Save a title before selecting or finding a source |
| Jellyfin | Direct playback or conversion according to client compatibility | Resolve format compatibility without making it a routine user decision |
| Jellyfin | Quick Connect authorization from another authenticated device | A possible future reference if TV sign-in becomes a recurring obstacle |

Stremio's addon protocol supports separate catalog, metadata, stream and
subtitle resources. TV Center's custom sources adapt JSON search results;
they do not currently implement that protocol or its full resource model.
Adding an addon ecosystem is not required to fix the core flows.

Jellyfin is primarily a personal media server, while Plex also aggregates
availability across services. They are references for particular interactions,
not interchangeable replacements for TV Center's source and hosting model.

## Proposed priorities

The order below is a recommendation, not an approved implementation plan.

| Priority | Change | Observable acceptance criterion |
| --- | --- | --- |
| 1 | Save movies and series by title without requiring a torrent | A profile can save a title with no sources or selected episode, reopen it, and choose a source later |
| 2 | Complete series continuity | Playback offers the next real episode, including season transitions, and preserves applicable language preferences |
| 3 | Retain progress when changing release | A user can select another release of the same movie or episode and resume near the previous position |
| 4 | Recover from playback failure | The user can try another eligible source while retaining episode, preferences and approximate position |
| 5 | Remember preferences and clarify terminology | Applicable audio, subtitle and quality preferences survive reopening; server cache is not presented as an offline download |
| 6 | Make catalog filter scope consistent | Genre and sorting cover the queried catalog, or the UI explicitly communicates that they apply only to loaded titles |

Changing releases cannot guarantee frame-exact resume: different cuts and
episode versions can have different timelines. A recovery action must allow
the user to correct the position and must not silently switch to another
episode or incompatible language.

### Target flows

- Discovery: Home → title → Play, with source options available when needed.
- Saving: title → My list → reopen the same title, independently of availability.
- Returning: Continue watching → resume the movie or episode with applicable
  preferences restored.
- Series: episode ends → offer the next catalog episode → play or stop.
- Recovery: playback fails → try another suitable source → resume approximately.

### Scope and implementation boundaries

This analysis changes documentation only. It does not authorize schema changes,
migrations, new dependencies or deployment.

Title-based lists and cross-release progress cross existing API and persistence
contracts. Before implementing them, define compatibility with installed TV
clients, preservation of existing entries and progress, and migration/rollback
behavior. They require a separate implementation plan and ADR under the
repository workflow.

Do not add recommendations, social features, an addon marketplace, or broad
video transcoding as prerequisites. Reuse the current catalog, ranking, player
and Pi services wherever they meet the required behavior.

## Source map

- [App orchestration, profiles and playback wiring](src/app.jsx)
- [Title details, episodes, source selection and list actions](src/components/TitleDrawer.jsx)
- [Continue-watching entry construction](src/catalog.js)
- [Player controls and playback events](src/components/PlayerDialog.jsx)
- [TorrServer setup, file selection and cache status](src/components/Downloads.jsx)
- [Direct-release actions](src/components/TorrentDialog.jsx)
- [Filters and source ranking](src/filters.js)
- [Frontend contracts and platform limitations](AGENTS.md)

## External references

- [Stremio features](https://www.stremio.com/features): cross-device progress.
- [Stremio addon SDK](https://stremio.github.io/stremio-addon-sdk/): catalog,
  metadata, stream and subtitle resources.
- [Stremio Samsung v1.6.0 update](https://blog.stremio.com/stremio-for-samsung-tv-updated-to-v1-6-0/):
  next-episode popup and remembered tracks during consecutive playback.
- [Plex Discover](https://www.plex.tv/discover/): universal watchlist.
- [Plex Discover source](https://support.plex.tv/articles/discover/): title
  availability across servers and streaming services.
- [Jellyfin codec support](https://jellyfin.org/docs/general/clients/codec-support/):
  direct play, direct stream and transcoding according to client capabilities.
- [Jellyfin Quick Connect](https://jellyfin.org/docs/general/server/quick-connect/):
  device authorization without typing credentials on a TV.

## Validation and pending decisions

Verified by source inspection: the current flow limitations described above.
No application code, generated bundles, API contracts or stored data changed.

Before implementation, decide the identity and storage model for title-based
lists and progress, preference scope (profile or device), and handling of
legacy entries without a reliable catalog match. These decisions remain open.

Not checked: live server availability, playback on actual hardware, rendered
layouts, remote focus behavior or end-to-end equivalence with other platforms.
Tizen codec support and remote navigation require real-device acceptance.
