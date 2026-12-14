# TV Center

TV torrent catalog with a React frontend, shared profiles/lists and browser video playback.
Choose **Descargar** on a torrent and open **Ver → Descargas** to select a movie
or episode and stream it through TorrServer (setup in the infra guide).

- [frontend/](frontend/README.md): React source, tests, dependencies and built assets.
- [backend/](backend/README.md): Cloudflare Worker and D1 for profiles and lists.
- [infra/](infra/README.md): Docker media server for local use and Raspberry Pi.

```sh
cd frontend
npm ci
npm test
npm run build
npm run dev
```

GitHub Pages still serves the repository root. `frontend/build.mjs` generates
root `index.html`, which loads `frontend/assets/`. Commit both source and built
files after frontend changes. Docker serves `frontend/` directly at port 8080.
