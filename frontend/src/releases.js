// Quality, language, codec, HDR, audio and episode from a release name (the API sends only the name).
export function parseReleaseName (name) {
  var raw = String(name || ''), s = ' ' + raw.toLowerCase().replace(/[._[\]()+,]+/g, ' ') + ' '
  function has (re) { return re.test(s) }
  var quality = has(/\b(2160p|4k|uhd)\b/) ? '4K' : has(/\b1080[pi]\b/) ? '1080p' : has(/\b720p\b/) ? '720p' : has(/\b(480p|576p|dvdrip|xvid)\b/) ? 'SD' : ''
  var evidence = languageEvidence(name, 'name', false), declared = evidence.audio.concat(evidence.subtitles)
  var language = declared.some(function (entry) { return entry.variant === 'Spain' }) ? 'Castellano' :
    declared.some(function (entry) { return entry.variant === 'Latin America' }) ? 'Latino' : evidence.vose ? 'VOSE' :
    declared.some(function (entry) { return entry.language === 'Spanish' }) ? 'Español' : has(/\bmulti\b/) ? 'Multi' : has(/\bdual\b/) ? 'Dual' :
    declared.some(function (entry) { return entry.language === 'English' }) ? 'Inglés' : declared.some(function (entry) { return entry.language === 'Russian' }) ? 'Ruso' : ''
  var codec = has(/\b(x265|h 265|h265|hevc)\b/) ? 'HEVC' : has(/\b(x264|h 264|h264|avc)\b/) ? 'H.264' : has(/\bav1\b/) ? 'AV1' : has(/\bxvid\b/) ? 'XviD' : ''
  var hdr = has(/\b(dolby vision|dovi|dv)\b/) ? 'DV' : has(/\bhdr10\s?plus\b|hdr10\+/) || /hdr10\+/i.test(raw) ? 'HDR10+' : has(/\bhdr10\b/) ? 'HDR10' : has(/\bhdr\b/) ? 'HDR' : ''
  var format = has(/\b(eac3|ddp\d?|dd\+)/) || /dd\+/i.test(raw) ? 'EAC3' : has(/\btruehd\b/) ? 'TrueHD' : has(/\bdts/) ? 'DTS' :
    has(/\b(ac3|dd\d?)\b/) ? 'AC3' : has(/\baac/) ? 'AAC' : has(/\bopus\b/) ? 'Opus' : ''
  var channels = raw.match(/(?:^|[^\d])([257])[ .]([01])(?![\d])/)
  var audio = format && channels ? format + ' ' + channels[1] + '.' + channels[2] : format
  var episode = raw.match(/\bS(\d{1,2})[ .]?E(\d{1,3})\b/i) || raw.match(/\b(\d{1,2})x(\d{2,3})\b/)
  var range = /\bS\d{1,2}\s?-\s?S?\d{1,2}\b|\b(?:seasons?|temporadas?)[ ._]?\d{1,2}\s?-\s?\d{1,2}\b/i.test(raw) // multi-season pack
  var season = episode || range ? null : raw.match(/\bS(\d{1,2})\b|\b(?:season|temporada)[ ._]?(\d{1,2})\b/i)
  return { quality: quality, language: language, codec: codec, hdr: hdr, audio: audio,
    season: episode ? +episode[1] : season ? +(season[1] || season[2]) : 0, episode: episode ? +episode[2] : 0 }
}

// Names declare languages; neither names nor file metadata verify container tracks.
export function languageEvidence (name, origin, subtitle) {
  var raw = String(name || '').split('/').pop().replace(/\.(mkv|mp4|avi|m4v|webm|mov|ts|m2ts|mpg|mpeg|ogv|srt|ass|ssa|vtt)$/i, '')
  var text = raw.toLowerCase().replace(/[._\[\]()+,\-]+/g, ' ')
  var boundary = text.match(/\b(?:19\d{2}|20\d{2}|s\d{1,2}\s?e\d{1,3}|\d{1,2}x\d{2,3})\b/i)
  if (boundary) text = text.slice(boundary.index + boundary[0].length)
  // shortcut: trailing language words can be title text without a year/episode; replace with track metadata when available.
  else {
    var quality = text.match(/\b(?:2160p|1080[pi]|720p|480p|576p)\b/)
    var suffix = quality ? text.slice(quality.index + quality[0].length) : ''
    if (quality) text = text.slice(0, quality.index)
    var tags = text.match(/(?:^|\s)((?:(?:castellano|castilian|spain|españa|latino|latina|latam|spanish|spa|esp|español|espanol|es|english|inglés|ingles|eng|en|russian|ruso|rus|ru|multi|dual|vose|subs?|subtitles?|subtitulos|subtítulos|audio|dubbed|forced|sdh|cc)\s*)+)$/i)
    text = (tags ? tags[1] : '') + ' ' + suffix
  }
  var audio = [], subtitles = [], vose = /\bvose\b/.test(text)
  var marker = /\b(castellano|castilian|spain|españa|latino|latina|latam|spanish|spa|esp|español|espanol|es|english|inglés|ingles|eng|en|russian|ruso|rus|ru)\b/g
  var match
  while ((match = marker.exec(text))) {
    var token = match[1]
    var language = /^(english|inglés|ingles|eng|en)$/.test(token) ? 'English' : /^(russian|ruso|rus|ru)$/.test(token) ? 'Russian' : 'Spanish'
    var variant = /^(castellano|castilian|spain|españa)$/.test(token) ? 'Spain' : /^(latino|latina|latam)$/.test(token) ? 'Latin America' : ''
    if (language === 'Spanish' && !variant && /\b(castellano|castilian|spain|españa|latino|latina|latam)\b/.test(text)) continue
    var before = text.slice(0, match.index), after = text.slice(marker.lastIndex)
    var roles = before.match(/\b(?:subs?|subtitles?|subtitulos|subtítulos|audio|dubbed)\b/g) || []
    var prefixSubs = roles.length && /^(subs?|subtitles?|subtitulos|subtítulos)$/.test(roles[roles.length - 1])
    var nextRole = after.match(/^\s+(subs?|subtitles?|subtitulos|subtítulos)\b/)
    var suffixSubs = nextRole && !new RegExp(marker.source).test(after.slice(nextRole[0].length))
    var evidence = { language: language, variant: variant, origin: origin, name: String(name) }
    if (subtitle || prefixSubs || suffixSubs) {
      if (/\bforced\b/.test(text)) evidence.forced = true
      subtitles.push(evidence)
    }
    else audio.push(evidence)
  }
  if (vose) subtitles.push({ language: 'Spanish', variant: '', origin: origin, name: String(name), forced: /\bforced\b/.test(text) })
  return { audio: audio, subtitles: subtitles, vose: vose }
}

