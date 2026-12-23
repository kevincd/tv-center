function fail(status, message) { throw Object.assign(new Error(message), { status: status }) }
function text(value, max) { return typeof value === 'string' && value.trim() && value.length <= max && !/[\x00-\x1f\x7f]/.test(value) }
var languages = ['es', 'en', 'fr', 'de', 'it']

export function subtitleVtt(value) {
  var blocks = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/), cues = []
  function time(value) {
    var match = value.match(/^(?:(\d{2,3}):)?([0-5]\d):([0-5]\d)[,.](\d{3})$/)
    if (!match) fail(502, 'El subtítulo contiene tiempos no válidos.')
    return (+match[1] || 0) * 3600000 + +match[2] * 60000 + +match[3] * 1000 + +match[4]
  }
  for (var block of blocks) {
    if (/^(WEBVTT(?:\s|$)|NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/.test(block)) continue
    var match = block.match(/^(?:[^\n]*\n)?([\d:.,]+)\s+-->\s+([\d:.,]+)[^\n]*\n([\s\S]+)$/)
    if (!match || time(match[2]) <= time(match[1])) fail(502, 'El subtítulo no es un archivo SRT o VTT válido.')
    var body = match[3].replace(/<[^>]*>/g, function (tag) {
      var safe = tag.match(/^<(\/?)(b|i|u)(?:\s[^>]*)?>$/i)
      return safe ? '<' + safe[1] + safe[2].toLowerCase() + '>' : ''
    })
    cues.push(match[1].replace(',', '.') + ' --> ' + match[2].replace(',', '.') + '\n' + body)
  }
  if (!cues.length) fail(502, 'El subtítulo no contiene texto.')
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n'
}

// SubDL's raw unpacked files avoid ZIP extraction and selecting the wrong episode from a pack.
export function subtitles(options = {}) {
  var searches = new Map(), pending = new Map(), fetcher = options.fetcher || fetch, searching = 0
  async function upstream(url, json) {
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
    try { value = new TextDecoder('utf-8', { fatal: true }).decode(buffer) } catch (_) { value = new TextDecoder('windows-1252').decode(buffer) }
    return subtitleVtt(value)
  }
  async function search(query) {
    var key = query.toString(), cached = searches.get(key)
    if (cached && cached.until > Date.now()) return cached.promise
    if (searching >= 4) fail(429, 'Hay varias búsquedas de subtítulos en curso. Inténtalo de nuevo.')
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
          if (query.has('season') && (+file.season !== +query.get('season') || +file.episode !== +query.get('episode'))) continue
          var url
          try { url = new URL(file.url, 'https://dl.subdl.com') } catch (_) { continue }
          url.searchParams.delete('api_key') // SubDL appends the account key; it is already sent as a header
          if (url.origin !== 'https://dl.subdl.com' || url.username || url.password || url.search || url.hash || !/^\/subtitle\/[\w-]{1,100}\/[\w-]{1,100}$/.test(url.pathname)) continue
          var id = url.pathname.slice('/subtitle/'.length), name = file.release_name || file.name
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
        var saved = options.read && await options.read(track.id)
        if (saved) return saved
        var value = await upstream(track.url, false)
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
    // A translated track is SubDL's English file served in Spanish by options.translate
    var translated = params.has('translated'), at = params.get('at') || '0'
    if ((translated || params.has('at')) && (params.get('translated') !== '1' || params.get('lang') !== 'es' || selected === null || !/^\d{1,6}$/.test(at))) fail(400, 'Traducción no válida.')
    if (translated && !options.translate) fail(503, 'La traducción está pendiente de configurar en el servidor.')
    if (!options.key) fail(503, 'SubDL está pendiente de configurar en el servidor.')
    var query = new URLSearchParams({ imdb_id: params.get('imdb'), languages: translated ? 'en' : params.get('lang'), unpack: '1' })
    var episode = params.get('file').split('/').pop().match(/(?:^|[^a-z\d])(?:S(\d{1,2})E(\d{1,3})|(\d{1,2})x(\d{1,3}))(?!\d)/i)
    if (episode) {
      if (/^(?:E\d|[-+](?:E|S\d+E)?\d)/i.test(params.get('file').split('/').pop().slice(episode.index + episode[0].length))) fail(400, 'No se admiten archivos con varios episodios para buscar subtítulos.')
      query.set('season', +(episode[1] || episode[3]))
      query.set('episode', +(episode[2] || episode[4]))
    }
    try {
      var tracks = await search(query)
      if (selected === null) {
        if (tracks.length || params.get('lang') !== 'es' || !options.translate) return { tracks: tracks.map(function (track) { return { id: track.id, name: track.name, lang: track.lang } }) }
        query.set('languages', 'en')
        return { tracks: (await search(query)).map(function (track) { return { id: track.id, name: track.name, lang: 'es', translated: true } }) }
      }
      var track = tracks.find(function (track) { return track.id === selected })
      if (!track) fail(404, 'El subtítulo ya no está disponible. Busca de nuevo.')
      if (translated) return await options.translate(selected, +at, async function () {
        return { text: await download(track), synopsis: await options.synopsis(params.get('imdb')) }
      })
      return { text: await download(track) }
    } catch (error) {
      if (error.status) throw error
      fail(502, 'No se pudieron cargar los subtítulos de SubDL. Inténtalo de nuevo.')
    }
  }
}
