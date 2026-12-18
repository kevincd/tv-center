import { keep, catalogMatch } from './catalog.js'
import { parseReleaseName, evaluateSource } from './releases.js'
export { parseReleaseName, evaluateSource } from './releases.js'

var genreNames = {
  action: 'Acción', adventure: 'Aventura', animation: 'Animación', biography: 'Biografía', comedy: 'Comedia',
  crime: 'Crimen', documentary: 'Documental', drama: 'Drama', family: 'Familiar', fantasy: 'Fantasía',
  history: 'Historia', horror: 'Terror', music: 'Música', musical: 'Musical', mystery: 'Misterio',
  romance: 'Romance', 'sci-fi': 'Ciencia ficción', short: 'Cortometraje', sport: 'Deporte',
  thriller: 'Suspense', war: 'Bélico', western: 'Oeste', 'reality-tv': 'Telerrealidad',
  'game-show': 'Concurso', 'talk-show': 'Entrevistas', news: 'Noticias', 'film-noir': 'Cine negro'
}

// Spanish TMDB genre names from /api/media → the `genero=` keys above (several TMDB TV genres combine two).
var apiGenres = {
  'Acción y aventura': ['action', 'adventure'], 'Ciencia ficción y fantasía': ['sci-fi', 'fantasy'], 'Bélica': ['war'],
  'Bélica y política': ['war'], Familia: ['family'], Infantil: ['family'], Western: ['western'], Reality: ['reality-tv']
}
Object.keys(genreNames).forEach(function (key) { apiGenres[genreNames[key]] = [key] })

export function readFilters (href) {
  var params = new URL(href).searchParams
  var genre = params.get('genero'), lang = params.get('idioma')
  return {
    type: params.get('tipo') === 'serie' ? 'series' : params.get('tipo') === 'pelicula' ? 'movie' : 'all',
    genre: Object.keys(genreNames).includes(genre) ? genre : '',
    lang: /^[A-Za-z-]{1,40}$/.test(lang || '') ? lang : '',
    quality: ['4k', '1080p', '720p'].includes(params.get('calidad')) ? params.get('calidad') : '',
    order: ['year', 'title', 'rating'].includes(params.get('orden')) ? params.get('orden') : '',
    query: (params.get('q') || '').trim().slice(0, 200)
  }
}

export function filterUrl (href, filters) {
  var url = new URL(href)
  var values = { tipo: { movie: 'pelicula', series: 'serie' }[filters.type], genero: filters.genre,
    idioma: filters.lang, calidad: filters.quality, orden: filters.order, q: filters.query }
  Object.keys(values).forEach(function (key) {
    if (values[key]) url.searchParams.set(key, values[key])
    else url.searchParams.delete(key)
  })
  return url.href
}

export function catalogMetadata (items, imdb) {
  return Promise.all(items.map(function (item) {
    if (Array.isArray(item.genres)) { // stored by the catalog API: no Cinemeta lookup
      var keys = [].concat.apply([], item.genres.map(function (name) { return apiGenres[name] || [] }))
      return { item: item, genres: keys, rating: item.rating || 0, year: item.year || 0 }
    }
    return catalogMatch(item, imdb).then(function (meta) {
      var genres = (meta && Array.isArray(meta.genres) ? meta.genres : []).map(function (name) { return String(name).toLowerCase() })
      return { item: item, genres: genres, rating: item.rating || +(meta && meta.imdbRating) || 0,
        year: item.year || parseInt(meta && meta.releaseInfo, 10) || 0 }
    })
  }))
}

export function catalogPage (items, metadata, filters, imdb) {
  var genres = {}, rows = metadata || items.map(function (item) { return { item: item, genres: [], rating: item.rating, year: item.year } })
  rows.forEach(function (row) {
    row.genres.forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(genreNames, key)) genres[key] = genreNames[key]
    })
  })
  if (filters.genre) genres[filters.genre] = genreNames[filters.genre]
  var order = filters.order // default: source order (popularity for the IMDb catalog)
  var visible = rows.filter(function (row) {
    return (!filters.genre || row.genres.includes(filters.genre)) && (imdb || matchesQuality(row.item, filters.quality))
  })
  if (order === 'title') visible.sort(function (a, b) { return (a.item.titleEs || a.item.title).localeCompare(b.item.titleEs || b.item.title, 'es') })
  else if (order) visible.sort(function (a, b) { return (b[order] || 0) - (a[order] || 0) })
  return { genres: genres, items: visible.map(function (row) { return row.item }) }
}

function matchesQuality (item, quality) {
  if (!quality) return true
  var tags = item.title.toLowerCase().split(/[^a-z0-9]+/)
  return tags.includes(quality) || (quality === '4k' && (tags.includes('2160p') || tags.includes('uhd')))
}

export function filterReleases (items, lang, languages, quality) {
  return items.filter(function (item) {
    return keep(item, { lang: lang, languages: languages, minSeeds: 0 }) && matchesQuality(item, quality)
  })
}

export function releaseBadges (items) {
  if (items.length !== 1) return {} // Aggregate tags can describe different releases.
  var quality = '', language = ''
  items.forEach(function (item) {
    if (matchesQuality(item, '4k')) quality = '4K'
    else if (quality !== '4K' && matchesQuality(item, '1080p')) quality = '1080p'
    else if (!quality && matchesQuality(item, '720p')) quality = '720p'
    var declared = parseReleaseName(item.title).language
    if (declared === 'VOSE') language = 'VOSE'
    else if (declared === 'Castellano' || declared === 'Español') language = 'ES'
  })
  return { quality: quality, language: language }
}

// Drawer sources: preferred language/quality first, then seeds; low-seed releases are hidden.
// An episode keeps its own releases, season packs and releases without season information.
export function rankSources (items, options) {
  var rows = items.map(function (item, index) {
    var release = parseReleaseName(item.title)
    var evaluation = evaluateSource(item, { lang: options.lang, type: options.type, files: options.files && options.files[item.id], episode: options.season ? { season: options.season, episode: options.episode } : null })
    return { item: item, release: release, evaluation: evaluation, index: index,
      evidence: evaluation.audio.concat(evaluation.subtitles).filter(function (entry) { return entry.origin === 'metadata' && (options.lang === 'all' || entry.language === options.lang)
        && (options.lang !== 'Spanish' || entry.variant === 'Spain') }).length,
      exact: options.season && release.season === options.season && release.episode === options.episode ? 1 : 0 }
  }).filter(function (row) {
    return matchesQuality(row.item, options.quality) && (!options.season ||
      ((!row.release.season || row.release.season === options.season) && (!row.release.episode || row.release.episode === options.episode)))
  }).sort(function (a, b) { return b.exact - a.exact || b.evidence - a.evidence || b.item.seeds - a.item.seeds || a.index - b.index })
  return {
    shown: rows.filter(function (row) { return row.evaluation.state === 'candidate' && row.item.seeds >= options.minSeeds }),
    hidden: rows.filter(function (row) { return row.evaluation.state === 'candidate' && row.item.seeds < options.minSeeds }),
    unknown: rows.filter(function (row) { return row.evaluation.state === 'unknown' }),
    incompatible: rows.filter(function (row) { return row.evaluation.state === 'incompatible' })
  }
}

export function genreLabel (name) { return genreNames[String(name).toLowerCase()] || String(name) }
