import { mediaUrl } from './media.js'

export function torrServerUrl (value, pageUrl) {
  var url = new URL(mediaUrl(value, pageUrl))
  if (url.username || url.password || url.search || url.hash) throw new Error('Usa la dirección de TorrServer sin credenciales, parámetros ni fragmentos.')
  return url.href.replace(/\/$/, '')
}
function torrentHash (hash) {
  if (typeof hash !== 'string' || !/^[a-f\d]{40}$/i.test(hash)) throw new Error('TorrServer devolvió una fuente no válida.')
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
  if (!base) throw new Error('Configura la dirección de TorrServer en Ajustes y fuentes → Ver → Descargas.')
  var path = '/torrents', body = { action: action }
  if (action === 'add') {
    if (!item || !/^magnet:\?/.test(item.magnet) || !/[?&]xt=urn:btih:(?:[a-f\d]{40}|[a-z2-7]{32})(?:&|$)/i.test(item.magnet)) throw new Error('La fuente no tiene un magnet válido.')
    body.link = item.magnet
    body.title = item.title || new URLSearchParams(item.magnet.slice(8)).get('dn') || ''
    body.save_to_db = true
  } else if (action === 'stat') {
    path = '/stream?link=' + encodeURIComponent(torrentHash(item.hash)) + '&stat'
  } else if (action === 'subs' || action === 'subtitle') {
    torrentStream(base, item.hash, item.file) // validate the same 1-based video ID used for playback
    path = '/subs/' + encodeURIComponent(item.hash) + '/' + item.file
    if (action === 'subtitle') {
      if (!Number.isInteger(item.track) || item.track < 1) throw new Error('TorrServer devolvió un subtítulo no válido.')
      path += '?track=' + item.track + '&format=vtt&encoding=utf8'
    }
  } else if (action === 'rem') {
    body.hash = torrentHash(item && item.hash)
  } else if (action !== 'list') throw new Error('Operación no válida.')
  var get = action === 'stat' || action === 'subs' || action === 'subtitle'
  var controller = typeof AbortController === 'function' ? new AbortController() : null
  var timer, timeout = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      if (controller) controller.abort()
      reject(new Error('TorrServer tarda demasiado. Reintenta y comprueba los peers de la fuente.'))
    }, action === 'stat' ? 90000 : action === 'subtitle' ? 70000 : 15000)
  })
  try {
    var response = await Promise.race([fetch(base + path, {
      method: get ? 'GET' : 'POST',
      headers: get ? {} : { 'Content-Type': 'application/json' },
      body: get ? undefined : JSON.stringify(body),
      cache: 'no-store', signal: controller ? controller.signal : undefined
    }), timeout])
    if (!response.ok) {
      if (action === 'subs' || action === 'subtitle') throw new Error('No se pudieron cargar los subtítulos (HTTP ' + response.status + '). Puedes seguir viendo el vídeo y reintentar.')
      throw new Error('TorrServer no pudo completar la operación (HTTP ' + response.status + ').')
    }
    if (action === 'rem') return // TorrServer answers rem with an empty body
    if (action === 'subtitle') {
      var text = await Promise.race([response.text(), timeout])
      if (text.length > 2 * 1024 * 1024 || !/^\uFEFF?WEBVTT(?:[\s]|$)/.test(text)) throw new Error('El subtítulo no está en un formato compatible.')
      return text
    }
    var data = await Promise.race([response.json(), timeout])
    if (action === 'subs') {
      if (!Array.isArray(data)) throw new Error('La lista de subtítulos no es válida.')
      return data.filter(function (track, index, all) {
        return track && Number.isInteger(track.index) && track.index > 0 && typeof track.name === 'string' && track.name.trim() &&
          all.findIndex(function (other) { return other && other.index === track.index }) === index
      }).map(function (track) {
        return { index: track.index, name: String(track.title || track.name).slice(0, 500), lang: /^[a-z]{2,3}(?:-[a-zA-Z0-9]+)*$/.test(track.lang || '') ? track.lang : 'und' }
      })
    } else if (action === 'list') {
      if (data === null) return []
      if (!Array.isArray(data)) throw new Error('Respuesta de TorrServer no válida.')
      data.forEach(function (torrent) { torrentHash(torrent.hash) })
    } else {
      torrentHash(data.hash)
      if (data.file_stats !== undefined && !Array.isArray(data.file_stats)) throw new Error('Respuesta de TorrServer no válida.')
    }
    return data
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('TorrServer tarda demasiado. Reintenta y comprueba los peers de la fuente.')
    if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('No se pudo conectar con TorrServer. Revisa su dirección en Descargas y la conexión (HTTPS y CORS si usas otro servidor).')
    throw error
  } finally { clearTimeout(timer) }
}
// Strict direct playback avoids guessing between files; drawer playback keeps its largest-file default.
export function pickVideo (files, episode, single) {
  if (single && !episode && files.length !== 1) return null
  if (!episode) return files.slice().sort(function (a, b) { return (b.length || 0) - (a.length || 0) })[0] || null
  return files.filter(function (file) {
    var match = file.path.match(/S(\d{1,2})[ .]?E(\d{1,3})/i) || file.path.match(/\b(\d{1,2})x(\d{2,3})\b/)
    return match && +match[1] === episode.season && +match[2] === episode.episode
  })[0] || null
}
