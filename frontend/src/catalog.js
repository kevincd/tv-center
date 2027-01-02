import { evaluateSource, parseReleaseName } from './releases.js'
import { nextEpisode, seriesContext } from './media.js'

var posters = {}, metadata = Object.create(null), enc = encodeURIComponent

function fmtSize (n) {
  var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return (i ? n.toFixed(1) : n) + ' ' + u[i]
}
function magnetFor (hash, name) {
  var trs = ['udp://tracker.opentrackr.org:1337/announce', 'udp://open.demonii.com:1337/announce', 'udp://tracker.openbittorrent.com:6969/announce']
  return 'magnet:?xt=urn:btih:' + hash + '&dn=' + enc(name) + trs.map(function (t) { return '&tr=' + enc(t) }).join('')
}
function getJSON (url, timeout) {
  if (!timeout) return fetch(url).then(function (r) { return r.json() })
  var controller = typeof AbortController === 'function' ? new AbortController() : null, timer
  return new Promise(function (resolve, reject) {
    timer = setTimeout(function () {
      reject(new Error('La fuente tardó demasiado en responder. Inténtalo de nuevo.'))
      if (controller) controller.abort()
    }, timeout)
    // Older Tizen browsers lack AbortController; the timer still bounds the wait.
    fetch(url, controller ? { signal: controller.signal } : undefined).then(function (r) { return r.json() }).then(resolve, reject)
  }).then(function (data) {
    clearTimeout(timer)
    return data
  }, function (error) {
    clearTimeout(timer)
    throw error
  })
}

// Fuentes de datos: normalizan a { id, title, description, magnet, seeds, imdb? }
function searchRarbg (q, options) {
  var lang = options.lang, minSeeds = options.minSeeds // CORS abierto; filtra idioma y seeds en el servidor
  var category = options.type === 'movie' ? 'movies' : options.type === 'series' ? 'tv' : 'movies,tv'
  var qs = 'category=' + category + '&sort=seeders&limit=250&q=' + enc(q)
  if (!options.includeUnknown && lang !== 'all' && lang !== 'vose') qs += '&language=' + enc(lang)
  if (minSeeds) qs += '&min_seeders=' + minSeeds
  return getJSON('https://therarbg.to/api/v1/search/?' + qs, options.proxy ? 4000 : 8000).catch(function (error) {
    if (!options.proxy) throw error
    return getJSON(options.proxy + '?' + qs, 8000) // algunos DNS (operadoras en España) bloquean therarbg.to; el Worker sí lo resuelve
  }).then(function (d) {
    return (d.results || []).map(function (t) {
      var s = t.seeders || 0
      return { id: t.infoHash, title: t.name, description: fmtSize(t.size || 0) + ' · ' + s + ' seeds', magnet: t.magnet, seeds: s, size: t.size || 0, imdb: t.imdb }
    })
  })
}
function searchYbt (q, options) { // CORS abierto; sin filtro de idioma en el servidor
  var u = 'https://yourbittorrent.com/api/search.json?sort=seeds&limit=250&q=' + enc(q)
  if (options.type === 'movie') u += '&category=1'
  else if (options.type === 'series') u += '&category=3'
  return getJSON(u, 8000).then(function (d) {
    return (d.results || []).map(function (t) {
      var s = t.seeds || 0
      return { id: t.infohash, title: t.name, description: fmtSize(t.size_bytes || 0) + ' · ' + s + ' seeds', magnet: t.magnet, seeds: s, size: t.size_bytes || 0 }
    })
  })
}
function searchCsv (q) { // CORS abierto; sin filtro de idioma en el servidor
  var u = 'https://torrents-csv.com/service/search?size=250&q=' + enc(q)
  return getJSON(u, 8000).then(function (d) {
    return (d.torrents || []).map(function (t) {
      var s = t.seeders || 0
      return { id: t.infohash, title: t.name, description: fmtSize(t.size_bytes || 0) + ' · ' + s + ' seeds', magnet: magnetFor(t.infohash, t.name), seeds: s, size: t.size_bytes || 0 }
    })
  })
}
// Fuente guardada en la API: plantilla de URL con {q} y rutas "a.b" a los campos. Sus datos no son de fiar:
// solo se acepta un infohash hexadecimal y el magnet se construye aquí.
function field (obj, path) {
  return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k] }, obj)
}
function searchCustom (q, options) {
  var s = options.custom
  return getJSON(s.url.split('{q}').join(enc(q)), 8000).then(function (d) {
    var list = s.results ? field(d, s.results) : d
    return (Array.isArray(list) ? list : []).map(function (t) {
      var hash = String(field(t, s.hash) || '').toLowerCase(), name = field(t, s.title)
      var seeds = Math.max(0, Math.floor(+field(t, s.seeds) || 0)), size = s.size ? +field(t, s.size) || 0 : 0
      if (!/^[a-f0-9]{40}$/.test(hash) || typeof name !== 'string' || !name.trim()) return null
      return { id: hash, title: name, description: (size ? fmtSize(size) + ' · ' : '') + seeds + ' seeds', magnet: magnetFor(hash, name), seeds: seeds, size: Math.max(0, Math.floor(size)) }
    }).filter(Boolean)
  })
}

