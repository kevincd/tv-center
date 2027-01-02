import { repository } from './data.mjs'
import languages from './languages.mjs'
import { mediaController } from './media-controller.mjs'
import { mediaRepository } from './media-repository.mjs'
import { mediaCard } from './media-service.mjs'

function fail(status, message) {
  var error = new Error(message)
  error.status = status
  throw error
}

async function bodyJSON(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) fail(415, 'Se requiere JSON')
  if (!request.body) fail(400, 'Falta el contenido')
  var reader = request.body.getReader(), chunks = [], size = 0
  while (true) {
    var chunk = await reader.read()
    if (chunk.done) break
    size += chunk.value.byteLength
    if (size > 8192) { await reader.cancel(); fail(413, 'Contenido demasiado grande') }
    chunks.push(chunk.value)
  }
  try {
    var value = JSON.parse(await new Blob(chunks).text())
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'JSON no válido')
    return value
  } catch (error) {
    if (error.status) throw error
    fail(400, 'JSON no válido')
  }
}

function text(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\x00-\x1f]/.test(value)
}

function itemInput(value, id) {
  if (!text(value.title, 500) || !text(value.magnet, 4000)) fail(400, 'Torrent no válido')
  var magnet
  try { magnet = new URL(value.magnet) } catch (_) { fail(400, 'Magnet no válido') }
  if (magnet.protocol !== 'magnet:' || !(magnet.searchParams.getAll('xt').some(function (xt) {
    return xt.toLowerCase() === 'urn:btih:' + id
  }))) fail(400, 'El magnet no coincide con el torrent')
  if (typeof value.description !== 'string' || value.description.length > 300) fail(400, 'Descripción no válida')
  if (!Number.isSafeInteger(value.seeds) || value.seeds < 0) fail(400, 'Seeds no válidos')
  if (value.imdb != null && !/^tt\d{5,12}$/.test(value.imdb)) fail(400, 'IMDb no válido')
  // Optional library details; older clients omit them.
  if (value.poster != null && !(text(value.poster, 1000) && /^https:\/\//.test(value.poster))) fail(400, 'Carátula no válida')
  if (value.name != null && !text(value.name, 300)) fail(400, 'Nombre no válido')
  if (value.year != null && !(Number.isInteger(value.year) && value.year >= 1900 && value.year <= 2100)) fail(400, 'Año no válido')
  if (value.size != null && !(Number.isSafeInteger(value.size) && value.size >= 0)) fail(400, 'Tamaño no válido')
  if (value.source != null && !text(value.source, 40)) fail(400, 'Fuente no válida')
  if (value.lang != null && !text(value.lang, 40)) fail(400, 'Idioma no válido')
  var out = { id: id, title: value.title.trim(), description: value.description, magnet: value.magnet, seeds: value.seeds, imdb: value.imdb || null }
  ;['poster', 'name', 'year', 'size', 'source', 'lang'].forEach(function (key) { if (value[key] != null) out[key] = value[key] })
  return out
}

var MAX_SECONDS = 360000 // 100 h
// Player choices restored with the position: subtitle ('' = off), its language and shift, and the audio track.
function settingsInput(value) {
  if (typeof value !== 'object' || Array.isArray(value)) fail(400, 'Ajustes no válidos')
  var out = {}, audio = value.audio
  function keep(target, source, key, valid) {
    if (source[key] == null) return
    if (!valid(source[key])) fail(400, 'Ajustes no válidos')
    target[key] = source[key]
  }
  function track(n) { return Number.isInteger(n) && n >= 0 && n < 1000 }
  keep(out, value, 'subtitle', function (v) { return typeof v === 'string' && /^(|\d{1,5}|subdl:[\w-]{1,100}\/[\w-]{1,100})$/.test(v) })
  keep(out, value, 'subtitleLang', function (v) { return typeof v === 'string' && /^[a-z]{2}$/.test(v) })
  keep(out, value, 'offset', function (v) { return typeof v === 'number' && Math.abs(v) <= MAX_SECONDS })
  if (audio == null) return out
  if (typeof audio !== 'object') fail(400, 'Ajustes no válidos')
  out.audio = {}
  keep(out.audio, audio, 'index', track)
  keep(out.audio, audio, 'device', track)
  keep(out.audio, audio, 'lang', function (v) { return typeof v === 'string' && v.length <= 40 })
  return out
}
function progressInput(value) {
  if (!text(value.path, 500)) fail(400, 'Archivo no válido')
  if (![value.position, value.duration].every(function (n) { return typeof n === 'number' && n >= 0 && n <= MAX_SECONDS })) fail(400, 'Tiempo no válido')
  if (value.duration === 0 || value.position > value.duration) fail(400, 'Tiempo no válido')
  if (value.imdb != null && !/^tt\d{5,12}$/.test(value.imdb)) fail(400, 'IMDb no válido')
  return { path: value.path, position: value.position, duration: value.duration, finished: value.position >= value.duration * 0.9, imdb: value.imdb || null,
    settings: value.settings == null ? null : settingsInput(value.settings) }
}

var FIELD = /^[\w.-]{1,100}$/
function sourceInput(value) {
  if (!text(value.name, 40)) fail(400, 'El nombre debe tener entre 1 y 40 caracteres')
  if (!text(value.url, 500) || value.url.indexOf('{q}') === -1) fail(400, 'La URL debe incluir {q}')
  var url
  try { url = new URL(value.url.split('{q}').join('x')) } catch (_) { fail(400, 'URL no válida') }
  if (url.protocol !== 'https:') fail(400, 'La URL debe ser HTTPS')
  if (typeof value.results !== 'string' || (value.results && !FIELD.test(value.results))) fail(400, 'Ruta de resultados no válida')
  if (![value.hash, value.title, value.seeds].every(function (f) { return typeof f === 'string' && FIELD.test(f) })) fail(400, 'Campos hash, título y seeds obligatorios')
  if (value.size != null && value.size !== '' && !(typeof value.size === 'string' && FIELD.test(value.size))) fail(400, 'Campo de tamaño no válido')
  return { name: value.name.trim(), url: value.url, results: value.results, hash: value.hash, title: value.title, seeds: value.seeds, size: value.size || '' }
}

// Fallback for networks whose DNS hides therarbg.to (Spanish ISP blocks). Fixed host and params: not an open proxy.
var RARBG_PARAMS = ['category', 'sort', 'limit', 'q', 'language', 'min_seeders']
async function rarbg(request, fetcher = fetch) {
  if (request.method !== 'GET') fail(405, 'Método no permitido')
  var input = new URL(request.url).searchParams, upstream = new URL('https://therarbg.to/api/v1/search/')
  RARBG_PARAMS.forEach(function (key) { if (input.has(key)) upstream.searchParams.set(key, input.get(key).slice(0, 200)) })
  try {
    var response = await fetcher(upstream, { cf: { cacheTtl: 60, cacheEverything: true } })
    if (response.ok) return await response.json()
  } catch (_) {}
  fail(502, 'The RarBg no responde')
}

async function route(request, env) {
  var path = new URL(request.url).pathname
  if (path === '/api/subtitles') {
    if (request.method !== 'GET') fail(405, 'Método no permitido')
    if (!env.SUBTITLES) fail(503, 'SubDL está pendiente de configurar en el servidor.')
    return env.SUBTITLES(request)
  }
  if (path === '/api/media' || path.startsWith('/api/media/')) return mediaController(request, env, fail)
  if (path === '/api/rarbg') return rarbg(request, env.FETCH)
  if (path === '/api/languages') {
    if (request.method !== 'GET') fail(405, 'Método no permitido')
    return { languages: languages }
  }
  var data = repository(env.DB)
  if (path === '/api/profiles') {
    if (request.method === 'GET') return { profiles: await data.profiles() }
    if (request.method === 'POST') {
      var input = await bodyJSON(request)
      if (!text(input.name, 40)) fail(400, 'El alias debe tener entre 1 y 40 caracteres')
      return { profile: await data.createProfile(input.name.trim()) }
    }
    fail(405, 'Método no permitido')
  }
  if (path === '/api/sources') {
    if (request.method === 'GET') return { sources: await data.sources() }
    if (request.method === 'POST') {
      var source = sourceInput(await bodyJSON(request))
      // shortcut: the list is global and unauthenticated, so cap it; add auth if spam appears.
      if ((await data.sources()).length >= 50) fail(409, 'Límite de 50 fuentes alcanzado')
      var created = await data.createSource(source)
      if (!created) fail(409, 'Ya existe una fuente con ese nombre')
      return { source: created }
    }
    fail(405, 'Método no permitido')
  }
  var sourceMatch = path.match(/^\/api\/sources\/([a-f0-9-]{36})$/i)
  if (sourceMatch) {
    if (request.method !== 'DELETE') fail(405, 'Método no permitido')
    await data.removeSource(sourceMatch[1].toLowerCase())
    return { ok: true }
  }
  var titleMatch = path.match(/^\/api\/profiles\/([a-f0-9-]{36})\/titles(?:\/([^/]+))?$/i)
  if (titleMatch) {
    var profile = titleMatch[1].toLowerCase(), imdb = titleMatch[2]
    if (!await data.profile(profile)) fail(404, 'Perfil no encontrado')
    if (!imdb && request.method === 'GET') return { items: await data.titles(profile) }
    if (imdb && !/^tt\d{5,12}$/.test(imdb)) fail(400, 'IMDb no válido')
    if (imdb && request.method === 'PUT') {
      if (request.body) {
        var reader = request.body.getReader(), chunk
        while (!(chunk = await reader.read()).done) {
          if (chunk.value.byteLength) { await reader.cancel(); fail(400, 'No envíes datos del título') }
        }
      }
      var row = await mediaRepository(env.DB).get(imdb)
      if (!row) fail(404, 'Título no encontrado')
      return { ok: true, item: await data.saveTitle(profile, mediaCard(row)) }
    }
    if (imdb && request.method === 'DELETE') {
      await data.removeTitle(profile, imdb)
      return { ok: true }
    }
    fail(405, 'Método no permitido')
  }
  var progressMatch = path.match(/^\/api\/profiles\/([a-f0-9-]{36})\/progress(?:\/([a-f0-9]{40})\/(\d{1,5}))?$/i)
  if (progressMatch) {
    if (!await data.profile(progressMatch[1])) fail(404, 'Perfil no encontrado')
    if (!progressMatch[2] && request.method === 'GET') return { progress: await data.progress(progressMatch[1]) }
    if (progressMatch[2] && request.method === 'PUT') {
      var file = +progressMatch[3]
      if (file < 1) fail(400, 'Archivo no válido')
      await data.saveProgress(progressMatch[1], progressMatch[2].toLowerCase(), file, progressInput(await bodyJSON(request)))
      return { ok: true }
    }
    if (progressMatch[2] && request.method === 'DELETE') {
      await data.removeProgress(progressMatch[1], progressMatch[2].toLowerCase(), +progressMatch[3])
      return { ok: true }
    }
    fail(405, 'Método no permitido')
  }
  var match = path.match(/^\/api\/profiles\/([a-f0-9-]{36})\/lists(?:\/(favorites|downloaded|wishlist)\/([a-f0-9]{40}|[a-z2-7]{32}))?$/i)
  if (!match) fail(404, 'Ruta no encontrada')
  if (!await data.profile(match[1])) fail(404, 'Perfil no encontrado')
  if (!match[2] && request.method === 'GET') return { lists: await data.lists(match[1]) }
  if (match[2] && request.method === 'PUT') {
    await data.save(match[1], match[2], itemInput(await bodyJSON(request), match[3].toLowerCase()))
    return { ok: true }
  }
  if (match[2] && request.method === 'DELETE') {
    await data.remove(match[1], match[2], match[3].toLowerCase())
    return { ok: true }
  }
  fail(405, 'Método no permitido')
}

export default {
  async fetch(request, env) {
    var origin = request.headers.get('Origin')
    var allowed = (env.ALLOWED_ORIGINS || '').split(',').map(function (s) { return s.trim() })
    var headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Vary': 'Origin', 'X-Content-Type-Options': 'nosniff' }
    if (origin && allowed.indexOf(origin) === -1) return new Response(JSON.stringify({ error: 'Origen no permitido' }), { status: 403, headers: headers })
    if (origin) headers['Access-Control-Allow-Origin'] = origin
    if (request.method === 'OPTIONS') {
      headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS'
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
      headers['Access-Control-Max-Age'] = '86400'
      return new Response(null, { status: 204, headers: headers })
    }
    try {
      if (env.READ_ONLY === '1' && ['POST', 'PUT', 'DELETE'].includes(request.method)) fail(503, 'Servicio en mantenimiento. Inténtalo de nuevo más tarde.')
      return new Response(JSON.stringify(await route(request, env)), { headers: headers })
    } catch (error) {
      return new Response(JSON.stringify({ error: error.status ? error.message : 'No se pudieron guardar o cargar los datos. Inténtalo de nuevo.' }), { status: error.status || 503, headers: headers })
    }
  }
}