function associatedSubtitle (path, videos, episode) {
  var release = parseReleaseName(path)
  if (episode && (release.season !== episode.season || release.episode !== episode.episode)) return false
  if (!episode && (videos.length !== 1 || release.episode)) return false
  var sub = path.replace(/\.[^.]+$/, '').toLowerCase()
  return videos.some(function (video) {
    var parsed = parseReleaseName(video.path)
    if (episode && (parsed.season !== episode.season || parsed.episode !== episode.episode)) return false
    var stem = video.path.replace(/\.[^.]+$/, '').toLowerCase()
    if (sub === stem) return true
    if (sub.indexOf(stem) !== 0) return false
    // Only language/track labels may follow the complete video stem.
    return /^(?:[ ._-]+(?:eng|en|english|spa|esp|es|spanish|castellano|castilian|spain|latino|latam|rus|ru|russian|forced|sdh|cc|subs?))+$/i.test(sub.slice(stem.length))
  })
}

export function evaluateSource (item, options) {
  options = options || {}
  var evidence = languageEvidence(item.title, 'name', false)
  var files = options.files || []
  var videos = files.filter(function (file) { return /\.(mkv|mp4|avi|m4v|webm|mov|ts|m2ts|mpg|mpeg|ogv)$/i.test(file.path) })
  files.forEach(function (file) {
    var subtitle = /\.(srt|ass|ssa|vtt)$/i.test(file.path)
    var release = parseReleaseName(file.path)
    var relevant = subtitle ? associatedSubtitle(file.path, videos, options.episode) :
      videos.indexOf(file) >= 0 && (options.episode ? release.season === options.episode.season && release.episode === options.episode.episode : videos.length === 1)
    if (!relevant) return
    var found = languageEvidence(file.path, 'metadata', subtitle)
    evidence.audio = evidence.audio.concat(found.audio)
    evidence.subtitles = evidence.subtitles.concat(found.subtitles)
  })
  var lang = options.lang || 'all', all = evidence.audio.concat(evidence.subtitles)
  var matching = all.filter(function (entry) { return !entry.forced && entry.language === lang && (lang !== 'Spanish' || entry.variant === 'Spain') })
  var state = 'unknown', reason = 'No hay evidencia suficiente del idioma seleccionado.'
  if (lang === 'all') { state = 'candidate'; reason = 'Cualquier idioma; las pistas internas no están comprobadas.' }
  else if (lang === 'vose' && evidence.vose && evidence.subtitles.some(function (entry) { return entry.language === 'Spanish' && !entry.forced })) { state = 'candidate'; reason = 'VOSE declarado en el nombre; variante española sin confirmar.' }
  else if (matching.length) { state = 'candidate'; reason = 'Idioma declarado en ' + (matching.some(function (entry) { return entry.origin === 'metadata' }) ? 'archivos encontrados' : 'el nombre') + '; pistas internas sin comprobar.' }
  else if (lang === 'Spanish' && all.some(function (entry) { return entry.language === 'Spanish' && !entry.variant })) reason = 'Variante española sin confirmar.'
  else if (lang === 'Spanish' && all.some(function (entry) { return entry.language === 'Spanish' && entry.variant === 'Latin America' })) { state = 'incompatible'; reason = 'Solo se declara la variante latinoamericana.' }
  else if (evidence.subtitles.some(function (entry) { return entry.language === lang && entry.forced })) reason = 'Los subtítulos forzados no acreditan una traducción completa.'
  else if (all.length) reason = 'Se declaran otros idiomas; no se puede descartar que existan pistas adicionales.'
  var declaredEpisode = parseReleaseName(item.title)
  if (state === 'candidate' && options.episode && !(declaredEpisode.season === options.episode.season && declaredEpisode.episode === options.episode.episode) &&
    !videos.some(function (file) { var parsed = parseReleaseName(file.path); return parsed.season === options.episode.season && parsed.episode === options.episode.episode })) {
    state = 'unknown'
    reason = 'La asociación al episodio seleccionado está sin confirmar.'
  }
  if (state === 'candidate' && (options.type || item.type) === 'series' && !options.episode) {
    state = 'unknown'
    reason = 'Selecciona un episodio para evaluar esta fuente.'
  }
  return { state: state, reasons: [reason], audio: evidence.audio, subtitles: evidence.subtitles }
}
