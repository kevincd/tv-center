# Verified audio/subtitle languages per torrent

Living plan and decision log (approved 2026-12-18). Same process rules as `CATALOG-SYNC-PLAN.md`.

## Context
- Language is inferred from release names (`frontend/src/releases.js`); names are declarations, not proof.
  The browser can inspect one torrent's file list (`inspectMetadata`), never its tracks.
- TorrServer MatriX.152 exposes `GET /ffp/{hash}/{id}` (ffprobe over the stream). Its JSON has each stream's
  `codec_type`, `tags.language`, `tags.title`, `disposition.forced`.

## Objective (observable)
- Our SQLite stores, per infohash, the files and the real audio/subtitle languages of its main video; seeds
  are stored separately as volatile data. Later: catalog/title page filter by verified language.
- Unchanged: static Pages, direct sources, current API responses.

## User decisions
- Link torrents to the title (IMDb id), probe their magnets, keep the result as our own metadata.
- Isolated from the catalog sync: probing runs from the workstation (more RAM), N torrents in parallel,
  into a local SQLite; a separate `merge` copies it into the Pi database.
- Input: scan RarBg by most seeds; match the catalog through RarBg's IMDb id, and when a catalog exists,
  query RarBg per title in batches.
- This replaces "No torrent harvesting" from `CATALOG-SYNC-PLAN.md`.

## Phase 0 — Spike on the Pi — DONE (2026-12-18)
- `GET /stream?link=<magnet>&stat` gets metadata without `add` (1.2–8 s); `/ffp` 1.4–53 s; 2–15 MB per probe.
  `stat` lists the torrent in memory; `rem` removes it. Cache is RAM (`UseDisk:false`).
- 22/24 files (Spanish-heavy sample) had audio language tags. Names lie ("Interstellar MULTi" = fre+eng).
  `spa` does not separate Castellano/Latino; only some track titles do ("Spanish (European)").
- Pi TorrServer peaked at 244 MB RSS (~334 MB free) → no bulk probing on the Pi.

## Phase 1 — Schema + workstation CLI — DONE, committed (2026-12-18), not deployed
- `migrations/0006_torrents.sql`: `torrents` (hash, imdb, name, size, category, seeds, seeds_at, first_seen) and
  `torrent_probe` (status ok|no_video|no_peers|error, file, files/audio/subs JSON, attempts, next_try).
- `torrent-probe.mjs`: `scan [--pages N]`, `catalog [--limit N] [--from db]`, `probe [--concurrency N] [--limit N]`,
  `merge --from db`. Probe = stat → `pickVideo` (largest video; first SxxEyy of a pack) → `/ffp` → `rem` unless
  the torrent was already in TorrServer. Failures retry after 1, 2, 4… (max 30) days. `und`/missing tag → `lang: null`.
- Evidence: `npm test` 41/41. Workstation run: `scan --pages 1` 200 rows in 17 s (186/195 with IMDb);
  `probe --concurrency 8 --limit 24` 3.5 min, 20 ok / 4 error (`/ffp` 400 with few active peers; the same file
  probed fine on a manual retry), TorrServer peak 234 MiB, its list empty before and after.
  7/20 ok probes (English WEB/YTS releases) had no audio language tag at all.

- Resume: `probe` saves each result as it ends and keeps its in-flight hashes in `sync_state('torrent-probe')`;
  the next run removes those from TorrServer first (verified: SIGKILL left 2, the rerun removed them). `scan` restarts
  from page 1 (idempotent upsert, ~300 requests); `catalog` saves its cursor per title and repeats only the interrupted title; `merge` is one transaction.
- An `/ffp` answer with no audio stream (ffprobe got no data in time) is an `error` to retry, never `ok`.

- Purpose clarified by the user (2026-12-18): collect every language a title has, not only Spanish. Queue =
  per title (IMDb; torrents without one stand alone) and video quality (2160/1080/720/other, from the name), the
  largest torrent, then by seeds (`--per-quality N`; replaced 2026-12-22, see below); torrents under `--min-seeds` (5) are never probed (2026-12-19). A finished probe fills its slot;
  a failed one yields it to the next. Groups are served by their best seeds (popular titles first).
  Why size: in the first 166 ok probes, 1080p 2–5 GB averaged 1.05 audio languages (15 % with ≥ 2), 5–15 GB 1.60 (53 %),
  > 15 GB 2.44 (66 %); 2160p > 15 GB 4.62 (75 %). Small samples, same direction in every quality.
