import { repository } from './data.mjs'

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
  return { id: id, title: value.title.trim(), description: value.description, magnet: value.magnet, seeds: value.seeds, imdb: value.imdb || null }
}

async function householdKey(request, env) {
  var ip = request.headers.get('CF-Connecting-IP')
  if (!ip || !env.IP_HASH_SECRET || env.IP_HASH_SECRET.length < 32) fail(503, 'El servicio de perfiles no está configurado')
  var encoder = new TextEncoder()
  var key = await crypto.subtle.importKey('raw', encoder.encode(env.IP_HASH_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  var signature = await crypto.subtle.sign('HMAC', key, encoder.encode(ip))
  return Array.from(new Uint8Array(signature), function (b) { return b.toString(16).padStart(2, '0') }).join('')
}

async function route(request, env) {
  var path = new URL(request.url).pathname
  var household = await householdKey(request, env)
  var data = repository(env.DB)
  if (path === '/api/profiles') {
    if (request.method === 'GET') return { profiles: await data.profiles(household) }
    if (request.method === 'POST') {
      var input = await bodyJSON(request)
      if (!text(input.name, 40)) fail(400, 'El alias debe tener entre 1 y 40 caracteres')
      return { profile: await data.createProfile(household, input.name.trim()) }
    }
    fail(405, 'Método no permitido')
  }
  var match = path.match(/^\/api\/profiles\/([a-f0-9-]{36})\/lists(?:\/(favorites|downloaded|wishlist)\/([a-f0-9]{40}|[a-z2-7]{32}))?$/i)
  if (!match) fail(404, 'Ruta no encontrada')
  if (!await data.profile(household, match[1])) fail(404, 'Perfil no encontrado para esta conexión')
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
      headers['Access-Control-Allow-Headers'] = 'Content-Type'
      headers['Access-Control-Max-Age'] = '86400'
      return new Response(null, { status: 204, headers: headers })
    }
    try {
      return new Response(JSON.stringify(await route(request, env)), { headers: headers })
    } catch (error) {
      return new Response(JSON.stringify({ error: error.status ? error.message : 'No se pudieron guardar o cargar los datos. Inténtalo de nuevo.' }), { status: error.status || 503, headers: headers })
    }
  }
}
