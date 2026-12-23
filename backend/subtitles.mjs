function fail(status, message) { throw Object.assign(new Error(message), { status: status }) }
function text(value, max) { return typeof value === 'string' && value.trim() && value.length <= max && !/[\x00-\x1f\x7f]/.test(value) }
var languages = ['es', 'en', 'fr', 'de', 'it']

// A malformed cue is skipped, never the whole file: real files carry empty cues, short milliseconds or trailing credits.
export function subtitleVtt(value) {
  var blocks = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/), cues = [], cue
  function time(value) {
    var match = value.match(/^(?:(\d{1,3}):)?([0-5]?\d):([0-5]?\d)[,.](\d{1,3})$/)
    return match && [(match[1] || '0').padStart(2, '0'), match[2].padStart(2, '0'), match[3].padStart(2, '0')].join(':') + '.' + match[4].padEnd(3, '0')
  }
  for (var block of blocks) {
    if (/^(WEBVTT(?:\s|$)|NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/.test(block)) continue
    var match = block.match(/^(?:[^\n]*\n)?\s*([\d:.,]+)\s+-->\s+([\d:.,]+)[^\n]*(?:\n([\s\S]*))?$/)
    if (match) {
      var start = time(match[1]), end = time(match[2])
      cue = start && end && end.padStart(13, '0') > start.padStart(13, '0') ? { time: start + ' --> ' + end, body: match[3] || '' } : null
      if (cue) cues.push(cue)
    } else if (cue && !block.includes('-->')) cue.body += '\n' + block // a blank line inside the cue
  }
  cues = cues.map(function (cue) {
    var body = cue.body.replace(/<[^>]*>/g, function (tag) {
      var safe = tag.match(/^<(\/?)(b|i|u)(?:\s[^>]*)?>$/i)
      return safe ? '<' + safe[1] + safe[2].toLowerCase() + '>' : ''
    }).split('\n').filter(function (line) { return line.trim() }).join('\n')
    return body && cue.time + '\n' + body
  }).filter(Boolean)
  if (!cues.length) fail(502, 'El subtítulo no es un archivo SRT o VTT válido.')
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n'
}

// Release words shared with the video; the source (disc or web) is what usually decides the timing.
function words(value) {
  return new Set(value.toLowerCase().replace(/blu-?ray|b[dr]-?rip/g, 'bluray').replace(/web-?(?:dl|rip)/g, 'web').match(/[a-z\d]+/g))
}
var extras = /commentary|making[ ._-]?of/i
function ranked(tracks, path) {
  var video = words(path)
  function score(track) { return [...words(track.name)].filter(function (word) { return video.has(word) }).length }
  return tracks.filter(function (track) { return !extras.test(track.name) || extras.test(path) }).sort(function (a, b) { return score(b) - score(a) })
}

