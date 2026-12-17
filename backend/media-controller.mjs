import { mediaRepository } from './media-repository.mjs'
import { mediaService } from './media-service.mjs'

export async function mediaController(request, env, fail) {
  if (request.method !== 'GET') fail(405, 'Método no permitido')
  var path = new URL(request.url).pathname
  var service = mediaService(mediaRepository(env.DB), fail, env.FETCH)
  if (path !== '/api/media') {
    var match = path.match(/^\/api\/media\/(tt\d{5,12})(\/torrents)?$/)
    if (!match) fail(404, 'Ruta no encontrada')
    if (new URL(request.url).search) fail(400, 'Filtro no válido')
    return match[2] ? service.torrents(match[1]) : service.get(match[1])
  }
  var params = new URL(request.url).searchParams, filters = {}
  for (var key of params.keys()) {
    if (!['name', 'type', 'rating', 'year'].includes(key) || params.getAll(key).length !== 1) fail(400, 'Filtro no válido')
  }
  if (params.has('name')) {
    var name = params.get('name').trim()
    if (!name || name.length > 200 || /[\x00-\x1f]/.test(name)) fail(400, 'Nombre no válido')
    filters.name = name
  }
  if (params.has('type')) {
    if (!['movie', 'series'].includes(params.get('type'))) fail(400, 'Tipo no válido')
    filters.type = params.get('type')
  }
  if (params.has('rating')) {
    var rating = params.get('rating')
    if (!/^(?:[0-9](?:\.\d)?|10(?:\.0)?)$/.test(rating)) fail(400, 'Valoración no válida')
    filters.rating = +rating
  }
  if (params.has('year')) {
    var year = params.get('year')
    if (!/^\d{4}$/.test(year) || +year < 1800 || +year > 2100) fail(400, 'Año no válido')
    filters.year = +year
  }
  return service.list(filters)
}
