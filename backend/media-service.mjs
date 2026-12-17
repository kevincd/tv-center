async function json(url, ttl, fetcher = fetch) {
  var response = await fetcher(url, { signal: AbortSignal.timeout(8000), cf: { cacheTtl: ttl, cacheEverything: true } })
  if (!response.ok) throw new Error('Upstream unavailable')
  return response.json()
}

async function poster(item, fetcher) {
  try {
    var data = await json('https://v3-cinemeta.strem.io/meta/' + item.type + '/' + item.id + '.json', 3600, fetcher)
    var meta = data.meta
    if (meta && meta.id === item.id && meta.type === item.type && typeof meta.poster === 'string' &&
      /^https:\/\//.test(meta.poster) && meta.poster.length <= 1000) return meta.poster
  } catch (_) {}
  return null
}

export function mediaService(repository, fail, fetcher) {
  return {
    async list(filters) {
      var items = await repository.list(filters)
      return { items: await Promise.all(items.map(async function (item) {
        return { ...item, poster: await poster(item, fetcher) }
      })) }
    },
    async get(id) {
      var item = await repository.get(id)
      if (!item) fail(404, 'Título no encontrado')
      return { item: { ...item, poster: await poster(item, fetcher) } }
    },
    async torrents(id) {
      var item = await repository.get(id)
      if (!item) fail(404, 'Título no encontrado')
      var url = new URL('https://therarbg.to/api/v1/search/')
      url.search = new URLSearchParams({ q: item.title, category: item.type === 'movie' ? 'movies' : 'tv', sort: 'seeders', limit: '250' })
      var result
      try {
        result = await json(url, 60, fetcher)
        if (!Array.isArray(result.results)) throw new Error('Invalid torrent response')
      } catch (_) { fail(502, 'No se pudieron cargar las fuentes. Inténtalo de nuevo.') }
      var artwork = await poster(item, fetcher), seen = new Set()
      var torrents = result.results.filter(function (torrent) {
        return torrent && torrent.imdb === id && typeof torrent.name === 'string' &&
          torrent.name.trim().length > 0 && torrent.name.length <= 500 && !/[\x00-\x1f]/.test(torrent.name) &&
          /^[a-f0-9]{40}$/i.test(torrent.infoHash || '')
      }).map(function (torrent) {
        var hash = torrent.infoHash.toLowerCase(), seeds = Number.isSafeInteger(torrent.seeders) && torrent.seeders >= 0 ? torrent.seeders : 0
        var size = Number.isSafeInteger(torrent.size) && torrent.size >= 0 ? torrent.size : 0
        return { id: hash, title: torrent.name.trim(), imdb: id, seeds: seeds, size: size,
          magnet: 'magnet:?xt=urn:btih:' + hash + '&dn=' + encodeURIComponent(torrent.name) + '&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce',
          description: (size / 1073741824).toFixed(2) + ' GB · ' + seeds + ' seeds',
          name: item.title, ...(item.year >= 1900 ? { year: item.year } : {}),
          ...(artwork ? { poster: artwork } : {}), source: 'rarbg', lang: 'all' }
      }).filter(function (torrent) {
        if (seen.has(torrent.id)) return false
        seen.add(torrent.id)
        return true
      }).sort(function (a, b) { return b.seeds - a.seeds }).slice(0, 250)
      return { items: torrents }
    }
  }
}
