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
