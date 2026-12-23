import { providers, text } from './catalog-sync.mjs'
import { rutorUrl, rutorResults } from './rutor.mjs'

var pageSize = 60, day = 86400000, images = providers.tmdb.images, genreNames = providers.tmdb.genres

async function upstream(url, ttl, fetcher = fetch) {
  var response = await fetcher(url, { signal: AbortSignal.timeout(8000), cf: { cacheTtl: ttl, cacheEverything: true } })
  if (!response.ok) throw new Error('Upstream unavailable')
  return response
}
async function json(url, ttl, fetcher) { return (await upstream(url, ttl, fetcher)).json() }

// Artwork loads in the browser so a missing stored poster never delays catalog results.
function card(row) {
  var item = { id: row.id, title: row.title, originalTitle: row.originalTitle, type: row.type, year: row.year, rating: row.rating, votes: row.votes }
  var genres = row.genres ? JSON.parse(row.genres).map(function (id) { return genreNames[id] }).filter(Boolean) : []
  if (row.titleEs) item.titleEs = row.titleEs
  if (row.overview) item.overview = row.overview
  if (genres.length) item.genres = genres
  if (row.backdrop) item.backdrop = images.backdrop + row.backdrop
  item.poster = row.poster ? images.poster + row.poster : 'https://images.metahub.space/poster/small/' + row.id + '/img'
  return item
}

export { card as mediaCard }

function paged(rows, page) {
  return { items: rows.slice(0, pageSize).map(card), next: rows.length > pageSize ? page + 1 : null }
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
      if (page) return paged(await repository.list(filters, window(page)), page)
      var items = await repository.list(filters)
      return { items: items.map(card) }
    },
    async featured(type, page) {
      return paged(await repository.featured(type, window(page)), page)
    },
    async get(id) {
      var row = await repository.get(id)
      if (!row) fail(404, 'Título no encontrado')
      var item = card(row), extra = await omdb(row)
      if (extra && Object.keys(extra).length) item.omdb = extra
      return { item: item }
    },
    async torrents(id) {
      var item = await repository.get(id)
      if (!item) fail(404, 'Título no encontrado')
      var url = new URL('https://therarbg.to/api/v1/search/')
      url.search = new URLSearchParams({ q: item.title, category: item.type === 'movie' ? 'movies' : 'tv', sort: 'seeders', limit: '250' })
      // Russian titles also ask Rutor: RarBg has almost none. One failing source never hides the other.
      var russian = /[а-яё]/i.test(item.originalTitle)
      var found = await Promise.allSettled([
        json(url, 60, fetcher).then(function (data) {
          if (!Array.isArray(data.results)) throw new Error('Invalid torrent response')
          return data.results
        }),
        russian ? upstream(rutorUrl(item.originalTitle), 60, fetcher).then(async function (page) { return rutorResults(await page.text(), item) }) : []
      ])
      var rarbg = found[0].value, rutor = found[1].value || []
      if (!rarbg && !rutor.length) fail(502, 'No se pudieron cargar las fuentes. Inténtalo de nuevo.')
      var probes = []
      try { probes = await repository.probes(id) } catch (_) {} // the retained D1 has no 0006 tables
      // Probed torrents the title search misses (e.g. releases named in Spanish) are added with their last known seeds.
      var results = (rarbg || []).concat(rutor, probes.map(function (row) { return { infoHash: row.hash, imdb: id, name: row.name, seeders: row.seeds, size: row.size } }))
      var artwork = card(item).poster, seen = new Set()
      var torrents = results.filter(function (torrent) {
        return torrent && torrent.imdb === id && typeof torrent.name === 'string' &&
          torrent.name.trim().length > 0 && torrent.name.length <= 500 && !/[\x00-\x1f]/.test(torrent.name) &&
          /^[a-f0-9]{40}$/i.test(torrent.infoHash || '')
      }).map(function (torrent) {
        var hash = torrent.infoHash.toLowerCase(), seeds = Number.isSafeInteger(torrent.seeders) && torrent.seeders >= 0 ? torrent.seeders : 0
        var size = Number.isSafeInteger(torrent.size) && torrent.size >= 0 ? torrent.size : 0
        return { id: hash, title: torrent.name.trim(), imdb: id, seeds: seeds, size: size,
          magnet: 'magnet:?xt=urn:btih:' + hash + '&dn=' + encodeURIComponent(torrent.name) + '&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce' +
            (torrent.source === 'rutor' ? '&tr=udp%3A%2F%2Fopentor.net%3A6969' : ''), // Rutor's own tracker: many of its seeds announce only there
          description: (size / 1073741824).toFixed(2) + ' GB · ' + seeds + ' seeds',
          name: item.title, ...(item.year >= 1900 ? { year: item.year } : {}),
          ...(artwork ? { poster: artwork } : {}), source: torrent.source === 'rutor' ? 'rutor' : 'rarbg', lang: 'all' }
      }).filter(function (torrent) {
        if (seen.has(torrent.id)) return false
        seen.add(torrent.id)
        return true
      }).sort(function (a, b) { return b.seeds - a.seeds }).slice(0, 250)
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
