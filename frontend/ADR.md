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
