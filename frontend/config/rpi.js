window.tvCenterConfig = {
  // The Pi's Nginx proxies /api/ to the local API, so LAN and public access share one origin.
  apiBase: location.origin,
  torrServerBase: '/torrent'
}
