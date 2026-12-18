# TV Center for Samsung Tizen

Packaged version of the same React frontend used by GitHub Pages and the Pi.
Targets Tizen 6.0+ (including the 2021 Q70A). No hosted scripts, extra runtime
dependencies, paid services or separate UI. The web build still works with mouse,
touch and keyboard. The app also keeps pointer support enabled.

## Build

Use Node.js 24+ and the `zip` command:

```sh
npm ci --prefix frontend
npm test --prefix frontend
npm run build:tizen --prefix frontend
```

This builds the web assets, then copies only the entry, assets, startup script,
manifest and icon into `tizen/dist/`. It also creates
`tizen/TV-Center-unsigned.wgt`. **The unsigned archive cannot be installed on a TV.**
Generated output and certificates are ignored by git. Rebuild after frontend
changes; the installed app does not download new web code automatically.

## Sign and install on your TV

1. Install Tizen Studio with the Samsung TV and Samsung Certificate extensions.
2. Connect the computer and TV to the same LAN. On the TV open Apps (App Settings
   if required by the firmware), enter `12345`, enable Developer Mode, enter the
   computer's IP address and restart the TV.
3. Add the TV in Tizen Studio Device Manager using its LAN address, port `26101`
   (our Q70A, model QE55Q70AATXXC: `192.168.1.128`). From the CLI:
   `sdb connect 192.168.1.128:26101`; its `TV_SERIAL` is then `192.168.1.128:26101`.
4. In Certificate Manager create a **Samsung TV** certificate profile with your
   Samsung account and include the TV's **DUID** in the distributor certificate.
   Keep the author certificate to sign future updates. Never commit certificates.
5. With the SDK tools on PATH, sign the generated directory (replace `TVCenter`
   with your certificate profile name):

   ```sh
   tizen package -t wgt -s TVCenter -- tizen/dist
   cp 'tizen/dist/TV Center.wgt' tizen/TV-Center.wgt
   sdb devices
   tizen install-permit -s TV_SERIAL
   tizen install -s TV_SERIAL -n TV-Center.wgt -- tizen
   tizen run -s TV_SERIAL -p TVCenter01.TVCenter
   ```

   Use the package filename printed by `tizen package` as the copy source if it
   differs from `TV Center.wgt`. Keep the copied filename free of spaces for the
   TV installer. `TV_SERIAL` is the identifier printed by `sdb devices`.
   Device Manager's **Permit to install applications** is the GUI equivalent of
   `tizen install-permit`.

Samsung's guides: [TV connection and Developer Mode](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html),
[certificates](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html),
[CLI packaging/install/run](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html).
This is a personal developer installation, not a Samsung Store submission.

## Remote and playback

- Text fields enter editing only on click/OK or physical typing. Back leaves editing
  without clearing the value; moving away restores navigation mode.
