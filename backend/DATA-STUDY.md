# Catalog data sources study (phase 1)

Plan: daily-synced own catalog from TMDB + IMDb + OMDb + Wikidata (approved 2026-12-18).
Torrents stay a live lookup when a title is opened. Public catalog id stays the IMDb id.
Status: **complete** (2026-12-18). No open questions block phase 2.

## Environment (measured 2026-12-17/18)
- Pi 3 Model B Rev 1.2, 904 MB RAM (~334 MB available), SD only: 29 GB, 24 GB free, no external disk.
- Current production SQLite: 2.9 MB (20,000 IMDb titles + user tables).

## 1. Terms and quotas (official pages, fetched 2026-12-18; not legal advice)
| Provider | Use | Storage | Attribution | Limits |
|---|---|---|---|---|
| TMDB API | Free for non-commercial use | Cache **at most 6 months**; purge all on termination. ToU also forbids "derivatives" (grey area for a private DB) and AI training | TMDB logo + notice "uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB", in an About/Credits section | ~40 req/s upper bound, may change; honor 429 |
| TMDB daily ID exports | No key (may change) | Files kept 3 months | as above | Published 07:00–08:00 UTC |
| TMDB `/movie/changes`, `/tv/changes` | key | — | — | Max **14-day** window, 100 ids/page |
| OMDb | Personal, non-commercial; CC BY-NC 4.0 | Not time-limited; no redistribution/index | Keep notices; credit OMDb | Free key **1,000/day** |
| Wikidata Query Service | Public | Data CC0 (confirmed on Wikidata:Licensing) | — | 60 s timeout, 60 s processing/min per client, 5 parallel/IP; informative User-Agent **with contact info** required |
| IMDb datasets | Personal, non-commercial; local copies allowed | allowed | — | Refreshed daily |

Consequences for the design:
- Every TMDB-derived row must be refreshed within 6 months or deleted → a daily **rolling refresh** of the oldest rows, not only `/changes`.
- If the Pi is off > 14 days, `/changes` cannot cover the gap → the rolling refresh (oldest `updated_at` first) catches up instead.
- Catalog stays private to the family (already behind Basic auth / LAN); no redistribution of OMDb/TMDB data. Pages (public) never receives this data.
- Attribution for TMDB and OMDb is required in the UI (phase 5).

## 2. TMDB daily exports (2026-12-17 files)
| File | Size (gz) | Rows | Fields |
|---|---|---|---|
| `movie_ids` | 28.6 MB | 1,288,734 (0 adult, 67,460 `video`) | `adult, id, original_title, popularity, video` |
| `tv_series_ids` | 5.3 MB | 239,215 | `id, original_name, popularity` (no adult/video) |

Popularity at rank (non-video movies / series):
| Rank | 1k | 10k | 25k | 50k | 100k |
|---|---|---|---|---|---|
| Movies | 10.6 | 2.77 | 1.67 | 1.18 | 0.86 |
| Series | 47.7 | 11.2 | 5.59 | 3.00 | 1.23 |

Proposed subset: **top 50,000 movies + top 25,000 series by export popularity** (excluding `video`/adult),
loaded most-popular first, then kept only when TMDB returns an IMDb id. Re-evaluated against each new
export: titles entering the top N are added; titles leaving it stay until the 6-month limit unless saved
in a list (then they are refreshed, never deleted).
Fixtures: `fixtures/tmdb-movie-ids.jsonl`, `fixtures/tmdb-tv-ids.jsonl`.

## 3. TMDB details (measured 2026-12-18 from the workstation LAN, 100 titles per band)
`/movie/{id}` and `/tv/{id}?append_to_response=external_ids&language=es-ES`; all 400 requests HTTP 200.
| Band | IMDb id | Spanish overview | Poster | p50 / p95 | Avg JSON |
|---|---|---|---|---|---|
| Movies top 100 | 99 % | 93 % | 100 % | 36 / 69 ms | 1.7 KB |
| Movies rank ~50k | 90 % | 43 % | 97 % | 36 / 120 ms | 1.2 KB |
| Series top 100 | 100 % | 52 % | 99 % | 36 / 128 ms | 7.0 KB |
| Series rank ~25k | 69 % | 20 % | 96 % | 36 / 71 ms | 2.3 KB |

- Spanish overview is often missing → request `append_to_response=external_ids,translations` (one request,
  ~20 KB) and pick overview es-ES → es-* → en; English title from `translations` (en) → `title` (RarBg
  queries by it, as today); Spanish title → `title_es`. 40 trending titles each type: Spanish overview 40/40
  movies, 35/40 series; English 40/40.
