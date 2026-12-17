# TV Center capacity and hosting study

Date: 2026-12-17. Status: deployed to Pi, Pages and the Samsung TV on 2026-12-17 after explicit user authorization; 50-user capacity and electrical stability remain uncertified.

## Context, objective and scope

Context: GitHub Pages serves the static React application; a Cloudflare Worker and D1 serve metadata and shared user data; Raspberry Pi Nginx serves the local application, media and TorrServer. The Pi forwards `/api/` to the Worker. Video never passes through the Worker in this design.

Objective: choose the lowest total-cost architecture that can support approximately 50 concurrent users with explicit cost, performance, service quality, availability and recovery criteria.

Approach: inspect existing contracts, SQL and request frequencies; check current provider documentation; model browsing and playback separately; define the measurements needed before deployment. Natural footprint / tier 1 for this study: only this document. No runtime, schema, API, infrastructure or deployment changes.

Initial study verification: source inspection, official pricing/limits and an in-memory SQLite query-plan reproduction with 20,000 synthetic titles. No production load test, Raspberry Pi access, billing inspection or Internet speed measurement was performed. The repository is on `main`, one commit ahead of `origin/main`, with an existing untracked `.claude/` directory; those were left untouched.

## Evidence and assumptions

| Item | Evidence / status |
| --- | --- |
| Pi | `infra/ADR.md` records Pi 3 Model B Rev 1.2, aarch64, standard TorrServer MatriX.152 on 2026-12-15. Current hardware awaits confirmation. |
| Hardware limits | Pi 3 B specification: 1 GB RAM, 100 Base Ethernet, USB 2.0. These are hardware ceilings, not measured application throughput. |
| Backend | `backend/worker.mjs`, `data.mjs`, `media-repository.mjs`, `media-service.mjs`; no runtime dependencies. |
| Progress | `PlayerDialog.jsx` reports every 15 seconds of playback and on pause/end/close; each PUT checks the profile then upserts progress. Failed background saves are ignored by the UI. |
| Torrent status | Downloads and its dialog poll at five-second intervals after responses. These requests go to the Pi, not Cloudflare. |
| Catalog | Initial 20,000-title subset; response capped at 24. Up to 24 parallel Cinemeta fetches per catalog response; configured one-hour upstream edge cache and eight-second timeout. Torrent searches have a configured 60-second upstream cache. Actual hit rates are unknown. |
| Database | Media has vote and type/vote indexes. Name filtering uses `instr(lower(...))`; an ordinary name index would not resolve this substring search. |
| Public access | Optional Pi HTTPS entry uses Basic auth and DuckDNS. LAN port 8080 is deliberately unauthenticated. Public deployment/routing was not probed. |
| User isolation | Profiles, lists and sources are globally shared without authentication. Selecting a profile is not access control. Torrent mutations affect the shared server. |
| Observability | Worker configuration has `observability.enabled: false`. A user-provided dashboard screenshot supplies aggregate test-period metrics below; detailed per-route and D1 metrics remain unavailable. |
| Unknowns | Actual bill, ISP upload/download, CGNAT/IPv6 reachability, storage, cache configuration, power use, bitrate distribution, daily user-hours and number of simultaneous players. |

A connected user is not necessarily an active player. Provision for active user-hours and concurrent streams, not just open tabs. Examples below assume decimal network units, a 30-day month, direct playback and no transcoding. They are planning scenarios, not measurements.

## Current architecture and alternatives

```mermaid
flowchart LR
    B[Browser / Tizen] --> G[GitHub Pages: static frontend]
    B --> C[Worker + D1: catalog and user data]
    B --> P[Pi Nginx: HTTPS or trusted LAN]
    P --> T[TorrServer: torrent to HTTP video]
    P --> C
    C --> E[Cinemeta / torrent index]
    T --> S[Torrent peers]
```

| Option | Recurring platform fee | QoS / availability | Assessment |
| --- | --- | --- | --- |
| A. Keep Pages + Worker/D1 Free + Pi streaming | $0 if quotas remain within Free | Metadata is independent of home power/ISP when accessed from Pages; free quotas can interrupt API use. Pi page API still depends on Pi plus Cloudflare. | Original recommendation, superseded by the family-use decision below. |
| B. Pages + Pi API/SQLite + TorrServer | $0 hosting subscription with existing hardware and reachable home connection | API and video compete for RAM, CPU, storage and network; both fail on a home outage. Removes Cloudflare request/row quotas. | Selected direction for family use: avoid request quotas and subscriptions; use the Pi web entry and keep Pages as a static alternative. |
| C. Put frontend, API and streaming on Pi | Same as B | Even initial application delivery depends on home availability; larger exposure and maintenance burden. | No cost advantage while Pages is free. |
| D. Keep split design, optionally use Workers Paid | Minimum $5/month before tax, subject to usage | More API headroom; no improvement to Pi streaming capacity. | Comparison only: project instructions currently require Free. A paid switch needs an explicit policy decision. |

No dual-write database, cluster, Kubernetes, separate cache service or transcoding service is proposed. They do not address the first limits with the smallest operational footprint.

## Costs and total cost of ownership

Provider prices checked on the study date:

- Workers Free: 100,000 inbound requests/day and 10 ms CPU per invocation. Network waiting time is distinct from CPU time. Paid starts at $5/month, including 10 million requests and 30 million CPU ms/month, with metered excess [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/).
- D1 Free: 5 million rows read/day, 100,000 rows written/day, 5 GB aggregate account storage. Exceeding daily query limits causes errors. Rows scanned count even when few results are returned; index updates can increase write accounting [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).
- Individual Free D1 database limit: **500 MB**, not 5 GB. Time Travel retention is seven days on Free [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).
- GitHub Pages: public repositories are supported on GitHub Free; 100 GB/month soft bandwidth limit and 1 GB published site limit [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

These are account limits: other applications and maintenance jobs may consume the same allowance. Upstream artwork subrequests are not additional inbound Worker requests; they still have latency and resource limits.

Monthly TCO should be evaluated as:

`platform fees + incremental electricity + connectivity upgrade + backup storage + hardware amortization + maintenance hours × hourly value`.

For an assumed average **5–10 W total Pi setup** at **€0.30/kWh**, electricity is `W / 1000 × 720 × tariff` = **€1.08–€2.16/month**. This is an illustrative tariff and power range, not a local electricity-price claim or a measurement; disks/router/UPS may add consumption. If the Pi already streams 24/7, much of this cost exists under both A and B. API migration adds its incremental power use, rather than saving the full device bill.

An illustrative €120 equipment expense amortized over 36 months is €3.33/month. One maintenance hour/month valued at €20 adds €20/month. Neither number is a product quote. Even a small increase in operations can outweigh a low cloud subscription, and the current Free configuration has no subscription to eliminate.

Static JS/CSS are about 332 KiB on disk before HTTP compression, excluding fonts/HTML. At an assumed 0.5 MB per complete frontend load, 50 users loading four times daily produce about 3 GB/month; externally hosted posters do not count as Pages asset bandwidth. Measure actual transferred bytes before treating this as a forecast.

## Observed Cloudflare usage supplied after the initial assessment

The user supplied a dashboard screenshot for **Dec 15–Today**, displayed in GMT+1, and explained that the period includes development/testing. The screenshot reports:

| Metric | Observed value | Interpretation |
| --- | --- | --- |
| Total requests | 803 | Aggregate for the selected interval, not a daily total or a requests/second rate. |
| Worker invocations | 817 | Separate dashboard metric; do not add to requests or assume the unexplained difference is additional client traffic. |
| Workers errors | 0 | No Worker errors recorded by this panel; does not establish zero HTTP/API failures or uninterrupted playback. |
| CPU time P90 | 6 ms | CPU execution percentile, not end-to-end response latency. Does not establish p99 or maximum CPU use. |
| Cache hit rate | 0.00% | Dashboard-reported cache metric; does not by itself establish the hit rate of Cinemeta/torrent subrequest caching or the browser memory cache. |
| Build minutes | 0 | Not evidence of runtime capacity or total application hosting cost. |

Relative to the 100,000/day Worker allowance, **803 is 0.803% of a single day's request budget**, although it spans the selected multi-day period. This comparison indicates low current request volume; it is not the measured daily utilization. There is no evidence here of a request-quota reason to migrate immediately. Percentage increases versus the prior period are not capacity saturation metrics.

At the study date, interpreting Dec 15–Today as two to three days gives a rough order of **268–402 requests/day**, but exact interval bounds are unavailable and testing is not a representative user workload. Do not extrapolate this sample linearly to 50 users without the number of active users, playback hours and request mix.

The 6 ms P90 is below the documented 10 ms Free per-invocation CPU limit, but subtracting percentiles from a hard limit does not give a capacity guarantee. Measure CPU p99/max and execution-limit failures before claiming headroom. Waiting for D1/upstream responses can produce slow requests with little CPU use.

The screenshot contains no D1 row-read/write/storage metrics. Consequently it neither confirms nor dismisses the catalog-scan risk. The next useful evidence is D1 daily row reads/writes, database size and costly-query metrics for the same dates, followed by API latency and actual player-hours. These metrics do not require an immediate migration for current load. The subsequent family-use decision nevertheless selects self-hosting to remove request quotas without a subscription.

## API and database capacity

Progress PUT rate is `active players / 15`. For 50 active players this is about **3.33 PUT/s** on average. Timers may align into bursts; pause, close, lists and navigation add traffic.

| Daily playback at 50 concurrent players | Player-hours/day | Progress PUT/day | Write allowance with illustrative 2x accounting factor |
| --- | --- | --- | --- |
| 2 hours | 100 | 24,000 | 48,000 |
| 8 hours | 400 | 96,000 | 192,000 |
| 24 hours | 1,200 | 288,000 | 576,000 |

The 2x factor is a sensitivity scenario for table/index write accounting, not an observed D1 metric. Obtain actual `meta.rows_written` for new rows and repeated upserts. Each request also reads its profile, and other routes/imports consume rows.

With no other traffic, 100,000 Worker requests represent approximately **416.7 player-hours/day** at the current save cadence. Reserving 30% for other operations lowers that theoretical budget to 291.7 player-hours/day. At 2x row-write accounting the analogous 70,000-write budget is 145.8 player-hours/day. These are budgets, not supported-user guarantees. A burst of 50 players for two hours may fit progress alone; 50 continuously active players cannot fit Free as currently implemented.

Cross-origin JSON PUT requests may need OPTIONS preflights. The Worker advertises a one-day preflight cache, but browser caps and changing resource paths affect reuse. Count actual OPTIONS in traffic; do not assume one per PUT or zero. Pi same-origin proxy traffic has a different preflight profile.

### Catalog scans are a separate quota risk

An in-memory SQLite reproduction applying `0004_media.sql` and 20,000 synthetic titles produced `SCAN media USING INDEX media_votes` both for the default catalog and an unsuccessful name search. The default query can stop after its first 24 matching entries. A missing-name search must inspect all titles; its small/empty response does not imply a cheap query.

At approximately 20,000 rows inspected per worst-case search, **250 such searches/day** equal the 5-million-read allowance before other traffic or additional index accounting. With a 30% reserve, budget approximately **175/day**. Fifty users performing five distinct unsuccessful searches each can reach that raw limit. This is a conservative scan scenario; actual D1 `rows_read` must confirm the count. It is not a forecast that every search scans 20,000 rows.

The browser's ten-minute memory cache does not share results across users. Upstream Cinemeta caching does not remove the media SQL query. Before considering a move, measure queries and evaluate short shared caching of public catalog responses plus query/search improvements preserving substring semantics. Never shared-cache profile data indiscriminately. These are follow-up options, not changes made by this study.

### External dependencies and concurrency

A cold burst of 50 catalog loads can request up to **1,200 logical poster lookups** before upstream/cache coalescing. A catalog response waits for all its poster promises, so a failed/slow artwork service can delay it toward the eight-second timeout despite the optional poster field. Runtime connection limits can add queueing; 24 promises do not imply 24 simultaneous network connections. Count upstream latency, hit rate and per-route p95/p99.

If all 50 clients remain in Downloads, five-second polling is about 10 requests/s per active polling loop; list and detail loops can overlap. This load is on TorrServer/Nginx and may continue beneath a player. Capture the actual active loops before sizing or adjusting them.

## Video capacity: the dominant hard limit

For unicast playback: `required HTTP payload = stream count × average bitrate`.

Provision at most 70% sustained utilization as a planning margin for peaks, protocol overhead and competing traffic; this 70% rule is a chosen engineering assumption. P2P seeding/upload consumes additional uplink capacity and needs its own budget.

| Assumed bitrate per stream | 50 streams payload | Link provision at 70% utilization | Data for two hours | Data for two hours daily, 30 days |
| --- | --- | --- | --- | --- |
| 4 Mb/s | 200 Mb/s | 286 Mb/s | 180 GB | 5.4 TB |
| 8 Mb/s | 400 Mb/s | 571 Mb/s | 360 GB | 10.8 TB |
| 12 Mb/s | 600 Mb/s | 857 Mb/s | 540 GB | 16.2 TB |
| 25 Mb/s | 1,250 Mb/s | 1,786 Mb/s | 1,125 GB | 33.75 TB |

Bitrates are examples, not resolution guarantees. Use measured average and peak rates of representative files, including audio. No adaptive bitrate or transcoding exists in the current playback path.

A Pi 3 B has [100 Base Ethernet and 1 GB RAM](https://www.raspberrypi.com/products/raspberry-pi-3-model-b/). With an illustrative 70 Mb/s HTTP payload budget on that interface, network-only planning ceilings are **17 / 8 / 5 / 2 streams** at 4 / 8 / 12 / 25 Mb/s. Actual capacity can be lower because of TLS, P2P, storage, CPU, bursts and memory; these numbers are not a benchmark. Fifty streams at 4 Mb/s already exceed its wired interface. Wi-Fi is not a reliable capacity workaround.

For Internet viewers, home uplink is another ceiling. For LAN viewers, uplink is not the video egress limit, but the Pi NIC and Internet download from peers still matter. A useful bound is:

`N <= floor(min(home upload after other traffic, usable Pi egress) / per-stream bitrate)`

Use the upload term only for external viewers. Budget download capacity separately for unique uncached torrents, and allow for seeks/readahead. Reusing the same torrent may share peer/cache work but still requires one outgoing HTTP stream per viewer.

Memory must be modeled per active torrent/reader using observed TorrServer settings. As a sensitivity example, 50 independent caches of 32 MiB require 1.56 GiB before OS/application overhead; 32 MiB is not an asserted TorrServer default. An SSD improves persistence and disk behavior but does not fix a 100 Mb/s interface or a slow uplink. Disk capacity must include SQLite, backups, logs and measured torrent cache use; do not assume TorrServer stores whole videos.

Result: **50 browsing users are a plausible API workload with quota/query work and validation. Fifty simultaneous Internet or LAN video streams are not a credible target for the documented Pi 3 B at the example bitrates. Moving the API cannot fix that limit.**

## Availability, recovery and security

Moving the API to the Pi removes Cloudflare from that request path, but makes metadata and progress depend on power, router, ISP, DNS/TLS, Pi OS and local disk. Keeping Pages preserves static application delivery; keeping Worker/D1 also preserves an independent data service. Existing Pi-hosted `/api/` traffic still fails if the Pi is down. Neither layout guarantees third-party indexes or torrent peers will remain available.

Do not invent an availability percentage from provider branding. As a modeling example only, serial dependencies each with 99.5% availability yield `0.995^3 = 98.51%` for three independent dependencies, roughly 10.75 hours unavailable per 30-day month. Real failures can be correlated. A 99.5% monthly target allows **3.6 hours** unavailable; 99.9% allows **43.2 minutes**. There is no measured end-to-end availability or contractual SLA established here.

For self-hosting, use persistent SQLite on reliable storage, foreign keys, busy handling and a measured WAL/checkpoint policy. Use SQLite-aware consistent backups rather than copying only a live database file. Keep an encrypted backup outside the Pi and test restore. A daily backup gives an RPO up to 24 hours; a 15-minute RPO requires an appropriately frequent consistent backup/replication process. D1 provides seven-day point-in-time recovery on Free; independent exports remain useful [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).

Public Pi access needs confirmed IPv4 forwarding or working IPv6 routing; CGNAT can prevent inbound IPv4. HTTPS renewal, DNS updates and reboot recovery need monitoring. Current Basic auth protects the public Pi entry, but not the separately reachable Worker, and does not provide per-profile permissions. The current torrent POST proxy also exposes mutations outside the UI. Before opening to 50 mutually untrusted people, choose access control and abuse limits appropriate to them; trusted household users are a different scenario.

GitHub Pages calling a migrated Pi API needs an HTTPS endpoint and explicit compatible CORS/authentication. Existing torrent CORS allows only local-widget origins, not arbitrary Pages requests; `torrServerUrl` rejects URL credentials. The public Basic-auth entry is not a proven cross-origin Pages playback solution. Serving the frontend from the authenticated Pi origin is the simpler existing access path, at the availability cost above. Test actual Tizen behavior.

Do not plan to carry the video through a free Cloudflare proxy/Tunnel to bypass upload/NIC limits. It still traverses the home connection, and Cloudflare documents restrictions for video/large-file delivery on those services [Tunnel FAQ](https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/). An API-only proxy/tunnel has a different traffic profile and should be assessed separately if needed.

## Acceptance criteria and validation plan

The following are proposed engineering targets, not observed performance or provider promises.

| Dimension | Proposed acceptance target | Evidence needed |
| --- | --- | --- |
| Workload | 50 concurrent sessions with declared mix: browsing only, 5 players, then 50 players if hardware permits | Record duration, player-hours, distinct torrents, LAN/WAN split, bitrate and seek patterns. |
| API responsiveness | Warm profile/list/progress p95 <300 ms and p99 <1 s from the intended client network | Per-route end-to-end latency and error rates, including writes under video load. |
| Catalog responsiveness | Warm catalog p95 <1 s; cold catalog p95 <3 s | Separate DB time from poster/index time; inject an artwork timeout and verify useful behavior. Current timeout path may fail this target. |
| API correctness | <0.5% unexpected request failures; no lost acknowledged writes or cross-profile corruption | Restore/reload after saves; compare expected and persisted entries across clients. Include errors hidden by optimistic UI. |
| Video QoE | Warm, healthy-source start p95 <5 s; cold start target <15 s; rebuffer time <1%; successful starts >99% | Instrument browser playback with seeded/licensed fixtures, cold/warm cache, same/distinct torrents, seek bursts. Live peer availability cannot be guaranteed. |
| Resource headroom | Sustained CPU <70%, >=20% RAM available, >=20% disk free; no OOM or thermal throttling; network within declared budget | Record CPU, RSS/cache, disk latency, temperature/throttling, interface throughput and P2P upload during soak. |
| Free-plan headroom | Typical and forecast peak-day request/read/write/storage usage below 70% of applicable limits | Worker counts including OPTIONS, CPU time, D1 row metrics, DB size and catalog refresh allowance. |
| Availability | Initial target 99.5% monthly for API and separately for playable service | External synthetic checks over 30 days; count partial service failures and scheduled downtime consistently. |
| Recovery | API restart <5 min; documented restore RTO <=2 h; persisted-data RPO <=24 h initially | Restart containers/Pi, simulate unavailable peers/upstreams, and restore an off-device backup to a clean instance. |
| Client compatibility | Current Tizen playback, remote navigation, subtitles, HTTPS/auth/CORS, seek/resume remain functional | Physical TV check plus browser checks; HTTP load generators cannot prove playback compatibility. |

Execute tests on an isolated environment with synthetic profiles and licensed video fixtures. Do not generate destructive writes or uncontrolled torrents against production. A load generator holding 50 HTTP sockets does not prove that 50 browser players decode, seek and remain unbuffered.

Suggested sequence:

1. Collect 24–72 hours of current traffic and resource metrics; confirm hardware, storage, public routing and ISP throughput at busy times. Produce per-route D1 scan/write cost and actual player-hours.
2. API test at 1, 10, 25 and 50 simulated users; include distinct failed-name searches, writes, initial-load bursts and slow metadata. Budget D1 quota before running tests; use local fixtures or staging for repeated scans.
3. Video test at 1, 5, 10, 25 and 50 actual streams only while resource limits allow. Test same-torrent and distinct-torrent loads; stop when headroom or QoE targets fail. Do not force 50 on hardware already failing at 5 or 10.
4. Mixed two-hour soak at the proposed supported load, then a 24-hour soak with bounded fixtures; test reboot, network/upstream failure and backup restoration.
5. Accept only the measured supported mix. If the business target is 50 actual streams, upgrade the measured bottleneck and repeat; API relocation is a separate decision.

## Migration scope and effort if self-hosting is selected

Moving the backend is not just changing `proxy_pass`: it currently relies on Worker execution, D1 bindings and Cloudflare-specific fetch cache options. Those cache options do not reproduce the edge cache on a normal local runtime.

Provisional implementation footprint: backend HTTP/runtime entry and D1-to-SQLite boundary; both repositories and migration execution as needed; backend integration tests; `infra/compose.yaml`, Nginx API upstream, health/restart and persistent volume; platform frontend configs only where the public API origin changes; backend/infra guides and an ADR. Keep all existing IDs, JSON fields, routes, error handling, body limits and storage keys. Changing `apiBase` changes the browser's profile-selection storage namespace; existing selections may need reselecting.

| Work | Estimate for one developer |
| --- | --- |
| Runtime/SQLite compatibility, persistent storage, migration execution, integration coverage | 8–16 hours |
| API routing, HTTPS/CORS/auth path, backup/recovery setup | 4–8 hours |
| Data export/import rehearsal, parity checks, load/TV checks, rollout/rollback guide | 8–16 hours |
| Total | **20–40 engineering hours**, plus soak/observation time |

These are planning estimates, not a quote. New per-user authentication, hardware replacement, ISP changes and fixing unrelated defects are excluded and need separate sizing.

Cutover must pause writes or reconcile them explicitly, export consistent D1 data, import every table/index, compare counts/IDs and representative lists/progress, then switch the endpoint. Keep D1 intact during the rollback window. Repointing back after local writes without transferring the delta would lose those updates. Do not dual-write by default or assume DNS rollback reconciles databases.

## Decision log and recommendation

- **Selected direction:** Pi-hosted API and SQLite with the existing HTTPS Pi web entry as the family access point. GitHub Pages remains a static catalog alternative. The user explicitly selected this access model after retracting an accidental choice of Pages as the main entry.
- **Decision replaced:** the initial recommendation to retain Cloudflare Free based on current low usage. The user's priority is a hobby/family service without request quotas or a subscription, rather than reducing an existing bill. Current usage evidence and capacity calculations remain valid.
- **Retained:** existing HTTP contracts, validation, IDs, persisted fields, static browsing, direct video playback, trusted-LAN access and public Pi Basic auth. No new cross-domain login or individual profile authentication.
- **Discarded:** consolidating the frontend exclusively on the Pi, proxying video through Workers, dual writes, adding Redis/Postgres, and treating API relocation as a solution for 50 videos.
- **Pending deployment measurements:** storage, ISP throughput, live public connectivity and actual stream count. These gate capacity and rollout, not isolated development of the local API.
- **Implementation gate:** approve the implementation plan, record the distribution/runtime decision in `infra/ADR.md`, validate the ARM64 runtime, and rehearse data cutover and recovery. The original planning task made no runtime changes. The implementation and verification record below supersedes that planning-only state; production cutover remains separate.

## Worktree implementation plan

### Target behavior and limits

The family opens the existing authenticated HTTPS Pi URL, selects the same profiles, edits lists/sources, searches the IMDb catalog, plays via TorrServer and resumes saved progress. The LAN Pi URL and packaged Tizen client retain their supported local access. API traffic and persistence stay on the Pi. Pages opens directly into the existing static torrent catalog with no configured backend and no calls to the retired Worker; profiles, shared custom sources and the imported IMDb catalog are available through the Pi application. Existing Pi-origin profile-selection keys remain unchanged. The Tizen API origin will change, so its selected profile may need reselecting; profile data is retained.

Target: 50 concurrent API sessions with an explicitly bounded workload, while a separately measured number of videos plays. No promise of 50 simultaneous video streams on Pi 3 B. No UI redesign, new per-person login, schema redesign, new runtime dependencies, transcoding, subscription or production traffic tests during development.

Classification: the implementation crosses a runtime/distribution boundary (tier 4), requiring the accepted plan and an ADR before code changes. This document contains the plan; it is not an authorization to deploy or mutate D1.

### Phase 0 — freeze interfaces and the development base

Context: current `main` is `7c535e5`, two commits ahead of `origin/main`, as inspected after the user's access choice. Other worktrees already exist for `worktree-series-module` and `design/series-grouping`; do not move, merge, delete or reuse them. `.claude/` and this study are untracked. Local `main` changed during planning; freeze the actual agreed base at execution time rather than assuming an old SHA or resetting the checkout.

Objective: all parallel streams work against one concrete contract and one base commit.

Approach / budget: the integrator owns this document and `infra/ADR.md`; a planning checkpoint commit is made only when committing is authorized. Confirm the current base and inspect any intervening changes before branching. Record these implementation contracts:

- Runtime: Node.js 24 in an ARM64 container; API listens on `0.0.0.0:8787` inside the Compose network, with no published host port. Prove the chosen pinned image runs `node:sqlite` on the actual Pi before relying on it.
- Existing `worker.fetch(Request, env)` remains the HTTP/validation entry during compatibility and rollback. `env.DB` provides only the `prepare/bind/all/first/run` subset already exercised in `worker.test.mjs`. Extract the small existing adapter into production SQLite code; do not build a generic D1 emulator or rewrite repositories.
- Database path `/data/tv-center.sqlite`; bind persistent data from ignored `infra/data/` so host backup tools can access it. User tables are `profiles`, `list_items`, `sources`, `progress`, `media`; export/import must preserve all fields, timestamps, legacy household keys and indexes. Cloudflare system tables are not part of the application import.
- Fresh SQLite databases apply existing numbered migrations transactionally with a local applied-migration ledger. Imported databases are validated against the existing schema and marked at the matching migration version; do not run `CREATE TABLE` migrations again or silently accept an incompatible schema.
- Preserve the existing 8 KiB streaming JSON limit in the HTTP bridge, CORS allowlist, error envelope and Spanish messages. Do not buffer an unbounded Node request before validation.
- Keep existing upstream cache durations through a small bounded in-process cache for fixed-host public metadata only, if needed to replace `cf` fetch caching. No user-data caching. Cache failures must allow retries; verify timeouts and eviction.
- Use existing Basic auth on the public Pi entry. Keep 8080 trusted-LAN only. Packaged Tizen uses the Pi LAN API and its authorized local-widget origins. Pages sets `apiBase` empty and must not retain an accidental relative API fallback request.
- During cutover/rollback both the old Worker and the local API need a reversible write-freeze mechanism covering every mutating route. The runtime owner implements/tests the minimal maintenance guard; reads remain available. No writes may continue on the old endpoint after the Pi becomes authoritative.

Verification: one recorded base SHA, ADR, agreed paths/ports/interfaces and a successful ARM64 Node/SQLite smoke check. Missing Pi access blocks this hardware gate and deployment, but does not prevent local development after the interface agreement.

### Worktree layout and ownership

The following commands are the setup recipe, not commands already executed. Run after reviewing/freezing local `main` and making the authorized planning checkpoint. Use the same initial integration ref for all three branches before any integration commits:

```sh
git worktree add -b migration/pi-integration /tmp/tv-center-pi-integration main
git worktree add -b migration/pi-runtime /tmp/tv-center-pi-runtime migration/pi-integration
git worktree add -b migration/pi-infra /tmp/tv-center-pi-infra migration/pi-integration
git worktree add -b migration/pi-data /tmp/tv-center-pi-data migration/pi-integration
```

| Worktree / owner | Exclusive files | Deliverable |
| --- | --- | --- |
| `pi-runtime` | `backend/server.mjs`, `backend/sqlite.mjs`, runtime tests, `backend/package.json`, its lockfile only if genuinely required, `backend/worker.mjs`, `backend/worker.test.mjs`, `backend/media-service.mjs`, a minimal upstream-cache module/test if required | Real HTTP server reusing current routes and production SQL; persistent SQLite; migration tracking; maintenance guard; preserved upstream behavior. |
| `pi-infra` | `backend/Dockerfile`, `backend/.dockerignore` if required, `infra/compose.yaml`, `infra/nginx.conf`, `infra/.env.example`, root `.gitignore`, `infra/scripts/backup.mjs`, `infra/scripts/backup.test.mjs` | Internal API service, persistent path, restart/health checks, unchanged video proxy, safe backup and restore runbook inputs. |
| `pi-data` | `backend/scripts/migrate-pi.mjs`, `backend/migrate-pi.test.mjs`, isolated synthetic migration fixtures | D1 export-to-local import/validation and rehearsed reverse transfer; preserve identities, JSON and timestamps; fail safely on partial/mismatched imports. |
| `pi-integration` | `frontend/config/remote.js`, `frontend/config/rpi.js`, `frontend/config/tv.js`, `frontend/config.test.mjs`, targeted frontend source/tests only for proven static fallback gaps; generated assets and root `index.html`; relevant root/stack `AGENTS.md`, backend/infra README, `infra/ADR.md`, this study | Merge ownership, final platform wiring, documentation, generated build and end-to-end verification. |

File names for new modules are provisional but ownership is exclusive. A stream needing another owner's file reports the contract issue to the integrator instead of editing it. No frontend assets are generated on the three contributor branches. No stream changes old migrations or either SQL repository without a demonstrated adapter incompatibility and an updated budget.

Parallel workers use separate SQLite files, temporary directories and test-server ports (dynamic ports in tests where practical); no shared `.env`, secrets, D1 database, Docker project name or production TorrServer volume. If Compose previews run concurrently, assign a unique project name and non-production paths/ports. Worktrees share Git refs/objects, but each owner stays on its assigned branch and working directory.

### Phase 1 — three parallel development streams

**A. Runtime and SQLite (8–14 hours).** Context: the HTTP handler already uses Web Request/Response and tests execute production SQL against SQLite. Objective: unchanged API behavior over real Node HTTP with persistent local data. Implement a minimal Node HTTP bridge, reuse the existing D1-result adapter, enable foreign keys, choose WAL/busy handling and migration tracking, handle disconnects/timeouts, drain HTTP before database close, preserve caching/error behavior and support write freeze. SQLite APIs are synchronous: keep one process initially and measure event-loop stalls before adding workers or connection abstractions [Node SQLite documentation](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html).

Verification: existing backend tests pass, supplemented by real HTTP checks for malformed/oversized streamed bodies, OPTIONS, disallowed origins, storage failure, create/save/restart/reopen, import schema recognition and freeze rejection of all mutation routes. Repeated startup must not reapply migrations or lose data. Cold upstream failure must preserve the existing useful response/error contract.

**B. Infrastructure and recovery (4–8 hours).** Context: existing Pi Nginx forwards `/api/` to Cloudflare and public TLS/auth wraps the same LAN server. Objective: route to a persistent local service without breaking video or trusting an exposed API port. Add the Node container, ignored data/backup paths, non-root write permissions and restart/health checks using existing API routes (including a DB read). Replace only the API upstream, retain API path/query and existing external TLS/auth. Retain Docker DNS re-resolution so API container recreation does not strand Nginx on an old IP; static startup resolution must not unnecessarily block static/media delivery when API is unavailable. Backup uses SQLite's consistent-backup facility and a temporary output promoted after validation; retention never removes the last successful copy before a new valid backup exists. Restore is offline and retains the replaced DB until verification.

Verification: `node --test infra/scripts/backup.test.mjs`, ARM64 build/run, Compose config, Nginx syntax, unauthenticated public 401/authenticated 200, no published backend port, API recreation/DNS recovery, media Range 206, streaming/subtitle proxy regression and local backup/restore integrity check. Record the host schedule and off-Pi copy destination; a backup only on the Pi does not satisfy recovery acceptance. No live secret or disk path goes into Git.

**C. Data transfer and parity (6–10 hours).** Context: D1 owns all five application tables, including the imported catalog; existing migrations are not an export of current data. Objective: reproducible import and reverse-transfer preparation without changing IDs or silently overwriting a working DB. Use installed Wrangler for export commands; inspect a representative export for D1-specific statements. Build the smallest conversion/import/verification tool required, with temporary destination files and atomic promotion after checks. On failure retain the previous DB and report the stage. Re-running must refuse a nonempty target or validate an already-completed identical import, rather than duplicate data. The local runtime's ledger must recognize imported migrations through the agreed SQLite module/CLI contract.

Verification: synthetic data across all tables, legacy duplicate aliases, optional list metadata, progress per episode, timestamps, schema version, row/content parity, `integrity_check`, `foreign_key_check`, interruption and retry behavior. Compare rows by primary key, not count alone. Document/read-test the exported local data in a D1-compatible fixture and explicitly budget Free writes for a real reverse import; do not claim a production D1 restore until rehearsed within quota.

Dependencies: A and B implement against phase-0 contracts; B can validate Compose/rendering before A is merged, but API smoke checks wait for A. C can implement fixture/import checks independently; final runtime reopen tests wait for A. Each stream leaves a clean, reviewable commit sequence when committing is authorized, with its own focused checks and no production actions.

### Phase 2 — integrate and wire clients (4–8 hours)

Context: all streams meet their local acceptance checks. Objective: one integrated build where each client uses the intended backend and the original Worker remains available for a controlled rollback.

Approach: the integrator merges runtime, then data, then infrastructure into `migration/pi-integration`; contributor branches never merge each other. Use normal merges to preserve ownership/history rather than mixing cherry-picks and merges. Resolve conflicts in the integration worktree, rerun affected checks and request fixes from the owning stream. Then update platform configs: Pi remains `location.origin`, Tizen uses the existing LAN Pi base, Pages has empty API base. `App` already selects RarBg when `apiBase` is empty; check and fix only real residual calls (notably the constructed relative RarBg proxy fallback). Rebuild generated files once from the integrated source.

Verification: `npm test` in backend; frontend `npm ci`, `npm test`, `npm run build` on Node 24+; integrated Docker/HTTP persistence checks. Serve over HTTP at 390/1366/1920 px with TV UA, then physical Tizen: arrows, Enter, Escape/10009, profile/list/source edits, saved progress, seek/resume and subtitles. Confirm Pages makes no Worker or relative `/api/` requests and still searches direct sources; DNS-blocked direct RarBg may require selecting another static source after retiring its Worker fallback. No new UI is expected, but existing flows must remain usable.

### Phase 3 — capacity and recovery gate (4–8 hands-on hours plus soak)

Context: integrated stack works against synthetic data on staging/the Pi in an isolated project with separate storage and licensed fixtures. Objective: demonstrate the 50-session API target without hiding video contention.

Workload: 50 sessions, each issuing one catalog request/minute with controlled name/type variations; up to 50 simulated progress producers every 15 seconds (about 3.33 PUT/s); list/source mutations and initial-load bursts. These simulated saves do not represent 50 real video streams. Test warm/cold metadata separately with fixed upstream fixtures for repeatability; a small real-upstream sample measures external latency without a synthetic request flood. Run a small separately declared video workload, initially 1–3 representative streams, while repeating the API load; increase only within measured headroom.

Verification: existing study targets for per-route p95/p99, failure rate, data correctness and CPU/RAM/network headroom; include event-loop delays and SQLite busy errors. Run a two-hour mixed soak and a 24-hour bounded soak, restart/recreate the API/Pi, and restore an off-device copy. A failing threshold prevents claims of capacity and triggers a measured change; do not introduce concurrency machinery preemptively. Log active streams, bitrates and source health with every result.

### Phase 4 — controlled family cutover and rollback

Context: capacity, compatibility and restore gates have passed. Objective: transfer the only authoritative writer from D1 to SQLite with preserved data.

Approach: prepare versioned deploy artifacts and exact restore commands first; production actions require authorization at execution time. Check D1 read/write budget for export, maintenance and potential rollback. Enable Worker write freeze and verify old clients cannot mutate profiles/lists/sources/progress. Produce a final consistent export, import into the Pi with local writes frozen, compare schema and complete application content, then switch Nginx/Tizen config and publish the static-only Pages build. Enable writes on the Pi only after checking no client path still writes to D1. Retain D1 frozen, code and off-device snapshots during a minimum seven-day observation window; this is a rollback window, not a promise that both datasets stay synchronized.

Verification: same profile IDs, lists/sources/catalog and latest progress from two family devices; public auth and physical TV flows; new writes persist across restart; old Worker rejects writes. Check API failure reporting because the current UI ignores some background progress-save failures. Confirm backup scheduling and actual off-Pi copies.

Rollback before any local writes: return the proxy/client configuration to the old Worker and unfreeze it. Rollback after local writes: freeze both sides, back up authoritative SQLite, validate/transfer the delta or complete user-table snapshot into D1, compare data, then route clients back and enable only D1 writes. Restoration must fit Free quotas; if it does not, restore the previous Pi software with the authoritative local backup and postpone D1 rollback instead of losing recent writes or silently enabling Paid. Restoring database state alone never authorizes deleting progress created after cutover.

### Completion, estimate and cleanup

Estimated effort is **26–48 engineering hours**, including hands-on validation, plus elapsed soak and observation time. This refines the earlier 20–40-hour estimate by making static-client rollout, migration parity and integration explicit. Parallel development reduces waiting, not total work: roughly **3–5 working days** to an integrated candidate with sufficient staffing and working Pi access; a single developer takes approximately **4–7 working days**. The seven-day post-cutover observation window is additional. These are estimates, not measured durations or a delivery commitment.

Completion means family access works from Pi HTTPS and LAN/Tizen, Pages works as a static alternative, production user data is preserved, backups are restored successfully, and measured API/video limits are recorded. Worker/D1 deletion is a separate contraction step after the observation window and explicit authorization; keep portable exported data even then. No automatic volume removal, `docker compose down -v`, forced worktree cleanup or branch deletion. Remove only clean merged migration worktrees once their evidence and commits are retained; existing unrelated worktrees remain untouched.

## Implementation record — 2026-12-17

The user authorized executing the worktree plan. Base `7c535e5` was retained;
existing content/series worktrees and the main checkout were not changed by this migration.
Concurrent uncommitted frontend work appeared in main during verification; it is
left intact and is not included in this migration branch.

- `migration/pi-runtime`: `9c1e083`, `1366571`, Node HTTP bridge, SQLite adapter/ledger,
  maintenance guard and bounded upstream cache. Existing repositories/schema retained.
- `migration/pi-data`: `d429879`, atomic no-overwrite import and reverse SQL snapshot.
- `migration/pi-infra`: `d021b18`, `5d6b1bf`, `f03e3f5`, private API container, persistent
  data, runtime DNS proxy, pinned Node24 multiarch image, migration CLI and validated backups.
- `migration/pi-integration`, `/tmp/tv-center-pi-integration`: merged those branches,
  wired Pages/Pi/Tizen, rebuilt frontend assets and updated cross-stack instructions.

Verified evidence:

- 22 integrated backend tests pass using the pinned Node24 image on the development
  host; 2 backup tests pass, including live WAL and corrupt-snapshot refusal.
- 21 transferred backend tests pass on the actual Pi 3 B ARM64 with the built image
  (the separate IMDb importer test was not included in the transferred test subset).
- 75 frontend/Tizen tests pass and the production frontend build succeeds.
- A real D1 export imports into a new private local SQLite file with full row-content
  parity: 2 profiles, 5 list rows, 0 custom sources, 7 progress rows, 20,000 media rows.
  No exported user data or SQLite file is committed. This rehearsal is not a cutover
  snapshot; D1 still receives normal application writes.
- Real Chrome checks at 390/1366/1920 px, with Tizen UA at 1920, pass static Pages
  browsing/direct-source failure without local API or Worker calls, Pi API catalog,
  layout, arrows, Enter, Escape/Back10009 and no JavaScript exceptions. External
  source/metadata fixtures and an isolated local Node24 API were used. This is not
  a physical-TV or Internet-provider test.
- Real isolated Nginx tests pass API path/query proxying, Origin rejection/preflights,
  media Range206, torrent method limits, subtitle query rewriting, static delivery
  while API is unavailable and API recovery, including a changed container IP
  without restarting Nginx.
- D1 info before rehearsal export: 2,953,216 bytes, 27,526 rows read and 31 rows written
  in the preceding 24 hours. Wrangler export warned of possible temporary query
  unavailability; it completed successfully and did not alter application rows.

The 50-session ARM64 load test did **not** complete: the Pi rebooted and the SSH
connection was lost. Its temporary `/tmp` test source disappeared at reboot; the
stopped test container was removed. Original web/TorrServer restarted and the
family API answered HTTP200 afterward. No API upstream or production database
was switched. Do not treat this as a successful capacity measurement or as proof
of an application crash. The restart cause has not been established.

After reboot, `vcgencmd get_throttled` returned `0x50000`: historical undervoltage
and throttling flags, not proof of the specific restart cause. Docker also reported
that the Pi kernel cannot enforce container memory limits; the requested 192 MiB
cap was discarded. CPU quota was accepted. No further 50-session stress is justified
until power/system stability is resolved and resource observation is reliable.

Outstanding rollout gates: repeat the declared capacity test on a stable Pi,
complete the two-hour/24-hour mixed soak, test the physical TV/public HTTPS family
flows, rehearse off-device operational restore, then authorize final write freeze,
export and endpoint cutover. The development implementation is reviewable; the
production migration and 50-user capacity are explicitly not certified. No push,
production Worker freeze, D1 mutation, Pi checkout update or production container
replacement was performed.

Local functional load result (not Pi capacity): 50 synthetic sessions completed
350 requests in 45.7 seconds in the development-host Node24 container, limited to
0.75 CPU and 192 MiB, with 20,000 synthetic titles and fixed upstream fixtures.
All 50 final progress records matched; there were no HTTP failures. Per-route
p95/p99: profile creation 156/159 ms, catalog 488/505 ms, progress reads/writes
414/485 ms. Progress latency exceeded the proposed 300 ms p95 target during the
concurrent cold-start workload; this short test does not meet the capacity gate,
replace the mixed soak, or establish performance on the Pi. Raw local results
are in `/tmp/tv-center-local-load-results.json`; the figures above are the retained
review evidence. The final Node24 image also passes all 75 frontend/Tizen tests
and 22 backend tests; backup tests passed separately (2).

## Authorized deployment — 2026-12-17

The user explicitly requested pushing all work and updating the live system after
being informed of the interrupted Pi capacity gate. Proceed with preserved snapshots
and a frozen old Worker; this authorizes rollout, not a claim of 50-user capacity.
Integrate published content commit `7cdfa62` and regenerate assets; preserve both
the content evidence rules and the backend-free Pages fallback. The real Pi binds
8080 on `0.0.0.0`, requiring API_ALLOWED_ORIGINS for actual LAN/public origins.
Its ISP DNS resolves therarbg.to to localhost; API-only external DNS returned a
public address and upstream HTTP200. Keep TV/public-device verification and backup
results in the deployment record; do not remove D1 or TorrServer data.

Production build adjustment: Compose now uses only `backend/` plus the named
`backup` context (`infra/scripts/`). This supersedes the earlier repository-root
build context and keeps Pi certificate directories outside Docker traversal.

## Production deployment result — 2026-12-17

The user authorized publishing and updating the live system. Published `main` and
all four migration branches, preserving content commit `7cdfa62`. The integrated
frontend passes 96 tests after asset regeneration; backend 22 and backup 2 tests
pass. The Worker freeze dry-run passed before deployment.

- GitHub Pages entry, platform config and JavaScript bundle were fetched and
  compared with published main. Pages has no API base and remains static-only.
- Pi checkout updated and ARM64 API built using the restricted backend/backup
  contexts. Nginx now proxies `/api/` to the internal Node24 service. Exact browser
  origins are configured independently of the wildcard listen address; API-only
  external DNS preserves RarBg access despite ISP DNS returning localhost.
- Deployed the compatible Worker with persistent `READ_ONLY=1` (version
  `9af58ecc-47be-450b-a793-dc339884acaf`). Verified GET200 and POST/PUT/DELETE503
  before the final D1 export. D1 has not been deleted or modified by an import.
- Final D1 snapshot imported and content-checked in a private local database and
  the Pi SQLite database: **2 profiles, 5 list rows, 0 sources, 8 progress rows,
  20,000 media rows**. The eighth progress row appeared after the earlier rehearsal
  and is preserved. Live API profiles/lists/progress/sources matched the final
  snapshot before enabling writes; catalog metadata and CORS were exercised.
- The Pi rebooted again before enabling writes; all three services restarted and
  imported data survived. Its cause is still undiagnosed; historical undervoltage
  and throttling flags remain `0x50000`. Automatic approval initially rejected
  enabling writes with only a same-device backup. The required safer sequence was
  completed: consistent Pi snapshot copied to the workstation and restored there,
  with every row of all five application tables compared. Re-review then allowed
  enabling local writes. No reviewer restriction was bypassed.
- Pi environment is now `API_READ_ONLY=0`; a mutation of a verified nonexistent
  wishlist item returned200 without altering existing data. Widget/public/LAN CORS
  and the live torrent proxy returned expected responses. Old Worker remains
  read-only, so there is only one application writer.
- Existing public HTTPS hostname returns401 without credentials; TLS/Basic auth
  and credentials were retained. API has no published host port. No external
  authenticated-client or live-video quality claim follows from these checks.
- Samsung `192.168.1.128:26101` received the freshly built WGT signed using the
  existing `kevincd` profile. The package's config targets the Pi LAN API; SDK
  confirmed successful installation and launch of `TVCenter01.TVCenter`.
- Consistent backup stored as `infra/backups/api-cutover-20261217.sqlite` on Pi
  and workstation; workstation restore check passed full content parity. Final
  D1 SQL and pre-cutover Pi config are retained privately outside Git.
- Pi user cron creates a consistent snapshot daily at **04:20** (Pi local time).
  Its exact command was executed successfully. Workstation user cron synchronizes
  `api-*.sqlite` snapshots over SSH hourly at minute **30**, while the workstation
  is on and can reach the Pi; initial synchronization succeeded. Other cron jobs
  were preserved. Do not promise off-device RPO when the workstation is offline.

Still pending: diagnose power/restarts; repeat the 50-session Pi capacity test,
two-hour/24-hour mixed soak and actual video/remote-control observation on the
physical TV. Installation/launch success is not a codec or playback benchmark.
Keep D1 frozen and snapshots for at least seven days; deletion is not authorized.
Rollback after new local writes must preserve/reconcile those writes; never point
clients at the old frozen snapshot without transferring the delta or restoring
the authoritative local state. No TorrServer volume was deleted or recreated.

## Public-web startup fix — 2026-12-17

A user reported a black page at the public Pi HTTPS entry. Live checks found
HTTP200 for HTML/API but HTTP403 for `/assets/app.js`; Nginx logged permission
denied. The deployment shell had applied `umask 077` before `git pull`, leaving
the new public app.js and platform config at mode600. This was an operational
deployment mistake, unrelated to API load or the Pi's voltage flags.

Changed only public app.js/config permissions to644. Actual entry, app.js, CSS
and rpi.js now return200; private data/config/cert permissions are unchanged.
The deployment guide now requires checkout updates under umask022 and explicit
asset checks. Verify actual browser rendering in addition to API/SDK launch
checks; those earlier checks had not established public-web startup.

Post-fix verification: uncached Chrome against the actual Pi page renders the
header and 24 catalog cards at 390/1366/1920 px, including Tizen UA. Catalog
arrow navigation, Enter to open details and Back10009 pass without JavaScript
exceptions or failed startup resources. A missing optional favicon is excluded
from startup failure checks. Public frontend files are readable; private `.env`
and password-file modes were not relaxed. No frontend source or data changed.