- Initial focus is Search. Left/Right stays within the visual row; Up/Down moves
  to the nearest row, choosing the most horizontally aligned control. This connects
  the header, Continuar viendo, filters and catalog in screen order. The same rules
  connect download configuration to its cards. Focus stops at row/screen edges.
  This follows [Samsung's directional navigation guidance](https://developer.samsung.com/smarttv/design/input-methods.html).
- OK opens a selector; Up/Down previews enabled options, OK confirms and Back
  cancels. Editable text fields retain Left/Right for text; Up/Down leaves the field.
- Cards: arrows navigate, OK opens. Torrent cards retain the existing Options
  button to the right; Left returns to the card.
- Dialogs: arrows follow the controls’ visual positions, stay inside the dialog
  and stop at its edges. Tab still cycles. Selectors use the same explicit
  open/preview/confirm behavior as the header. Back closes the topmost dialog and restores focus.
- Playback: a torrent's Reproducir action and download cards start a single
  video directly; multiple unknown videos keep the file picker. Episode releases
  require the matching episode. Pause/continue icons follow the actual video state.
- Player: app buttons replace native video controls on TV; initial focus is Pause.
  Reiniciar plays from the beginning and saves position zero in both compact and fullscreen views.
  Pantalla completa fills the app viewport. Playback/subtitle controls hide after 4 s while playing;
  paused playback and open selectors keep them visible. Any remote key or pointer activity reveals
  them; the first ordinary key/click only reveals them, while Back and Play/Pause keep their actions.
  Back first restores the compact view, then closes the player. Up/Down leaves the video to reach buttons and subtitles. Pause/resume
  and ten-second seek buttons work with both clicks and OK. The remote's
  Play/Pause key toggles playback. Backgrounding the app pauses the video and
  triggers the existing progress reporting. Back on the main screen asks for confirmation; Seguir aquí is initially
  focused, Back cancels, and Salir hides the app.

The package loads `frontend/config/tv.js` as `config.js` before the shared
application. Its default TorrServer is `http://192.168.1.140:8080/torrent`, the
Pi's scoped Nginx proxy. Port 8090 stays internal to Docker. Change the configured
IP if your Pi differs, then rebuild and reinstall the WGT. In **Ver → Descargas**,
a valid previously saved URL takes priority; reconnect there to replace it.
App storage is separate from the TV browser's storage.

The Pi proxy permits `null` and `file://` origins for torrent POST, stream GET
and subtitle GET, including OPTIONS preflights. Recreate the web container after
pulling to mount the new configuration: `docker compose up -d web` in `infra/`.
Public sources retain their own CORS and availability limits.

HTTP LAN media URLs are permitted in the local package. HTTPS web pages still
reject HTTP media as before. Container/codec compatibility depends on the TV;
there is no transcoding or AVPlay integration in this version.

## Backend connection

The package calls the Pi LAN API configured by `apiBase` in `frontend/config/tv.js`,
currently `http://192.168.1.140:8080`. IMDb, profiles, lists, progress and custom
sources use the Pi's persistent SQLite database. Rebuild and reinstall the WGT
after changing the API origin; the selected profile may need reselecting because
its browser preference is keyed by API base. Stored profile IDs and data survive.

The local API permits `null` and `file://` origins for the packaged app. These also
permit other local files and opaque-origin pages; they do not identify TV Center.
Port 8080 stays trusted-LAN only. Family web access from outside uses the Pi HTTPS
entry with Basic auth. Verify actual Origin and requests with the TV Web Inspector.

### Public build (any network)

To use the public HTTPS entry instead, build with its origin (it goes only into the
uncommitted `tizen/dist` and WGT, never into git):

```sh
TV_CENTER_URL=https://<name>.duckdns.org npm run build:tizen --prefix frontend
```

On first start the API answers 401 and **Iniciar sesión** asks for the Basic-auth user and
password (Back or Cancelar closes it; the catalog's public sources keep working). They are
saved on the TV and sent only to that origin; a later 401 (changed password) asks again.
**Video and subtitles do not play this way**: the TV player cannot send the Basic-auth
header (`infra/ADR.md`).

## Verification and rollback

Unit tests cover spatial rows and columns, edges, incomplete rows, hidden/disabled
controls, loading placeholders, dialog confinement, key-code fallback, focus recovery, header/download navigation,
player escape via Up/Down, media key dispatch, startup, background pause,
root Back confirmation and strict direct-file selection. Build and inspect both outputs. Serve the frontend over HTTP at 390, 1366
and 1920 pixels (TV UA for the latter), checking clicks, arrows, OK and Back.

Before calling the TV app ready, install the signed WGT on the Q70A and verify
opening/reopening it, native selectors and virtual keyboard, catalog and dialogs,
TorrServer configuration after reopening, playback, subtitles, pause/seek, saved
progress and Back. Desktop tests do not validate Tizen installation or codecs.

Rollback: uninstall `TVCenter01.TVCenter` via the SDK or TV Apps and revert the
Tizen/frontend change. No database or saved list data is migrated or deleted.
