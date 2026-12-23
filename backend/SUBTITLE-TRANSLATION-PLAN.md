# Subtitle translation (English → Castilian Spanish)

Living plan and decision log (approved 2026-12-23). Same process rules as `CATALOG-SYNC-PLAN.md`.
Status: phases 1–3 are implemented (`388cc00`, `bd9f3c3`). Phase 4: deployed on the Pi
2026-12-23 and measured there (Friends 1x01: 126 s, 235 neurons, first chunk 46 s). Pending: sync check in the player and the TV app reinstall.
The current flow, the later user decisions (Spanish from the torrent first, translations listed below Spanish, Russian as last source)
and the known gaps are in `SUBTITLE-FLOW.md`; where they differ from this plan, they win.

## Context
- `backend/subtitles.mjs` (SubDL search + download, `GET /api/subtitles`) and its UI
  ("Buscar en SubDL" in `SubtitleControls.jsx`) are the base this builds on.
- Many titles only have English subtitles on SubDL. Classic MT translates line by line, so idioms come out
  literal ("this fella" → "esta fella"). An LLM that sees surrounding lines and a synopsis translates the meaning.
- Later, possibly: dub the audio from the translated text. That needs a GPU and is prepared ahead of time,
  never live (WhisperX → translate → TTS with voice cloning (XTTS/OpenVoice) → Demucs background mix; tools:
  open-dubbing, Voice-Pro). Lip sync is not needed. The translations cached by this plan are reused there.

## User decisions and constraints
- No machine other than the Pi may have to stay on. A model on a laptop is not acceptable; anything that
  needs a model server must run in the cloud.
- Cost: free, or close to it. No lock-in to one provider.
- Daily volume is bounded: a profile watches a few episodes a day, more only when binge-watching.
- Provider: **Cloudflare Workers AI**, model **Gemma 4 26B** (won the blind test, below). Fallback model:
  Mistral Small 3.1 on the same account. Haiku 5.5 is the optional paid fallback if Cloudflare fails.

## Measurements (2026-12-23)
### Subtitle density
| Source | Characters/min |
|---|---|
| Friends 1x01 (29 min, 391 cues) | 500 |
| Breaking Bad 1x01 (57 min, 587 cues) | 354 |
| The Big Lebowski (112 min, 1,700 cues, 64,730 characters) | 578 |
| 5 archive.org public-domain films (4 of them ASR) | 348–432, plus 976 for His Girl Friday |

Planning value is 600 characters per minute, which is conservative. That makes a 45-minute episode about 27k characters (~8.8k input / 9.8k output tokens with prompt overhead) and a 120-minute film about 72k characters (~23.4k / 26k tokens).

### Cost per title (estimated from list prices)
| Option | Episode 45 min | Film 120 min | Notes |
|---|---|---|---|
| CF Gemma 4 26B | ~350 neurons (free) | ~920 neurons (free) | Free tier is 10,000 neurons/day, reset 00:00 UTC; this fits ~29 episodes/day. Overage is $0.011 per 1k neurons; on the free plan it errors instead of charging. |
| Haiku 5.5 | $0.0058 | $0.015 | $0.10 / $0.50 per MTok (≤100K prompt); batch −50 %; prepaid credit |
| Gemini 3.1 Flash-Lite | $0.017 | $0.045 | The free tier lets Google use content; its limits were not verified |
| Gemini 3.5 Flash-Lite | $0.027 | $0.072 | |
| Sonnet 5.6 | $0.115 | $0.31 | |
| Azure Translator F0 | free | free | Classic MT, no context. Allowance is 2M characters/month (~74 episodes) |
| DeepL API Free | free | free | Classic MT. Allowance is 500k characters/month (~19 episodes); new signups are reportedly closed (unconfirmed) |
| SubDL AI translation | plan quota | plan quota | Paid plans only, price not published (below) |

The intense month assumed 4 profiles × 2 episodes a day, plus 4 binge days of 10 episodes, for 280 episodes and 7.6M characters. Its worst day uses about 5,535 neurons, so CF Gemma stays free (it would cost ~$1.07 if paid). On the same month, Haiku costs $1.61 ($0.81 with batch) and Gemini 3.1 Flash-Lite $4.71.

### Blind test on Cloudflare (3 excerpts × 40 cues)
The excerpts were Friends cues 101–140, Breaking Bad cues 31–70 and Lebowski cues 1–40. The user scored each engine from 1 to 5 without knowing which engine produced which column.