- Catalog run 2026-12-18 from backup copy `infra/data/catalog-20261218.sqlite` (68,930 titles, integrity ok):
  ~2 s per title (RarBg rate) → ~38 h; 10 titles → 443 torrents, 511 titles → 31,669 torrents (~2,400 title+quality
  groups per 700 titles). One batch crashed once (cause not logged) → cursor is now saved per title.
- `probe --concurrency 8 --limit 200` (global seeds order, before sampling): 166 ok, 31 error, 3 no_peers, median
  52 s per probe. 29 errors were `/ffp` 400; probed alone, 4 of 5 passed at once → load-related: `/ffp` 400 now retried
  twice in place (5 s apart). 30/166 ok had no audio language tag. Languages seen: eng 128, ita 36, spa 33, fre 13,
  hin 9, rus 9, ger 8, tel 7, tam 7, jpn 5 …

## Phase 2 — Bulk run and merge into the Pi
- Started 2026-12-18 ~14:20 with titles released in 2026 (3,193: 2,506 movies, 687 series) into
  `infra/data/torrent-probes-2026.sqlite` (separate DB so probe only sees this year; `merge` takes each DB).
  Runner script and logs in the session scratchpad (`run-2026.sh`, `catalog-2026.log`, `probe-2026.log`).
  The unfiltered run in `torrent-probes.sqlite` is paused at title 844.
- Partial merge 2026-12-18 23:35 (run still going): `.backup` snapshot → Pi `infra/data/torrent-probes-2026-partial.sqlite`,
  verified backup `backups/api-20261218-233500-before-probe-merge.sqlite`, `merge` → Pi 0 → 34,215 torrents, 4,241 probes
  (3,395 ok), integrity ok, `/api/profiles` 7–12 ms before and after. 0006 was already applied (phase 4 build).
  Re-merging the final DB is safe: it never overwrites `ok`/`no_video`.
- Second partial merge 2026-12-19 00:23 CET (run still going): same steps, backup
  `backups/api-20261218-232313-before-probe-merge.sqlite` (verified); `merge` → 0 torrents, 319 probes; Pi now 4,560 probes
  (3,583 ok, 574 no_peers, 402 error), 1,650 titles with a verified track; quick_check ok, `/api/profiles` 7–9 ms before and after.
  Of the ok probes: 1,283 have ≥ 2 audio languages, 986 have an untagged track; both `fre` and `fra` codes appear.
- Stopped 2026-12-19 09:30 CET by the user ("we want a functional catalog"): the last 4 rounds gave 37 ok of 767,
  699 no_peers (90 s each) — a failed group fell through to dead siblings. Final 2026 DB: 4,091 ok, 2,705 no_peers,
  639 error, 1 no_video; 1,803 titles with a verified track, 196 with Spanish audio; 1,231 ok (30 %) have no tagged
  audio track at all (7 % in the featured test). Of 2,732 no_peers, 2,051 had < 5 seeds vs 317 of 4,091 ok.
  Decided: `--min-seeds` is now a hard filter (torrents under it are never probed, not just ranked last); no_peers
  are left for this iteration (normal backoff, no forced retry). Not yet merged after 00:23 (Pi has 4,560 probes).
- Final merge of the 2026 run 2026-12-19 09:45 CET (Pi back from a power loss, clock not yet synced): `.backup` snapshot
  `infra/data/torrent-probes-2026-final.sqlite` (integrity ok, sha256 checked on both sides) → Pi `infra/data/`, verified
  backup `backups/api-20261219-094433-before-probe-merge.sqlite`, `merge` → 0 torrents, 2,903 probes; Pi now 34,215
  torrents, 7,463 probes (4,091 ok, 2,732 no_peers, 639 error), quick_check ok, `/api/profiles` 200 in 27 ms after.
