import { mediaUrl } from './media.js'

export function torrServerUrl (value, pageUrl) {
  var url = new URL(mediaUrl(value, pageUrl))
  if (url.username || url.password || url.search || url.hash) throw new Error('Usa la dirección de TorrServer sin credenciales, parámetros ni fragmentos.')
  return url.href.replace(/\/$/, '')
}
function torrentHash (hash) {
  if (typeof hash !== 'string' || !/^[a-f\d]{40}$/i.test(hash)) throw new Error('TorrServer devolvió un torrent no válido.')
  return hash
}
export function torrentStream (base, hash, id) {
  torrentHash(hash)
  if (!Number.isInteger(id) || id < 1) throw new Error('TorrServer devolvió un archivo no válido.')
  return base + '/stream?link=' + encodeURIComponent(hash) + '&index=' + id + '&play'
}
export function videoFiles (torrent) {
  return (torrent.file_stats || []).filter(function (file) {
    return file && Number.isInteger(file.id) && file.id > 0 && /\.(mp4|m4v|mkv|webm|avi|mov|ts|m2ts|mpg|mpeg|ogv)$/i.test(file.path || '')
  })
}
export async function torrRequest (base, action, item) {
  var path = '/torrents', body = { action: action }
  if (action === 'add') {
    if (!item || !/^magnet:\?/.test(item.magnet) || !/[?&]xt=urn:btih:(?:[a-f\d]{40}|[a-z2-7]{32})(?:&|$)/i.test(item.magnet)) throw new Error('El torrent no tiene un magnet válido.')
    body.link = item.magnet
    body.title = item.title
    body.save_to_db = true
  } else if (action === 'stat') {
    path = '/stream?link=' + encodeURIComponent(torrentHash(item.hash)) + '&stat'
  } else if (action === 'rem') {
    body.hash = torrentHash(item && item.hash)
  } else if (action !== 'list') throw new Error('Operación no válida.')
  var controller = typeof AbortController === 'function' ? new AbortController() : null
  var timer, timeout = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      if (controller) controller.abort()
      reject(new Error('TorrServer tarda demasiado. Reintenta y comprueba los peers del torrent.'))
    }, action === 'stat' ? 90000 : 15000)
  })
  try {
    var response = await Promise.race([fetch(base + path, {
      method: action === 'stat' ? 'GET' : 'POST',
      headers: action === 'stat' ? {} : { 'Content-Type': 'application/json' },
      body: action === 'stat' ? undefined : JSON.stringify(body),
      cache: 'no-store', signal: controller ? controller.signal : undefined
    }), timeout])
    if (!response.ok) throw new Error('TorrServer no pudo completar la operación (HTTP ' + response.status + ').')
    if (action === 'rem') return // TorrServer answers rem with an empty body
    var data = await response.json()
    if (action === 'list') {
      if (data === null) return []
      if (!Array.isArray(data)) throw new Error('Respuesta de TorrServer no válida.')
      data.forEach(function (torrent) { torrentHash(torrent.hash) })
    } else {
      torrentHash(data.hash)
      if (data.file_stats !== undefined && !Array.isArray(data.file_stats)) throw new Error('Respuesta de TorrServer no válida.')
    }
    return data
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('TorrServer tarda demasiado. Reintenta y comprueba los peers del torrent.')
    if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('No se pudo conectar con TorrServer. Revisa su dirección en Descargas y la conexión (HTTPS y CORS si usas otro servidor).')
    throw error
  } finally { clearTimeout(timer) }
}