| Engine | Friends | Breaking Bad | Lebowski | **Mean** | Lines OK | Lines >42 characters | Time / 40-cue block | Neurons / block |
|---|---|---|---|---|---|---|---|---|
| **Gemma 4 26B**, thinking off | 4.3 | 4.3 | 4.2 | **4.3** | 120/120 | 2 | 11–24 s | ~23 |
| Mistral Small 3.1 24B | 4.0 | 4.0 | 3.8 | 3.9 | 120/120 | 1 | 8–10 s | ~50 |
| gpt-oss 120B (reasoning low) | 3.2 | 3.3 | 3.3 | 3.3 | 120/120 | 2 | 18–33 s | ~130 |
| m2m100 1.2B (classic MT) | 1.2 | 1.2 | 1.0 | 1.1 | 120/120 | 21 | 8–11 s | — |
| Gemma 4 with `reasoning_effort: 'low'` | — | — | — | discarded | 40/120 | — | 160–190 s | ~220 |

Only one person scored, on 40 cues per excerpt. The Gemma–Mistral gap is therefore indicative, while the gap to gpt-oss and m2m100 is clear. Real playback sync was not checked. Time for a whole episode (~1–1.5 min) is extrapolated from the blocks.

## Cloudflare Workers AI details
- Endpoint (OpenAI-compatible): `POST https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/v1/chat/completions`,
  `Authorization: Bearer {CF_API_TOKEN}` (a token with Workers AI permission). Both values are in `infra/.env`,
  `infra/.env.example` and Compose (`api`).
- The response `usage.neurons` reports the real cost of each call, so count it for the daily cap.
- Model ids:
  - Gemma: `@cf/google/gemma-4-26b-a4b-it`, sent with `chat_template_kwargs: { enable_thinking: false }`. Without it, or with
    `reasoning_effort: 'none'|'low'`, the model reasons until `max_tokens` (8000 took ~200 s). Strip any `<think>…</think>`
    from the output anyway.
  - Mistral: `@cf/mistralai/mistral-small-3.1-24b-instruct`, with no extra parameters.
- Models get retired: `@cf/qwen/qwen3-30b-a3b-fp8` returned HTTP 410 (code 5028, retired 2026-11-20), although the
  pricing page still listed it. Keep the model id configurable, and fall back to the second model on 410.

### Prompt used in the test
The system prompt, verbatim:

> Eres un traductor profesional de subtítulos de inglés a castellano de España. Traduce el sentido, no las palabras:
> adapta frases hechas, jerga e insultos a su equivalente natural en España, con el registro del personaje.
> Mantén nombres propios. Cada línea de entrada es "N|texto"; " / " separa las dos líneas de un subtítulo.
> Devuelve exactamente una línea "N|traducción" por cada línea de entrada, en el mismo orden, sin nada más.
> Máximo 42 caracteres por línea de subtítulo; usa " / " para partir en dos líneas si hace falta.

The user message has three parts:
1. `Obra: <one-line synopsis>`.
2. `Contexto previo (no traducir):`, followed by the previous 10 cues, or `(inicio)` at the start.
3. `Traduce:`, followed by the cues as `N|text`, where `N` is the 1-based cue number and the lines of a cue are joined with ` / ` after stripping tags.

Parse the reply with `/^\s*(\d+)\s*\|\s*(.*)$/`. In production, take the synopsis from the title's TMDB/OMDb overview.

## SubDL API (https://subdl.com/developers, read 2026-12-23)
- Auth goes in a header: `Authorization: Bearer <key>` or `X-API-Key`. The doc also says: *"The legacy ?api_key= query is still
  accepted for download links."*
- Search returns `unpack_files[].url` as `/subtitle/{n_id}/{file_n_id}?api_key=<account key>`. The old validation in
  `subtitles.mjs` rejected any query string, so every search returned 0 tracks. **Fixed:** `api_key` is
  removed before validation, other query parameters are still rejected, and two cases were added to
  `subtitles.test.mjs`. Backend `npm test` passed 51/51. Clients only ever receive `{id, name, lang}`, never the URL.
- The v2 API unpacks by default, so the `unpack=1` that we send is redundant but harmless.
- Free key limits are 2,000 searches/day and **50 downloads/day**. The v1 page mentions 300 per day per IP for anonymous downloads,
  and it is unclear which limit applies. The disk cache (128 files) keeps family use far below either.