- Second run 2026-12-21 (user: most titles showed no language): the 2026 DB was merged into `torrent-probes.sqlite`
  (paused unfiltered run, 844 titles by votes); `infra/data/run-20261221.sh` adds 2025 releases (2,312 titles) and the most
  voted titles up to 3,000, then probes in rounds of 400 (`--concurrency 8`) until a round is empty or under 10 % ok.
  Logs `infra/data/run-20261221*.log`. Merge into the Pi when it ends (same steps as above).
  The workstation rebooted at 09:23 (2025 catalog cursor 1,688/2,312); resumed 09:49 from the cursors. Partial merge
  2026-12-21 13:48 CET (run still probing, ~88 % ok per round): `.backup` snapshot `torrent-probes-20261221-partial.sqlite`
  (integrity ok, sha256 checked on both sides), verified backup `backups/api-20261221T124813Z-before-probe-merge.sqlite`,
  `merge` → 128,771 torrents, 1,541 probes; Pi now 162,986 torrents, 9,004 probes (5,456 ok, 2,772 no_peers, 750 error,
  26 no_video), quick_check ok, `/api/profiles` 200 in 0.10 s before and 0.24 s after.
- Featured refresh 2026-12-21 (user: featured titles are current, new releases appear): the Pi's 113 featured rows
  (`featured_rank`) copied to `featured-src.sqlite`; `catalog --from` it into a separate `torrent-probes-featured.sqlite`
  (108 released titles, 3,867 torrents, 792 new), known probes copied from `torrent-probes.sqlite`, then `probe
  --concurrency 4` next to the 2025 run (`infra/data/run-featured-20261221.sh`): 150 probed, 135 ok. Same merge steps,
  backup `backups/api-20261221T184336Z-before-featured-merge.sqlite`; `merge` → 792 torrents, 202 probes; Pi now
  163,778 torrents, 5,644 ok probes, quick_check ok, `/api/profiles` 0.10 s. Repeatable for any id list this way.
- Review 2026-12-22 (6 titles: 3 featured, Sinners, Superman, The Karate Kid 1984): most sources still read "Idioma sin
  indicar". Causes: (a) untagged tracks (The Odyssey's two top-seeded `?:aac`); (b) not reached or not merged; (c) ours:
  the API attached probes only to the live title search, so The Odyssey's three verified `La Odisea [Esp]` never showed;
  largest-first probed REMUXes while the top-seeded sources (YTS, WEB) the drawer plays stayed unprobed.
  Decided (user): the API also returns the title's probed torrents the search misses (last known seeds); the queue is
  now per title × declared language (Spanish, English, Russian, none; quality dropped), most seeded first
  (`--per-group N`, default 1): one verified, watched source per wanted language is enough. A finished probe no longer
  fills a slot unless it is the most seeded (old largest-first probes stay). Workstation DB 2026-12-21: 21,066
  title×quality×language groups (15,308 with an unprobed top) → 9,952 title×language groups (7,541).
  Discarded: keeping largest-first (finds more languages, but not the ones played). Deferred: name markers for
  Italian/Ukrainian/Portuguese (user: not a priority).
  Deployed 2026-12-22: API on the Pi (`f3fd343`; The Odyssey now offers its three `La Odisea [Esp]`, drawer Español ✓×4,
  `/api/profiles` 0.02 s); local `api` image rebuilt, so the running `run-20261221.sh` takes the new queue from its next
  round (dry run: 7,706 slots, e.g. Superman `WEB DL BONE` 1,087 seeds, Karate Kid 1984 YTS 1080p 231 seeds). Merge
  2026-12-22 09:15 CET: snapshot `torrent-probes-20261222T081457Z.sqlite` (integrity ok, sha256 checked on both sides),
  verified backup `backups/api-20261222T081457Z-before-probe-merge.sqlite`, `merge` → 0 torrents, 9,017 probes; Pi now
  163,778 torrents, 12,940 ok (3,360 no_peers, 1,872 error, 51 no_video), quick_check ok, `/api/profiles` 0.04 s.
