import { authFor, mediaUrl } from './media.js'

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
// GStreamer HLS of a file: video copied, the chosen audio track (0-based) converted to AAC for browsers without Dolby/DTS.
export function hlsStream (base, hash, id, audio) {
  torrentStream(base, hash, id) // same hash and file id validation
  return base + '/gst/' + hash + '/master.m3u8?index=' + id + (audio > 0 ? '&audio=' + audio : '')
}
var gstChecks = {}
// Whether this TorrServer serves GStreamer HLS; asked once per base, any failure means no (direct playback).
export function gstReady (base) {
  if (!base) return Promise.resolve(false)
  if (!gstChecks[base]) gstChecks[base] = fetch(base + '/gst/echo', { headers: authFor(base + '/gst/echo'), cache: 'no-store' }).then(function (response) {
    return response.ok ? response.json() : {}
  }).then(function (data) { return !!(data && data.gstreamer && data.gstreamer.works) }, function () { return false })
  return gstChecks[base]
}
// Browsers other than the TV lack Dolby/DTS decoders: use the server's HLS (AAC audio) when they play HLS natively.
export function convertsAudio (base) {
  var tv = document.documentElement.classList.contains('tv')
  return !tv && document.createElement('video').canPlayType('application/vnd.apple.mpegurl') ? gstReady(base) : Promise.resolve(false)
}
export function videoFiles (torrent) {
  return (torrent.file_stats || []).filter(function (file) {
    return file && Number.isSafeInteger(file.id) && file.id > 0 && /\.(mp4|m4v|mkv|webm|avi|mov|ts|m2ts|mpg|mpeg|ogv)$/i.test(file.path || '')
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
    path = '/stream?link=' + encodeURIComponent(item.magnet ? inspectionMagnet(item) : torrentHash(item.hash)) + '&stat'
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
      headers: Object.assign(get ? {} : { 'Content-Type': 'application/json' }, authFor(base + path)),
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
// A release name or file size cannot disambiguate multiple videos.
export function pickVideo (files, episode, single) {
  var videos = videoFiles({ file_stats: files })
  var ids = videos.map(function (file) { return file.id })
  if (new Set(ids).size !== ids.length || (!episode && videos.length !== 1)) return null
  var matches = videos.filter(function (file) {
    if (!episode) return !/(?:S\d{1,2}[ .]?E\d{1,3}|\b\d{1,2}x\d{2,3}\b)/i.test(file.path)
    var token = /(?:^|[^a-z0-9])(?:S(\d{1,2})[ .]?E(\d{1,3})|(\d{1,2})x(\d{2,3}))/i.exec(file.path)
    if (!token) return false
    var tail = file.path.slice(token.index + token[0].length)
    // Episode ranges need explicit separators; a following resolution is not an episode.
    if (/^[a-z0-9]|^[ ._-]*(?:E\d|S\d{1,2}[ .]?E\d)|^[ ._]*[-+&/][ ._]*\d{1,3}(?![a-z0-9])|^[ ._]*(?:and|&|to)[ ._]*\d/i.test(tail)) return false
    if (/(?:S\d{1,2}[ .]?E\d{1,3}|\b\d{1,2}x\d{2,3}\b)/i.test(tail)) return false
    return +(token[1] || token[3]) === episode.season && +(token[2] || token[4]) === episode.episode
  })
  return matches.length === 1 ? matches[0] : null
}

function inspectionMagnet (item) {
  var hash = torrentHash(item.id || item.hash).toLowerCase()
  var link
  try { link = new URL(item.magnet) } catch (_) { throw new Error('La fuente no tiene un magnet válido.') }
  var topics = link.searchParams.getAll('xt'), topic = topics.length === 1 ? topics[0].toLowerCase().replace(/^urn:btih:/, '') : ''
  if (/^[a-z2-7]{32}$/.test(topic)) {
    var alphabet = 'abcdefghijklmnopqrstuvwxyz234567', bits = 0, value = 0, hex = ''
    topic.split('').forEach(function (char) {
      value = (value << 5) | alphabet.indexOf(char)
      bits += 5
      if (bits >= 8) {
        bits -= 8
        hex += ('0' + ((value >> bits) & 255).toString(16)).slice(-2)
      }
    })
    topic = hex
  }
  if (link.protocol !== 'magnet:' || topics.length !== 1 || !/^urn:btih:/i.test(topics[0]) || topic !== hash) throw new Error('La fuente no tiene un magnet válido.')
  return item.magnet
}

var inspections = new Map()
export async function inspectMetadata (base, item, signal) {
  if (!base) throw new Error('Configura la dirección de TorrServer en Ajustes y fuentes → Ver → Descargas.')
  var magnet = inspectionMagnet(item), hash = (item.id || item.hash).toLowerCase()
  base = torrServerUrl(base, typeof location === 'object' ? location.href : base)
  if (signal && signal.aborted) throw new Error('Inspección cancelada.')
  var key = base + '|' + hash, entry = inspections.get(key)
  if (!entry || entry.expires <= Date.now()) {
    entry = { expires: Infinity }
    inspections.set(key, entry)
    entry.promise = torrRequest(base, 'stat', { hash: hash, magnet: magnet }).then(function (data) {
      if (data.hash.toLowerCase() !== hash || !Array.isArray(data.file_stats) || !data.file_stats.length) throw new Error('Metadata ausente o no válida.')
      var ids = new Set()
      var files = data.file_stats.map(function (file) {
        if (!file || !Number.isSafeInteger(file.id) || file.id < 1 || ids.has(file.id) ||
          typeof file.path !== 'string' || !file.path.trim() || /[\x00-\x1f\x7f]/.test(file.path) ||
          !Number.isSafeInteger(file.length) || file.length < 0) throw new Error('TorrServer devolvió un archivo no válido.')
        ids.add(file.id)
        return Object.freeze({ id: file.id, path: file.path, length: file.length })
      })
      entry.expires = Date.now() + 600000
      return Object.freeze({ hash: hash, files: Object.freeze(files) })
    }).catch(function (error) { inspections.delete(key); throw error })
  }
  if (!signal) return entry.promise
  return new Promise(function (resolve, reject) {
    function cancel () { reject(new Error('Inspección cancelada.')) }
    signal.addEventListener('abort', cancel, { once: true })
    entry.promise.then(function (value) {
      signal.removeEventListener('abort', cancel)
      if (!signal.aborted) resolve(value)
    }, function (error) {
      signal.removeEventListener('abort', cancel)
      reject(error)
    })
  })
}