// SubDL's raw unpacked files avoid ZIP extraction and selecting the wrong episode from a pack.
export function subtitles(options = {}) {
  var searches = new Map(), pending = new Map(), fetcher = options.fetcher || fetch, searching = 0
  async function upstream(url, json, lang) {
    var response = await fetcher(url, { headers: { 'X-API-Key': options.key }, redirect: 'error', signal: AbortSignal.timeout(10000) })
    if ([401, 403].includes(response.status)) fail(503, 'Revisa la clave de SubDL en el servidor.')
    if (response.status === 429) fail(429, 'SubDL ha alcanzado su límite. Inténtalo más tarde.')
    if (!response.ok) fail(502, 'SubDL no pudo completar la operación.')
    var reader = response.body.getReader(), chunks = [], size = 0
    while (true) {
      var part = await reader.read()
      if (part.done) break
      size += part.value.length
      if (size > 2097152) { await reader.cancel(); fail(502, 'El subtítulo o la respuesta es demasiado grande.') }
      chunks.push(part.value)
    }
    var buffer = await new Blob(chunks).arrayBuffer(), value
    if (json) return JSON.parse(new TextDecoder().decode(buffer))
    try { value = new TextDecoder('utf-8', { fatal: true }).decode(buffer) } catch (_) { value = new TextDecoder(lang === 'ru' ? 'windows-1251' : 'windows-1252').decode(buffer) }
    return subtitleVtt(value)
  }
  async function search(query) {
    var key = query.toString(), cached = searches.get(key)
    if (cached && cached.until > Date.now()) return cached.promise
    if (searching >= 8) fail(429, 'Hay varias búsquedas de subtítulos en curso. Inténtalo de nuevo.')
    searches.delete(key)
    if (searches.size >= 32) searches.delete(searches.keys().next().value)
    var entry = { until: Date.now() + 600000 }
    searching++
    entry.promise = upstream('https://api.subdl.com/api/v2/subtitles/search?' + key, true).then(function (data) {
      if (data.status !== true || !Array.isArray(data.subtitles) || !Array.isArray(data.results)) fail(502, 'SubDL devolvió una respuesta no válida.')
      if (!data.results.length) return []
      if (data.results[0].imdb_id !== query.get('imdb_id')) fail(502, 'SubDL encontró otro título. No se cargarán sus subtítulos.')
      if (['tv', 'series'].includes(data.results[0].type) && !query.has('season')) fail(400, 'No se reconoce la temporada y el episodio de este archivo.')
      var tracks = [], ids = new Set()
      for (var subtitle of data.subtitles.slice(0, 100)) {
        for (var file of (Array.isArray(subtitle.unpack_files) ? subtitle.unpack_files : []).slice(0, 100)) {
          if (!['srt', 'vtt'].includes(String(file.format).toLowerCase()) || String(file.language).toLowerCase() !== query.get('languages')) continue
          // Files inside a season pack often report season 0; the pack itself knows it.
          if (query.has('season') && ((+file.season || +subtitle.season) !== +query.get('season') || +file.episode !== +query.get('episode'))) continue
          var url
          try { url = new URL(file.url, 'https://dl.subdl.com') } catch (_) { continue }
          url.searchParams.delete('api_key') // SubDL appends the account key; it is already sent as a header
          if (url.origin !== 'https://dl.subdl.com' || url.username || url.password || url.search || url.hash || !/^\/subtitle\/[\w-]{1,100}\/[\w-]{1,100}$/.test(url.pathname)) continue
          var id = url.pathname.slice('/subtitle/'.length), name = file.release_name || file.name
          // Files of a pack are often named by episode title only; the pack names the release.
          if (subtitle.full_season && text(subtitle.release_name, 250) && text(name, 240)) name = subtitle.release_name + ' · ' + name
          if (ids.has(id) || !text(name, 500)) continue
          ids.add(id)
          tracks.push({ id: id, name: name, lang: query.get('languages'), url: url.href })
          if (tracks.length === 100) return tracks
        }
      }
      return tracks
    }).catch(function (error) { searches.delete(key); throw error }).finally(function () { searching-- })
    searches.set(key, entry)
    return entry.promise
  }
  function download(track) {
    if (!pending.has(track.id)) {
      if (pending.size >= 4) fail(429, 'Hay varias descargas de subtítulos en curso. Inténtalo de nuevo.')
      pending.set(track.id, (async function () {
        var value = await upstream(track.url, false, track.lang)
        if (options.write) await options.write(track.id, value)
        return value
      })().finally(function () { pending.delete(track.id) }))
    }
    return pending.get(track.id)
  }
  return async function (request) {
    if (request.method !== 'GET') fail(405, 'Método no permitido')
    var params = new URL(request.url).searchParams
    for (var key of params.keys()) if (!['imdb', 'file', 'lang', 'track', 'translated', 'at'].includes(key) || params.getAll(key).length !== 1) fail(400, 'Filtro de subtítulos no válido.')
    if (!/^tt\d{5,12}$/.test(params.get('imdb')) || !text(params.get('file'), 1000) || !languages.includes(params.get('lang'))) fail(400, 'Título, archivo o idioma no válido.')
    var selected = params.get('track')
    if (selected !== null && !/^[\w-]{1,100}\/[\w-]{1,100}$/.test(selected)) fail(400, 'Subtítulo no válido.')
    // A translated track is SubDL's English (1) or Russian (ru) file served in Spanish by options.translate
    var translated = params.has('translated'), from = params.get('translated') === 'ru' ? 'ru' : 'en', at = params.get('at') || '0'
    if ((translated || params.has('at')) && (!['1', 'ru'].includes(params.get('translated')) || params.get('lang') !== 'es' || selected === null || !/^\d{1,6}$/.test(at))) fail(400, 'Traducción no válida.')
    if (translated && !options.translate) fail(503, 'La traducción está pendiente de configurar en el servidor.')
    if (!options.key) fail(503, 'SubDL está pendiente de configurar en el servidor.')
    var query = new URLSearchParams({ imdb_id: params.get('imdb'), languages: translated ? from : params.get('lang'), unpack: '1', subs_per_page: '30' })
    var episode = params.get('file').split('/').pop().match(/(?:^|[^a-z\d])(?:S(\d{1,2})E(\d{1,3})|(\d{1,2})x(\d{1,3}))(?!\d)/i)
    if (episode) {
      if (/^(?:E\d|[-+](?:E|S\d+E)?\d)/i.test(params.get('file').split('/').pop().slice(episode.index + episode[0].length))) fail(400, 'No se admiten archivos con varios episodios para buscar subtítulos.')
      query.set('season', +(episode[1] || episode[3]))
      query.set('episode', +(episode[2] || episode[4]))
    }
    function within(lang) {
      var other = new URLSearchParams(query)
      other.set('languages', lang)
      return other
    }
    // The disk is read first: a file we already have does not need SubDL.
    async function load() {
      var saved = options.read && await options.read(selected)
      if (saved) return saved
      var track = (await search(query)).find(function (track) { return track.id === selected })
      if (!track) fail(404, 'El subtítulo ya no está disponible. Busca de nuevo.')
      return download(track)
    }
    try {
      if (selected === null) {
        var translate = params.get('lang') === 'es' && options.translate
        // Spanish first; translations stay available because a Spanish file may be for another release or variant.
        var [tracks, sources] = await Promise.all([search(query), translate ? search(within('en')).catch(function (error) { return error }) : []])
        if (sources instanceof Error) {
          if (!tracks.length) throw sources
          sources = []
        }
        if (translate && !tracks.length && !sources.length) sources = await search(within('ru'))
        return { tracks: ranked(tracks, params.get('file')).map(function (track) { return { id: track.id, name: track.name, lang: track.lang } })
          .concat(ranked(sources, params.get('file')).map(function (track) { return { id: track.id, name: track.name, lang: 'es', translated: true, from: track.lang } })) }
      }
      if (translated) return await options.translate(selected, +at, async function () {
        return { text: await load(), synopsis: await options.synopsis(params.get('imdb')), language: from === 'ru' ? 'ruso' : 'inglés' }
      })
      return { text: await load() }
    } catch (error) {
      if (error.status) throw error
      fail(502, 'No se pudieron cargar los subtítulos de SubDL. Inténtalo de nuevo.')
    }
  }
}