- Detail fields cover type, year (`release_date` / `first_air_date`), original title, genres, poster and
  backdrop paths → **`title.basics` is not needed**.
- `softcore` flag exists: exclude `adult` or `softcore` titles.
- Expected catalog: ~50k × 93 % + 25k × 85 % ≈ **67k titles with an IMDb id** (today 20k).
- Initial load: 75,000 requests at **10 req/s ≈ 2 h 05 min** (a quarter of the documented ~40 req/s bound;
  the Pi 3B also parses ~20 KB per response), resumable by export rank. ~1.5 GB transferred once.
Fixtures: `fixtures/tmdb-movie-detail.json`, `fixtures/tmdb-tv-detail.json` (trimmed, es/en translations only).

## 4. Changes (last 24 h on 2026-12-18)
- `/movie/changes`: 6,166 ids, 62 pages, **1,528 inside the subset**. `/tv/changes`: 1,881 ids, 19 pages, **832 inside**.
- Daily cost: 81 list pages + ~2,400 detail requests ≈ 4 min at 10 req/s.
- Rolling refresh: additionally refresh the 2,500 rows with the oldest `updated_at` per day → full cycle
  in ~30 days, far inside the 6-month cache limit, and it covers gaps longer than the 14-day window.

## 5. IMDb
- `title.ratings.tsv.gz`: 8.8 MB, 1,744,157 rows. Votes ≥100: 439,227; ≥500: 173,125; ≥1,000: 110,216; ≥5,000: 32,553.
- **Measured on the Pi** (production API image, streaming download + gunzip + line split): **6.1 s, peak RSS 102 MB**.
- `title.basics.tsv.gz` (232 MB) is **not used**: TMDB details cover type, year and titles (item 3).
- Recent titles may have no IMDb rating yet (trending: 32/39 movies and 37/40 series rated). `media.rating`
  and `votes` are NOT NULL, so unrated titles store `0/0`; the frontend already hides ratings ≤ 0
  (`TitleCard.jsx`, `TitleDrawer.jsx`) and the `rating` filter excludes them. No table rebuild.
Fixture: `fixtures/imdb-ratings.tsv`.

## 6. OMDb (measured 2026-12-18 with the activated free key)
- `?i=<imdb>`: HTTP 200, 145–245 ms, ~0.9 KB. Fields: `Title, Year, Rated, Released, Runtime, Genre, Director,
  Writer, Actors, Plot, Language, Country, Awards, Poster, Ratings[], Metascore, imdbRating, imdbVotes, imdbID,
  Type, totalSeasons`. Missing values are the string `"N/A"`.
- Adds what we lack: **Rotten Tomatoes** and **Metacritic** (in `Ratings[]`), **age rating** (`Rated`),
  **awards**, director and main cast. Text is English only (Plot not used: TMDB gives Spanish).
- Stored as `extra.omdb = { rated, awards, rottenTomatoes, metacritic, director, actors }`, `"N/A"` → omitted.
  Poster is not used (TMDB images are the single artwork source).
