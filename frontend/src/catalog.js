var posters = {}, enc = encodeURIComponent

function fmtSize (n) {
  var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return (i ? n.toFixed(1) : n) + ' ' + u[i]
}
function magnetFor (hash, name) {
  var trs = ['udp://tracker.opentrackr.org:1337/announce', 'udp://open.demonii.com:1337/announce', 'udp://tracker.openbittorrent.com:6969/announce']
  return 'magnet:?xt=urn:btih:' + hash + '&dn=' + enc(name) + trs.map(function (t) { return '&tr=' + enc(t) }).join('')
}
function getJSON (url) { return fetch(url).then(function (r) { return r.json() }) }

// Fuentes de datos: normalizan a { id, title, description, magnet, seeds, imdb? }
function searchRarbg (q, options) {
  var lang = options.lang, minSeeds = options.minSeeds // CORS abierto; filtra idioma y seeds en el servidor
  var qs = 'category=' + (options.category || 'movies,tv') + '&sort=seeders&limit=50&q=' + enc(q)
  if (lang !== 'all') qs += '&language=' + { es: 'Spanish', en: 'English', ru: 'Russian' }[lang]
  if (minSeeds) qs += '&min_seeders=' + minSeeds
  return getJSON('https://therarbg.to/api/v1/search/?' + qs).catch(function (error) {
    if (!options.proxy) throw error
    return getJSON(options.proxy + '?' + qs) // algunos DNS (operadoras en España) bloquean therarbg.to; el Worker sí lo resuelve
  }).then(function (d) {
    return (d.results || []).map(function (t) {
      var s = t.seeders || 0
      return { id: t.infoHash, title: t.name, description: fmtSize(t.size || 0) + ' · ' + s + ' seeds', magnet: t.magnet, seeds: s, imdb: t.imdb }
    })
  })
}
function searchYbt (q) { // CORS abierto; sin filtro de idioma en el servidor
  var u = 'https://yourbittorrent.com/api/search.json?sort=seeds&limit=50&q=' + enc(q)
  return getJSON(u).then(function (d) {
    return (d.results || []).map(function (t) {
      var s = t.seeds || 0
      return { id: t.infohash, title: t.name, description: fmtSize(t.size_bytes || 0) + ' · ' + s + ' seeds', magnet: t.magnet, seeds: s }
    })
  })
}
function searchCsv (q) { // CORS abierto; sin filtro de idioma en el servidor
  var u = 'https://torrents-csv.com/service/search?size=48&q=' + enc(q)
  return getJSON(u).then(function (d) {
    return (d.torrents || []).map(function (t) {
      var s = t.seeders || 0
      return { id: t.infohash, title: t.name, description: fmtSize(t.size_bytes || 0) + ' · ' + s + ' seeds', magnet: magnetFor(t.infohash, t.name), seeds: s }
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
  return getJSON(s.url.split('{q}').join(enc(q))).then(function (d) {
    var list = s.results ? field(d, s.results) : d
    return (Array.isArray(list) ? list : []).map(function (t) {
      var hash = String(field(t, s.hash) || '').toLowerCase(), name = field(t, s.title)
      var seeds = Math.max(0, Math.floor(+field(t, s.seeds) || 0)), size = s.size ? +field(t, s.size) || 0 : 0
      if (!/^[a-f0-9]{40}$/.test(hash) || typeof name !== 'string' || !name.trim()) return null
      return { id: hash, title: name, description: (size ? fmtSize(size) + ' · ' : '') + seeds + ' seeds', magnet: magnetFor(hash, name), seeds: seeds }
    }).filter(Boolean)
  })
}

// Idioma por marcas en el nombre (The RarBg ya filtró en el servidor).
var ES = /\b(castellano|spain|espa[nñ]a)\b/i // español de España explícito
var ESANY = /\b(espa[nñ]ol|spanish|esp|spa|vose)\b/i
var LAT = /\b(latino|latina)\b/i
var EN = /\b(english|ingl[eé]s|ingles|eng)\b/i
var RU = /\b(rus|russian)\b|[А-Яа-яЁё]/i // ruso: marca o título en cirílico
function keep (it, options) {
  var source = options.source, lang = options.lang, minSeeds = options.minSeeds
  if (it.seeds < minSeeds) return false
  if (lang === 'all') return true
  if (lang === 'en') return EN.test(it.title)
  if (lang === 'ru') return source === 'rarbg' || RU.test(it.title) // RarBg ya filtró idioma en el servidor
  if (source === 'rarbg') return !LAT.test(it.title) // RarBg ya filtró idioma en el servidor
  return ES.test(it.title) || (ESANY.test(it.title) && !LAT.test(it.title))
}

// Del nombre de un torrent saca "Título año": corta en la primera etiqueta de calidad/códec y quita el prefijo de la web.
var JUNK = /^(?:2160p|1080p|720p|576p|480p|4k|uhd|bluray|blu-ray|brrip|bdrip|remux|bdremux|webrip|web-dl|webdl|hdrip|dvdrip|dvd|hdtv|hdcam|cam|ts|x264|x265|h264|h265|hevc|avc|av1|10bit|8bit|aac5|ac35|eac35|aac|ac3|eac3|ddp5|dd5|dts|truehd|hdma|atmos|proper|repack|extended|uncut|unrated|remastered|multi|dual|subbed|dubbed|latino|castellano|espanol|spanish|english|vose|hdr|sdr|dv|imax|complete|season|temporada|cap|s\d{2}e\d{2}.*|s\d{2}|e\d{2}|\d{1,2}x\d{2,3})$/i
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
// Temporada y episodio desde el nombre: S01E02, 1x02, Cap.102 o pack de temporada (episode 0).
function episodeOf (name) {
  var m = /\bS(\d{1,2})[ ._-]?E(\d{1,3})\b/i.exec(name) || /\b(\d{1,2})x(\d{2,3})\b/.exec(name) || /\bCap[ ._]*(\d{1,2})(\d{2})\b/i.exec(name)
  if (m) return { season: +m[1], episode: +m[2] }
  m = /\b(?:S|Season[ ._]*|Temporada[ ._]*)(\d{1,2})\b/i.exec(name)
  return m ? { season: +m[1], episode: 0 } : null
}
// Agrupa torrents por serie (título limpio); descarta los que no tienen temporada/episodio reconocible.
function groupSeries (items) {
  var shows = {}, list = []
  items.forEach(function (it) {
    var ep = episodeOf(it.title), title = titleOf(it.title).replace(/\s-(?=\s|$)/g, '').trim()
    if (!ep || !title) return
    var key = title.toLowerCase()
    if (!shows[key]) list.push(shows[key] = { id: 'show:' + key, title: title, imdb: it.imdb, episodes: [] })
    shows[key].episodes.push({ season: ep.season, episode: ep.episode, item: it })
  })
  list.forEach(function (show) {
    show.episodes.sort(function (a, b) { return a.season - b.season || a.episode - b.episode || b.item.seeds - a.item.seeds })
  })
  return list
}
// Carátula: Cinemeta (imágenes de TMDB, sin clave) y, si no hay, Wikipedia. Solo se guarda la URL en memoria.
var CM = 'https://v3-cinemeta.strem.io/'
function cinemetaPoster (it) {
  var t = titleOf(it.title)
  var year = (t.match(/\b(19\d\d|20\d\d)\b/g) || []).pop() || ''
  var pick = function (j) {
    if (j.meta) return j.meta.poster || null
    var ok = (j.metas || []).filter(function (m) { return m.poster })
    var m = ok.filter(function (x) { return year && x.releaseInfo === year })[0] || ok[0]
    return m ? m.poster : null
  }
  var urls = it.imdb
    ? ['meta/movie/' + it.imdb + '.json', 'meta/series/' + it.imdb + '.json']
    : ['catalog/movie/top/search=' + enc(t) + '.json', 'catalog/series/top/search=' + enc(t) + '.json']
  return urls.reduce(function (p, u) {
    return p.then(function (src) {
      if (src) return src
      return getJSON(CM + u).then(pick).catch(function () { return null })
    })
  }, Promise.resolve(null))
}
function wikiPoster (name, lang) {
  var t = titleOf(name)
  var wiki = lang === 'es' || lang === 'ru' ? lang : 'en'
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
function posterFor (it, lang) {
  var key = it.imdb || (lang === 'es' || lang === 'ru' ? lang : 'en') + '|' + titleOf(it.title)
  if (posters[key] !== undefined) return Promise.resolve(posters[key])
  return cinemetaPoster(it).catch(function () { return null }).then(function (src) {
    return src || wikiPoster(it.title, lang).catch(function () { return null })
  }).then(function (src) {
    posters[key] = src
    return src
  })
}

function searchTorrents (options) {
  var source = options.source, lang = options.lang, query = options.query
  var q = query || { en: 'english', es: 'castellano', ru: 'rus' }[lang] || '1080p'
  var fn = { rarbg: searchRarbg, ybt: searchYbt, csv: searchCsv }[source] || searchCustom
  return fn(source === 'rarbg' ? query : q, options).then(function (items) {
    return items.filter(function (it) { return keep(it, options) }).slice(0, 48)
  })
}

export { fmtSize, magnetFor, keep, titleOf, episodeOf, groupSeries, posterFor, searchTorrents }
