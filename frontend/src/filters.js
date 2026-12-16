import { keep, catalogMatch } from './catalog.js'

var genreNames = {
  action: 'Acción', adventure: 'Aventura', animation: 'Animación', biography: 'Biografía', comedy: 'Comedia',
  crime: 'Crimen', documentary: 'Documental', drama: 'Drama', family: 'Familiar', fantasy: 'Fantasía',
  history: 'Historia', horror: 'Terror', music: 'Música', musical: 'Musical', mystery: 'Misterio',
  romance: 'Romance', 'sci-fi': 'Ciencia ficción', short: 'Cortometraje', sport: 'Deporte',
  thriller: 'Suspense', war: 'Bélico', western: 'Oeste', 'reality-tv': 'Telerrealidad',
  'game-show': 'Concurso', 'talk-show': 'Entrevistas', news: 'Noticias', 'film-noir': 'Cine negro'
}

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
  var order = filters.order || (imdb ? 'rating' : '')
  var visible = rows.filter(function (row) {
    return (!filters.genre || row.genres.includes(filters.genre)) && (imdb || matchesQuality(row.item, filters.quality))
  })
  if (order === 'title') visible.sort(function (a, b) { return a.item.title.localeCompare(b.item.title, 'es') })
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
  var quality = '', language = ''
  items.forEach(function (item) {
    if (matchesQuality(item, '4k')) quality = '4K'
    else if (quality !== '4K' && matchesQuality(item, '1080p')) quality = '1080p'
    else if (!quality && matchesQuality(item, '720p')) quality = '720p'
    var title = item.title.replace(/_/g, ' ')
    if (/\bvose\b/i.test(title)) language = 'VOSE'
    else if (!language && /\b(castellano|espa[nñ]ol|spanish|esp|spa|es)\b/i.test(title)) language = 'ES'
  })
  return { quality: quality, language: language }
}
