import { apiBase } from './config.js'
export { apiBase } from './config.js'
export var listNames = { favorites: 'Favoritos', downloaded: 'Descargados', wishlist: 'Lista de deseos' }

export function api (path, method, body) {
  return fetch(apiBase + path, {
    method: method || 'GET',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store'
  }).then(function (r) {
    return r.json().then(function (data) {
      if (!r.ok) throw new Error(data.error || 'No se pudo completar la operación')
      return data
    })
  }).catch(function (error) {
    if (error instanceof TypeError) throw new Error('No se pudo conectar al servicio de usuarios. Inténtalo de nuevo.')
    throw error
  })
}
export function rememberedProfile (value) {
  try {
    if (value !== undefined) localStorage.setItem('tv-center-profile:' + apiBase, value)
    return localStorage.getItem('tv-center-profile:' + apiBase) || ''
  } catch (_) { return '' }
}
