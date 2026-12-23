import { apiBase } from './config.js'
import { authFor } from './media.js'
export { apiBase } from './config.js'
export var listNames = { favorites: 'Favoritos', downloaded: 'Vistos', wishlist: 'Lista de deseos' }

export function api (path, method, body) {
  return fetch(apiBase + path, {
    method: method || 'GET',
    headers: Object.assign(body === undefined ? {} : { 'Content-Type': 'application/json' }, authFor(apiBase + path)),
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store'
  }).then(function (r) {
    if (r.status === 401) {
      window.dispatchEvent(new Event('tv-center-login'))
      throw Object.assign(new Error('Inicia sesión para usar perfiles y listas.'), { status: 401 })
    }
    return r.json().then(function (data) {
      if (!r.ok) throw Object.assign(new Error(data.error || 'No se pudo completar la operación'), { status: r.status })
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