// Idioma por marcas en el nombre, definidas en backend/languages.mjs (The RarBg ya filtró en el servidor).
function marks (pattern, title) { return !!pattern && new RegExp(pattern, 'i').test(title) }
function keep (it, options) {
  var language = options.lang === 'all' ? null : options.languages[options.lang]
  if (it.seeds < options.minSeeds) return false
  if (options.lang === 'vose') return /\bvose\b/i.test(it.title)
  if (!language) return true
  if (options.source === 'rarbg') return !marks(language.exclude, it.title)
  if (marks(language.prefer, it.title)) return true
  return !marks(language.exclude, it.title) && marks(language.include, it.title)
}

// Del nombre de un torrent saca "Título año": corta en la primera etiqueta de calidad/códec y quita el prefijo de la web.
var JUNK = /^(?:2160p|1080p|720p|576p|480p|4k|uhd|bluray|blu-ray|brrip|bdrip|remux|bdremux|webrip|web-dl|webdl|hdrip|dvdrip|dvd|hdtv|hdcam|cam|ts|x264|x265|h264|h265|hevc|avc|av1|10bit|8bit|aac5|ac35|eac35|aac|ac3|eac3|ddp5|dd5|dts|truehd|hdma|atmos|proper|repack|extended|uncut|unrated|remastered|multi|dual|subbed|dubbed|latino|castellano|espanol|spanish|english|vose|hdr|sdr|dv|imax|complete|season|s\d{2}e\d{2}|s\d{2}|e\d{2})$/i
function titleOf (name) {
  var s = String(name).replace(/^\s*www\..*?\s-\s/i, ' ').replace(/\.[a-z0-9]{2,4}$/i, ' ')
  var years = s.match(/\b(19\d\d|20\d\d)\b/g)
  var year = years ? years[years.length - 1] : ''
  s = s.replace(/\[[^\]]*\b(19|20)\d\d\b.*$/, ' ') // "Título [año, país, calidad] Dub…": el título va antes
  s = s.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
  var tokens = s.split(/[^A-Za-z0-9À-ɏЀ-ӿ-]+/).filter(function (w) { return w !== '' })
  var kept = []
  for (var i = 0; i < tokens.length; i++) {
    if (i && (JUNK.test(tokens[i]) || tokens[i] === year)) break
    kept.push(tokens[i])
  }
  return (kept.join(' ') + ' ' + year).trim()
}
// Cinemeta metadata is shared by classification and posters, including pending requests.
var CM = 'https://v3-cinemeta.strem.io/'
function metadataFor (it) {
  return catalogMatch(it).then(function (m) { return m ? { type: m.type, poster: m.poster || null } : null })
}
export function catalogMatch (it, typed) {
  var t = titleOf(it.title)
  var imdb = typed ? it.id : /^tt\d+$/.test(it.imdb || '') ? it.imdb : ''
  var key = typed ? it.type + '/' + imdb : imdb || t.toLowerCase()
  var year = (t.match(/\b(19\d\d|20\d\d)\b/g) || []).pop() || ''
  var name = year ? t.slice(0, -5).trim() : t
  function normalized (value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9À-ɏЀ-ӿ]+/g, '')
  }
  function matchesTitle (m) {
    return normalized(m.name) === normalized(name) && (!year || String(m.releaseInfo || '').slice(0, 4) === year)
  }
  function pick (result) {
    if (!result) return null
    var matches = result.matches
    // Wrong-type IMDb endpoints can return unrelated content with the requested ID.
    if (imdb && (matches.length > 1 || result.incomplete)) matches = matches.filter(matchesTitle)
    return matches.length === 1 ? matches[0] : null
  }
  if (metadata[key]) return metadata[key].then(pick)
  var request = Promise.all((typed ? [it.type] : ['movie', 'series']).map(function (type) {
    var url = imdb ? 'meta/' + type + '/' + imdb + '.json' : 'catalog/' + type + '/top/search=' + enc(name) + '.json'
    return getJSON(CM + url).then(function (j) {
      var list = imdb ? (j.meta ? [j.meta] : []) : (Array.isArray(j.metas) ? j.metas : [])
      return list.filter(function (m) {
        if (!m || m.type !== type || !/^tt\d+$/.test(m.id || '')) return false
        if (imdb) return m.id === imdb
        return matchesTitle(m)
      })
    }).catch(function (error) {
      if (imdb) return null // Cinemeta may return an empty/non-JSON response for the wrong type.
      throw error
    })
  })).then(function (lists) {
    var matches = (lists[0] || []).concat(lists[1] || []).filter(function (m, i, all) {
      return all.findIndex(function (other) { return other.id === m.id && other.type === m.type }) === i
    })
    return { matches: matches, incomplete: !typed && (!lists[0] || !lists[1]) }
  })
  // A slow/unavailable metadata service must not leave the type filter loading forever.
  metadata[key] = new Promise(function (resolve) {
    var timer = setTimeout(function () { resolve(null) }, 10000)
    request.then(function (result) { clearTimeout(timer); resolve(result) }, function () { clearTimeout(timer); resolve(null) })
  })
  return metadata[key].then(pick)
}
function wikiPoster (name, wiki) {
  var t = titleOf(name)
  var ys = t.match(/\b(19\d\d|20\d\d)\b/g)
  var year = ys ? ys[ys.length - 1] : ''
  var url = 'https://' + wiki + '.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=3&gsrsearch=' + enc(t) +
    '&prop=pageimages%7Cdescription&piprop=thumbnail&pithumbsize=300&pilicense=any&format=json&origin=*'
  return fetch(url).then(function (r) { return r.json() }).then(function (j) {
    var pages = j.query && j.query.pages
    var list = pages ? Object.keys(pages).map(function (k) { return pages[k] }) : []
    list.sort(function (a, b) { return a.index - b.index })
    var src = null
    for (var i = 0; i < list.length && !src; i++) { // primera página que parezca película/serie y tenga imagen
      var d = (list[i].description || '').toLowerCase()
      if (list[i].thumbnail && (!d || /film|movie|series|television|\btv\b|cinematograf|pel[ií]cula|serie|anime|фильм|сериал/.test(d) || (year && d.indexOf(year) > -1))) src = list[i].thumbnail.source
    }
    return src
  })
}
function posterFor (it, wiki) {
  if (it.poster) return Promise.resolve(it.poster) // saved in a profile list
  var key = it.imdb || wiki + '|' + titleOf(it.title)
  if (posters[key] !== undefined) return Promise.resolve(posters[key])
  return metadataFor(it).then(function (meta) {
    var src = meta && meta.poster
    return src || wikiPoster(it.title, wiki).catch(function () { return null })
  }).then(function (src) {
    posters[key] = src
    return src
  })
}