- Third run 2026-12-24 (user: recent years first, 2026 back to 2020): the previous run stopped 2026-12-23 15:18 with 2025
  catalogued but 1,350 of its 1,991 title×language slots unprobed (2026: 585). `infra/data/run-20261224.sh` probes one
  year at a time (2025, 2026, then 2024 → 2020) in `torrent-probes-y<year>.sqlite`, merged into `torrent-probes.sqlite`
  after each year, while RarBg cataloguing of 2024 → 2020 runs alongside. `--concurrency 12`: ~12 probes/min in the first
  4 min (45 of 46 ok) vs ~9/min with 8. Older years stay queued in the main DB. Rerun the script to resume. 2026 was
  catalogued 2026-12-18 and is not rescanned.
  Finished 2026-12-25 03:18: 7,309 new ok probes (local DB 23,625 ok, 325,751 torrents, quick_check ok). Resolved
  title×language slots: 2026 2,468/2,583, 2025 1,860/1,991, 2024 1,527/1,657, 2023 1,282/1,427, 2022 1,181/1,374,
  2021 1,040/1,210, 2020 902/1,058; the rest are almost all no_peers/error waiting for their retry date.
  RarBg answered 429 to 6,240 `catalog` attempts (the runner retried every 5 s; cataloguing 2020 took 11 h instead of ~1).
  No title was skipped (the cursor only advances on success). The runner now waits 5 min after a failed or finished batch.
  Merged into the Pi 2026-12-27 09:29 CET: snapshot `torrent-probes-20261227T082608Z.sqlite` (integrity ok, sha256 checked on
  both sides), verified backup `backups/api-20261227T082608Z-before-probe-merge.sqlite`, `merge` (67 s) → 162,458 torrents,
  13,202 probes; Pi now 326,236 torrents, 23,710 ok (4,751 no_peers, 2,912 error, 52 no_video), 10,746 titles with a verified
  torrent, quick_check ok, `/api/profiles` 0.01 s. DB 239 MB of the then 300 MB cap (`providers.json` `maxBytes`, raised to 600 MB 2026-12-28): over it,
  `prune` deletes the least popular `media` rows, not torrents.
- Fourth run 2026-12-28 23:48 (user: next ten years, 2019 back to 2010): `infra/data/run-20261228.sh`, same scheme.
  Intermediate merge into the Pi 2026-12-29 07:35 CET (user request; 2019 and 2018 finished, 2017 catalogued): snapshot
  `torrent-probes-20261229T063256Z.sqlite` (integrity ok, sha256 checked on both sides), verified backup
  `backups/api-20261229T063256Z-before-probe-merge.sqlite`, `merge` (77 s) → 104,556 torrents, 2,679 probes; Pi now
  430,792 torrents, 25,518 ok (5,376 no_peers, 3,158 error, 52 no_video), 12,261 titles with a verified torrent,
  quick_check ok, `/api/profiles` 0.05 s. DB 271 MB; the Pi still runs the 300 MiB cap (315 MB): deploy the 600 MB cap
  (`81929fc`) to `sync` before the final merge, or `prune` will delete titles.
  RarBg also caps requests per day (429 `scope: day`, `x-ratelimit-limit-day: 10000`, reset 00:00 UTC): the run hit it
  2026-12-29 ~12:45 CET at 630 titles of 2013 and resumes by itself after the reset. Plan ~5 catalogue years per day.
  Finished 2026-12-30 07:55 CET: 7,018 new ok probes (2019 926, 2018 882, 2017 759, 2016 773, 2015 729, 2014 705, 2013 587,
  2012 566, 2011 570, 2010 521), 1,810 no_peers, 1,010 error. Final merge into the Pi right after (600 MB cap deployed
  first): snapshot `torrent-probes-20261230T065537Z.sqlite` (integrity ok, sha256 checked on both sides), verified backup
  `backups/api-20261230T065537Z-before-probe-merge.sqlite`, `merge` (97 s) → 69,618 torrents, 7,147 probes; Pi now
  500,410 torrents, 30,728 ok (6,555 no_peers, 3,915 error, 53 no_video), 16,507 titles with a verified torrent,
  quick_check ok, `/api/profiles` 0.03 s, DB 302 MB. Next window: 2009 → 2000.
- Fifth run 2026-12-30 22:02 → 2026-12-31 10:31 CET (user: 2009 back to 2000): `infra/data/run-20261230.sh`, 10,833 titles.
  4,257 new ok probes (2009 531, 2008 512, 2007 475, 2006 482, 2005 441, 2004 376, 2003 391, 2002 371, 2001 345, 2000 333),
  634 no_peers, 507 error, 2 no_video. Merged into the Pi right after: snapshot `torrent-probes-20261231T093126Z.sqlite`
  (integrity ok, sha256 checked on both sides), verified backup `backups/api-20261231T093126Z-before-probe-merge.sqlite`,
  `merge` (106 s) → 56,853 torrents, 5,394 probes; Pi now 557,263 torrents, 34,985 ok (7,186 no_peers, 4,419 error,
  55 no_video), 19,860 titles with a verified torrent, quick_check ok, `/api/profiles` 0.03 s, DB 327 MB. Next: 1999 → 1990.
