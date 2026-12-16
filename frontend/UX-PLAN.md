# UX improvements

## Scope and decisions

Implement four independently buildable commits. Tier 1: frontend and existing Tizen
navigation only; no API, storage, schema or dependency changes. Phase 5 (duplicate
results and grouping) is deferred. Do not modify the existing untracked .claude/
folder or the commit already ahead of origin/main.

Target flows: navigate to an input without editing, activate with click/OK, type,
leave editing without losing text, reopen; Back closes the current interaction
before asking to leave the packaged app; TV selectors preview then confirm or
cancel; primary playback actions stay direct and unambiguous.

1. Inputs: shared Input in search, profiles, sources, URL and server forms; TV
   read-only navigation with explicit editing, native desktop/touch inputs.
   Verify all forms, text preservation, physical typing and remote focus.
2. Exit: a React confirmation at packaged Tizen root; one Back action per layer,
   safe initial focus, existing hide action only after confirmation.
   Verify cancel/confirm, dialogs, editing and background pause.
3. Selectors: shared Select uses a TV listbox with a draft; native elsewhere.
   Audit all consumers including subtitles, hidden controls and redundant paths.
   Verify arrows/OK/Back, disabled options, long lists and focus restoration.
4. Flows/icons: direct torrent playback when one file is unambiguous, retain the
   file picker otherwise; player focuses playback when a URL already exists;
   familiar playback/close icons, visible labels for consequential actions,
   distinguish opening a URL from playback, retain navigation labels.
   Verify playback, resume, multi-file fallback, stateful icons and responsive UI.

Budget: frontend/src/{app.jsx,remote.js,dialog.js,styles.css,torrserver.js}, affected components
(Input, Select, exit confirmation, header/navigation, forms, player, torrent,
Downloads, TitleDrawer), frontend/player.test.mjs, frontend/ux-check.cjs and relevant existing tests,
tizen/{start.js,tizen.test.mjs,README.md}, frontend/AGENTS.md and this log.
Generated assets and root index.html are rebuilt per commit, never hand-edited.

## Verification

Each phase: relevant behavior checks, full frontend tests and web/Tizen builds.
Serve over HTTP; inspect 390, 768, 1366 and 1920 px (TV UA), remote arrows,
Enter and Back. Browser automation cannot prove the native Tizen keyboard,
codecs or installation: those need the physical TV. No deployment in this task.

## Results

- Phase 1: complete. 71 tests passed; web and unsigned Tizen builds passed.
  Chrome over HTTP checked search, URL, profile and source forms at 390/768/1366
  and 1920 px (TV UA), required-field validation, click/OK activation, physical
  typing and Back preserving text. Native Tizen keyboard remains a device check.

- Phase 2: complete. 72 tests passed; web/Tizen builds passed. Chrome checked
  editing -> clear search -> root confirmation, Back/click cancel, safe initial
  focus, dialog-first Back and confirm-only hide at all four widths. The Tizen
  hide API was stubbed; actual backgrounding remains a physical-device check.

- Browser regression self-check: `frontend/ux-check.cjs` uses optional Playwright
  tooling installed separately (no app dependency added). Serve frontend/ on
  127.0.0.1:8000, then run `node frontend/ux-check.cjs /path/to/playwright-core`.
  It uses deterministic API fixtures and a stub Tizen hide action, not live services.

- Phase 3: complete. 73 tests passed; web/Tizen builds passed. Browser checks
  passed at 390/768/1366/1920 px, including preview vs commit, Back/click cancel,
  wraparound, disabled profile lists, focus restoration and native mobile filters.
  Subtitle selectors now share Select. Duplicate desktop type chips were removed;
  settings view selection closes the panel. Other navigation paths remain because
  settings also exposes downloads/wishlist and mobile has its own navigation.

- Phase 4 decision: extend the existing pickVideo helper with a strict single-file
  argument for direct torrent/download actions; drawer playback keeps its existing
  largest-file default. Explicit episodes still require a matching filename.

- Phase 4: complete. 74 tests passed; web and unsigned Tizen builds passed.
  Browser assertions passed at 390/768/1366/1920 px for inputs/selectors and
  playback with a local 60-second H.264 MP4 served with HTTP byte ranges:
  saved position resumes five seconds earlier, native play/pause events update
  the icon, seek buttons work, subtitles leave playback position unchanged,
  add failures permit retry, multiple videos keep the picker, downloads with one
  video play directly, and episode releases pick the matching file. API and
  TorrServer were deterministic fixtures; no live data was changed.
  Screenshots of catalog, torrent actions, player and file picker were inspected.
  A global button display rule exposed the phone filter button on desktop during
  review; it was removed and the browser self-check now guards that visibility.

## Remaining checks

All four phases are committed separately; phase 5 remains deferred. No backend,
live-service or deployment checks were run because no backend contract changed.
Physical TV verification is still required for the native keyboard, remote/IME
Back handling, actual hide/reopen behavior and device codecs. The generated WGT
is unsigned and requires the existing signing/install process before device QA.