- Invalid key → HTTP 401 `{"Response":"False","Error":"Invalid API key!"}` (observed). Quota exhaustion was
  not provoked (it would burn the day's quota); OMDb documents `Request limit reached!`. Design does not
  depend on it: our own `quota` counter stops at **900/day** (100 left for manual checks), and any non-200 or
  `Response: "False"` keeps the stored data and stops OMDb calls until the next UTC day.
- Stale TTL: **30 days**; **7 days** for titles released in the last 90 days (scores still moving).
- `Type` can disagree with TMDB (e.g. a TMDB movie typed `episode`): OMDb never changes `type`.
Fixture: `fixtures/omdb-movie.json`.

## 7. Wikidata
- One SPARQL request with 200 IMDb ids (P345) → TMDB movie/TV ids (P4947/P4983), Spanish label, country
  of origin (P495/P297): **1.5 s, 94 KB, 200/200 rows, 198 with a TMDB id, 172 with a Spanish label**.
- 75,000 titles = 375 batches ≈ 10 min sequential, well inside the per-client processing budget.
- User-Agent with contact information is mandatory: `tv-center-sync-bot/1.0 (https://github.com/kevincd/tv-center)` (user decision 2026-12-18).
Fixture: `fixtures/wikidata-batch.json`.

## 8. Size
Synthetic SQLite with the proposed `0005` columns and indexes, 75,000 titles, a 470-character Spanish
overview, TMDB image paths (not full URLs) and an OMDb/Wikidata `extra` JSON: **84.8 MB (1,131 bytes/title)**.
Cap: **300 MB** for the database (~250k titles of headroom). The subset rule bounds growth, so a year adds
only titles entering the top N. Pruning touches only `media` rows not saved in any list.

## 9. Featured
- `/trending/{movie,tv}/week`: 20 per page, 500 pages; first page 19/20 movies and 17/20 series inside the subset.
  Fields include `popularity`, `release_date`/`first_air_date`, `poster_path`, `media_type`.
- Formula: daily, the first **3 pages (60) of weekly trending per type**, keeping titles with an IMDb id
  (missing ones are loaded on the spot), `featured_rank` = trending order; others reset to NULL.
  If trending fails, the previous ranks stay. Featured needs no extra recency filter: trending is recent by nature.
Fixtures: `fixtures/tmdb-trending-movie.json`, `fixtures/tmdb-trending-tv.json`.

## 10. Russian/Soviet catalog (phase 6 study, measured 2026-12-18 from the workstation)
- Wikidata (one SPARQL request, 6.6 s, 1.3 MB CSV, UA as above): works with a Kinopoisk id (P2603) and country
  Russia/USSR (P495 Q159/Q15180) → **11,303**; 10,889 with an IMDb id; **414 without** (not servable: public id is IMDb).
  Query: `?item wdt:P2603 ?kp; wdt:P495 ?c. VALUES ?c {wd:Q159 wd:Q15180} OPTIONAL {?item wdt:P345 ?imdb}`.
- Against the Pi DB (`api-pre-phase4-…`, 68,930 titles): **972 already in the catalog, 9,917 missing**.
  Missing by type (P31): film 7,309, animated film 1,007, TV series 665, animated short 395, TV film 289, short 149,
  miniseries 117. By decade: 1960s–1980s are 4,610; 2000s+ 2,072; 907 without date.
- TMDB `/find/{imdb}` on a random 200 of the missing: **184 found** (174 movies, 10 series), 179 with poster,
  only **8 with a Spanish overview** and 6 with a Spanish title different from the original; popularity p50 0.59
  (subset titles are far above). Loading all ≈ 9.1k rows ≈ 10 MB, ~30 min at 10 req/s (`/find` + detail).
- **Torrents (decisive):** the app's lookup (`/api/media/:imdb/torrents`: RarBg by English title, kept only if
  `imdb` matches) on those 184 → **3 titles with torrents (1.6 %)**. Searching by the original (Russian) title:
  23/60 return results, **0** match the IMDb id. RarBg `language=russian` first pages (500 torrents, 322 titles):
  only **11** are Russian titles missing from the catalog; the rest are Russian dubs of titles already present.
  The torrent-probe DB (1,965 titles) contains 2 Russian titles, 0 missing ones.
- Kinopoisk API: not needed for coverage (Wikidata gives KP→IMDb for 96 %; TMDB gives the data). The 414
  KP-only titles cannot be served without an IMDb id.
- Conclusion: adding the whole list gives ~9k cards of which ~98 % open with no sources and ~96 % with no Spanish
  text. The titles that are watchable through the app are the ones RarBg indexes with their IMDb id.

## Decision log
| Decided | Why | Discarded | Pending |
|---|---|---|---|
| Subset top 50k movies + 25k series → ~67k with IMDb | Popular-first load; 85 MB | Whole export (1.5M rows) | — |
| `/changes` + 2,500 oldest rows/day, 10 req/s | 6-month cache limit; 14-day window; ~4 min/day | Changes only | — |
| `translations` in the detail request | Spanish overview often missing; English title for RarBg | Second request per title | — |
| Unrated = `rating 0, votes 0` | NOT NULL columns; UI hides ≤ 0 | Table rebuild | — |
| Featured = top 60 weekly trending per type | Measured coverage | Streaming filter (user) | — |
| IMDb ratings daily, streaming | 6 s / 102 MB on the Pi | — | — |
| No `title.basics` | TMDB covers type/year/titles | Daily 232 MB download | — |
| Wikidata batches of 200, UA with repo URL | 1.5 s per batch; WMF policy | Per-title queries | — |
| OMDb on demand → `extra.omdb`, cap 900/day, TTL 30 d (7 d if recent) | RT/Metacritic/age rating/awards not elsewhere | OMDb as a batch job (quota) | — |
| DB cap 300 MB on SD | 85 MB measured for 75k | External disk | — |
| Russian titles: Wikidata list, added only with RarBg torrents (user) | 1.6 % have torrents; KP→IMDb on Wikidata for 96 % | Kinopoisk API; loading all ~9.1k | Real count after the first full queue |