// Entry saved in a profile list: the torrent plus its resolved poster, clean name, year, source and language.
function libraryItem (it, options) {
  return posterFor(it, options.wiki).then(function (poster) {
    var name = titleOf(it.title), year = name.match(/ ((?:19|20)\d\d)$/)
    var entry = Object.assign({ source: options.source, lang: options.lang }, it, { name: (year ? name.slice(0, -5) : name).slice(0, 300) || it.title.slice(0, 300) })
    if (year) entry.year = +year[1]
    if (poster && /^https:\/\//.test(poster)) entry.poster = poster
    return entry
  })
}

function searchTorrents (options) {
  var source = options.source, query = options.query, language = options.languages[options.lang]
  var q = query || (options.lang === 'vose' ? 'vose' : language ? language.query : '1080p')
  var fn = { rarbg: searchRarbg, ybt: searchYbt, csv: searchCsv }[source] || searchCustom
  var load = fn(source === 'rarbg' && options.lang !== 'vose' ? query : q, options)
  if (source === 'rarbg' && options.includeUnknown && language) {
    // Keep language discovery useful without losing releases whose subtitles are not indexed.
    var preferred = searchRarbg(query, Object.assign({}, options, { includeUnknown: false }))
    load = Promise.all([preferred.catch(function () { return null }), load.catch(function () { return null })]).then(function (groups) {
      if (!groups[0] && !groups[1]) throw new Error('No se pudo cargar la fuente.')
      var seen = new Set()
      return (groups[0] || []).concat(groups[1] || []).filter(function (item) {
        if (seen.has(item.id)) return false
        seen.add(item.id)
        return true
      })
    })
  }
  return load.then(function (items) {
    if (!options.includeUnknown) return items.filter(function (it) { return keep(it, options) }).slice(0, 250)
    var rows = items.filter(function (it) { return it.seeds >= options.minSeeds }).map(function (item) { return { item: item, state: evaluateSource(item, options).state } })
    return rows.filter(function (row) { return row.state === 'candidate' }).concat(rows.filter(function (row) { return row.state === 'unknown' })).slice(0, 250).map(function (row) { return row.item })
  })
}

// The saved list entry of a progress entry's torrent, else a minimal torrent item named after the file.
function progressItem (p, lists) {
  var saved = lists ? [].concat(lists.favorites, lists.downloaded, lists.wishlist) : []
  var file = p.path.split('/').pop()
  var item = saved.filter(function (it) { return it.id.toLowerCase() === p.id })[0] ||
    { id: p.id, title: file, description: '', magnet: magnetFor(p.id, file), seeds: 0 }
  return p.imdb && !item.imdb ? Object.assign({}, item, { imdb: p.imdb }) : item // SubDL subtitles and the next episode need it
}
function favoriteItems (titles, releases) {
  if (titles === null) return releases
  var seen = new Set()
  return titles.concat(releases).filter(function (item) {
    var id = /^tt\d{5,12}$/.test(item.id) ? item.id : item.imdb || item.id.toLowerCase()
    if (seen.has(id)) return false
    seen.add(id)
    return true
  }).sort(function (a, b) { return (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0) })
}

// Completed episodes suggest only a catalog successor; unavailable metadata keeps a manual way forward.
function continueItems (progress, lists, metadata) {
  var latest = {}
  return progress.filter(function (p) {
    var first = !latest[p.id]
    latest[p.id] = true
    return !p.finished || (first && parseReleaseName(p.path).episode > 0)
  }).map(function (p) {
    var item = progressItem(p, lists)
    var episode = parseReleaseName(p.path), series = seriesContext(item, p, metadata && metadata[item.imdb])
    var next = p.finished && series ? nextEpisode(series.videos, series.episode) : null
    if (p.finished && series && !next) return null
    return {
      progress: p,
      item: item,
      next: next,
      series: series,
      title: item.name || titleOf(item.title).replace(/ (19|20)\d\d$/, '') || item.title,
      episode: next ? 'Siguiente: T' + next.season + ' · E' + next.episode : episode.episode ? 'T' + episode.season + ' · E' + episode.episode : 'Película',
      remaining: next ? 'Sin empezar' : p.finished ? (item.imdb ? 'Ver episodios' : 'Ver archivos') : Math.max(1, Math.round((p.duration - p.position) / 60)) + ' min restantes'
    }
  }).filter(Boolean).slice(0, 6)
}

export { favoriteItems, continueItems, progressItem, fmtSize, magnetFor, keep, titleOf, metadataFor, posterFor, libraryItem, searchTorrents }
