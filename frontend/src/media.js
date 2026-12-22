export function mediaUrl (value, pageUrl) {
  var url, page = new URL(pageUrl)
  try { url = new URL(value.trim(), page) } catch (_) {
    throw new Error('Escribe una URL de vídeo válida.')
  }
  if (!value.trim() || !/^https?:$/.test(url.protocol)) {
    throw new Error('Usa una URL HTTP o HTTPS de vídeo. Un magnet necesita un servidor de streaming.')
  }
  if (page.protocol === 'https:' && url.protocol === 'http:') {
    throw new Error('Esta web HTTPS necesita vídeo por HTTPS. Para contenido local, abre la web desde la Raspberry.')
  }
  return url.href
}

// Android intent that opens an absolute HTTP(S) stream in VLC, which decodes the Dolby/DTS audio browsers cannot.
export function vlcIntent (url) {
  var parsed = new URL(url)
  return 'intent://' + parsed.href.slice(parsed.protocol.length + 2) + '#Intent;scheme=' + parsed.protocol.slice(0, -1) +
    ';package=org.videolan.vlc;type=video/*;end'
}

export function mediaPath (type, query, page) {
  var params = new URLSearchParams()
  if (type !== 'all') params.set('type', type)
  if (query) params.set('name', query)
  if (page) params.set('page', page)
  var search = params.toString()
  return '/api/media' + (search ? '?' + search : '')
}

export function featuredPath (type) {
  return '/api/media/featured' + (type !== 'all' ? '?type=' + type : '')
}

// Packaged app behind the public Basic-auth entry (LoginDialog): only the configured API origin receives the login.
function loginKey () {
  var config = typeof window === 'object' && window.tvCenterConfig
  return config && config.apiBase ? 'tv-center-auth:' + config.apiBase : ''
}
export function authFor (url) {
  var key = loginKey(), auth = ''
  try { auth = key && url.indexOf(key.slice(15) + '/') === 0 && localStorage.getItem(key) } catch (_) {}
  return auth ? { Authorization: auth } : {}
}
export function saveLogin (user, password) {
  try {
    if (user) localStorage.setItem(loginKey(), 'Basic ' + btoa(unescape(encodeURIComponent(user + ':' + password))))
    else localStorage.removeItem(loginKey())
  } catch (_) {}
}

var decoder = typeof document === 'object' ? document.createElement('video') : null
export function canPlay (type) { return decoder ? decoder.canPlayType(type) : 'maybe' }
// The TV starts direct playback on any audio track (checked on the Q70A); other browsers do it through the server's HLS.
export function switchesAudio () { return !!(decoder && decoder.audioTracks) && document.documentElement.classList.contains('tv') }
