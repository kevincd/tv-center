import { providers, text } from './catalog-sync.mjs'

var pageSize = 60, day = 86400000, images = providers.tmdb.images, genreNames = providers.tmdb.genres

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

// Public item: legacy fields always; TMDB fields only when stored. Poster from the DB, Cinemeta as fallback.
async function card(row, fetcher) {
  var item = { id: row.id, title: row.title, originalTitle: row.originalTitle, type: row.type, year: row.year, rating: row.rating, votes: row.votes }
  var genres = row.genres ? JSON.parse(row.genres).map(function (id) { return genreNames[id] }).filter(Boolean) : []
  if (row.titleEs) item.titleEs = row.titleEs
  if (row.overview) item.overview = row.overview
  if (genres.length) item.genres = genres
  if (row.backdrop) item.backdrop = images.backdrop + row.backdrop
  item.poster = row.poster ? images.poster + row.poster : await poster(row, fetcher)
  return item
}

async function paged(rows, page, fetcher) {
  return { items: await Promise.all(rows.slice(0, pageSize).map(function (row) { return card(row, fetcher) })), next: rows.length > pageSize ? page + 1 : null }
}

function window(page) { return { size: pageSize + 1, offset: (page - 1) * pageSize } }

export function mediaService(repository, fail, fetcher, omdbKey) {
  // Stored OMDb data, refreshed when stale and within the daily cap; any failure keeps the stored data.
  async function omdb(item) {
    var config = providers.omdb, now = Date.now(), stored
    try { stored = JSON.parse(item.extra || '{}').omdb } catch (_) {}
    var ttl = now - Date.parse(item.releaseDate) < config.recentDays * day ? config.recentTtlDays : config.ttlDays
    if (!omdbKey || now - Date.parse(item.omdbAt) < ttl * day) return stored
    var today = new Date(now).toISOString().slice(0, 10)
    if (!await repository.takeQuota('omdb', today, config.dailyQuota)) return stored
    try {
      var url = new URL(config.url), value = {}
      url.search = new URLSearchParams({ i: item.id, apikey: omdbKey })
      var data = await json(url, 3600, fetcher)
      if (data.Response === 'True') {
        var rotten = Array.isArray(data.Ratings) && data.Ratings.find(function (r) { return r && r.Source === 'Rotten Tomatoes' })
        for (var [key, source] of Object.entries({ ...config.map, rottenTomatoes: null })) {
          var found = text(source ? data[source] : rotten && rotten.Value, 500)
          if (found && found !== 'N/A') value[key] = found
        }
      } else if (!/not found|incorrect imdb/i.test(data.Error)) throw new Error('OMDb refused')
      await repository.saveOmdb(item.id, value, new Date(now).toISOString())
      return value
    } catch (_) {
      await repository.stopQuota('omdb', today, config.dailyQuota) // until the next UTC day
      return stored
    }
  }
  return {
    async list(filters, page) {
      if (page) return paged(await repository.list(filters, window(page)), page, fetcher)
      var items = await repository.list(filters)
      return { items: await Promise.all(items.map(function (row) { return card(row, fetcher) })) }
    },
    async featured(type, page) {
      return paged(await repository.featured(type, window(page)), page, fetcher)
    },
    async get(id) {
      var row = await repository.get(id)
      if (!row) fail(404, 'Título no encontrado')
      var item = await card(row, fetcher), extra = await omdb(row)
      if (extra && Object.keys(extra).length) item.omdb = extra
      return { item: item }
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
      var artwork = (await card(item, fetcher)).poster, seen = new Set()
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
      var probes = []
      try { probes = await repository.probes(torrents.map(function (t) { return t.id })) } catch (_) {} // the retained D1 has no 0006 tables
      var byHash = new Map(probes.map(function (row) { return [row.hash, row] }))
      torrents.forEach(function (torrent) {
        var row = byHash.get(torrent.id)
        if (row) torrent.probe = { audio: JSON.parse(row.audio || '[]').map(function (a) { return { lang: a.lang, title: a.title, codec: a.codec || null } }),
          subs: JSON.parse(row.subs || '[]').map(function (s) { return { lang: s.lang, title: s.title, forced: s.forced } }) }
      })
      return { items: torrents }
    }
  }
}