- Paid AI translation (`POST /api/v2/ai/translations`, `{n_id, target_language:'ES', tone, season/episode|file_n_id}`)
  returns 202 with a `request_id`; poll the request until it reports `download_ready`. The same subtitle, language and tone gives `reused: true` and costs no quota.
  Tones are `faithful|formal|casual|cinematic_action|comedic_fun|anime`. Results are published on SubDL. The quota per month is
  60 on Plus, 120 on Pro, 300 on Max and 600 on Ultra, plus 150 own files on Plus/Pro (`/ai/translations/files`, never published).
  Prices are not published. It was rejected because 60/month is about 2 a day, below the intense month, and it adds a fixed fee.

## Decisions while building (2026-12-23)
- **One entry per English file**, not a single extra track: sync depends on the release, so the viewer picks the matching one.
- **Polling, not waiting:** Nginx cuts `/api/` at 30 s and a chunk takes ~45 s, so the API answers at once with a complete VTT
  (English where still untranslated) and the player polls every 10 s, sending its position to choose the next chunk.
- **Retries ask only for missing cues and their neighbours.** Gemma sometimes merges two cues; one missing cue in 150 made the
  whole chunk repeat in 2 of 3 real chunks, doubling time and cost.
- **Mangled files are refused before spending** (more than 5 % of cues with U+FFFD). The first SubDL file tried for
  Friends 1x01 was like that; translating it cost 1,239 neurons and 381 s.
- Translations use their own disk cache (`translations/`, 2,000 files), so SubDL downloads never evict them. Unfinished chunks
  live in memory and are lost on restart.
- Not built: prefetch of the next episode, Haiku fallback.

### Measured on real calls (Friends 1x01, 391 cues, from the workstation)
Each 150-cue chunk took 41–56 s and ~85 neurons. The whole episode needs ~220 neurons without retries. Chunks run one after another,
so expect ~2 min per episode; the full sequential run took 222 s and 403 neurons with the old whole-chunk retries. All cue times matched.
The partial retry is covered by a mocked test; no merge happened in the later real run.

## Design
- Translate on demand only. When SubDL has English but no Spanish for the file, `/api/subtitles` lists an extra
  track "Castellano (traducido)".
- Cache each translation on the Pi disk by SubDL track id and target language (~100 KB per film), shared by all
  profiles. The same track is never translated twice.
- Send chunks of ~150 cues, each with the previous 10 cues as context and the title synopsis. Check that every cue
  number comes back and that no line is longer than 42 characters (allow a few). Retry a failing chunk once, then fall back
  to the second model. Keep the original timestamps, because only the text is translated.
- Start translating at the resume position so playback does not wait, then translate the rest in the background.
- Cap the whole Pi at ~8,000 neurons/day, 80 % of the free tier, counted from `usage.neurons` and reset at
  00:00 UTC. Allow at most 2 jobs at once. A per-profile cap is pointless because profiles are unauthenticated. When the cap is reached, the API
  answers with a Spanish message ("Límite diario de traducción alcanzado") and the UI keeps the English subtitles.
- Optionally prefetch the next episode while more than half of the daily budget is left.
- No new dependencies: use plain `fetch`, with the same style and limits as `subtitles.mjs`.

## Phases
1. **Commit the SubDL feature first.** Its files are untracked or modified, and other sessions have worked on
   them. Review, test and commit them, with the `api_key` fix, before building on top.
2. **Backend translation:** the chunking prompt, validation, retries, model fallback, disk cache and daily neuron cap,
   plus `CF_*` in `infra/.env.example` and Compose. Tests use a mocked `fetch` and spend no neurons. Update
   `backend/AGENTS.md` → HTTP layer (the `/api/subtitles` bullet).
3. **Frontend:** show the translated track in `SubtitleControls`, a progress state and the cap message. Test with remote
   navigation and at 390/1366/1920 px.
4. **Deploy and measure** on the Pi: real neurons and time per episode, and sync in the player.
5. Later: dubbing (see Context).

## Open questions
- Whether the free tier's 10k neurons a day still holds when phase 4 runs. Check the Cloudflare dashboard.
- Whether to keep Haiku as the paid fallback. It needs an Anthropic key with prepaid credit, about $5 without auto-reload.