- Sixth run launched 2027-01-02 (user: 1999 back to 1990): `infra/data/run-20270102.sh`, 6,744 titles, same scheme. Pending:
  record results and merge into the Pi when it finishes.
- Workstation: full `scan`, `probe` in rounds; tune `--concurrency`. Then copy `torrent-probes.sqlite` to the Pi's
  `infra/data/`, take a verified backup, rebuild `api` (applies 0006), run `merge` there.
Verification: counts before/after merge, finished probes unchanged, `/api/profiles` latency, backup valid.

## Phase 3 — API, Phase 4 — Frontend
As in the approved plan: `/api/media/:imdb/torrents` adds optional `probe`; `?lang=` uses verified tracks;
`evaluateSource` treats `probe` as stronger evidence than names. Contract change in root `AGENTS.md`.

Requirement (user, 2026-12-18): languages belong to a torrent (one download), never to the title. Title-level
languages are computed by grouping its torrents and must always name the torrent (and quality/size) that has each
one; a language filter means "at least one torrent has it". A probe covers one file (`file`): packs assume all
episodes share tracks; multi-movie packs (1 of 225 so far, e.g. Matrix 1-4) are known for one movie only.

- `catalog` skips titles released after today (NULL date = legacy IMDb row, kept) and accepts `--since/--until`
  release-date windows, each with its own cursor (`sync_state` job `torrent-catalog:<since>:<until>`), so runs can go
  by release date. The default run keeps the old `torrent-catalog` cursor (offsets shift by the unreleased titles skipped).
- Requirement (user, 2026-12-18): a title opened before its torrents were probed is probed on the fly. Today only the
  torrent list is live (`/api/media/:imdb/torrents`); phase 3 queues those unprobed hashes first and the Pi probes them
  one at a time (its RAM allows a single probe, see phase 0).

- Real test 2026-12-18 (114 featured + 100 newest released movies = 187 titles, `infra/data/torrent-probes-test.sqlite`):
  `catalog` 187 titles → 4,622 torrents in 6 min (510 title+quality groups); `probe --concurrency 8` stopped by the user
  at 117 probes / 16 min: 110 ok, 4 no_peers, 3 error. `/ffp` 400 fell from 15 % to < 3 % with the in-place retries.
  Largest-per-group picks multi-language REMUXes (Spider-Man 42 GB: eng, spa, fre, ger, ita, hin, rus, por, tha) and
  Russian multi-dub releases. The user accepted the approach.
- Done 2026-12-21: added the language declared in the name to the sampling group (title × quality × declared language),
  because single-language releases ([Esp] 720p, Italian, Latino) are smaller and would never be picked.
  `declared(name)` uses the `languages.mjs` markers as `catalog.js` does; Latino and Italian names fall in the undeclared group.

- Phases 3-4 done 2026-12-19 as the grouped language flow (decision log: `frontend/ADR.md` "Grouped audio options").
  `/api/media/:imdb/torrents` adds `probe` (ok rows); the drawer ranks first probed track > name > secondary track.
  Not done: the on-demand Pi queue (opened titles and played torrents probed one at a time) and catalog `?lang=` by
  verified tracks.

## Open decisions
- Settled 2026-12-19: untagged audio proves nothing; an untagged first track plus a name declaration counts as the name's
  declared language (tier "probable").

## Usage (workstation, `infra/`)
```sh
mkdir -p data   # bind mount; Compose never creates it
docker compose build api
docker compose run --rm --no-deps -e DB_PATH=/data/torrent-probes.sqlite api node torrent-probe.mjs scan
docker compose run --rm --no-deps -e DB_PATH=/data/torrent-probes.sqlite api node torrent-probe.mjs probe --concurrency 8 --limit 500 [--per-group 1] [--min-seeds 5]
docker compose run --rm --no-deps -e DB_PATH=/data/torrent-probes.sqlite api node torrent-probe.mjs catalog --limit 500 --from /data/catalog-20261218.sqlite [--since 2026-01-01] [--until 2026-12-18]
```
`api` has DNS 1.1.1.1 (the ISP hides therarbg.to) and reaches TorrServer at `http://torrserver:8090` (`TORRSERVER_URL`).
