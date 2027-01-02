// Recorded in a cinema or copied from its print: such names also say "1080p".
var cinema = /\b((hd|hq)?cam(rip)?|(hd)?ts(rip)?|telesync|(hd)?tc(rip)?|telecine|pre ?dvd(rip)?)\b/
// Dubbing marks, including languages `languageEvidence` does not know; a lone "D" or "P" is a Russian mark.
var dubbed = /\b(dub\w*|\w{2}dub|doblad[oa]|dual|multi\w*|md|[dp]|ita\w*|ukr\w*|hin|hindi|tam|tamil|tel|telugu|fre|fra|french|truefrench|vf[fq]?|ger|german|pol|polish|por|pt|lat|tur|jpn|kor|chi)\b|[а-яё]/

// A release name after its year ("Cam (2018) 1080p" is a title, not a recording); the whole name without one.
function tail (text) { return text.replace(/^.*?\b(19|20)\d{2}\b/, '') }

// One untagged probed track and no other language in the name: most likely the original audio. A guess, never evidence.
export function likelyOriginal (item) {
  var tracks = item.probe && item.probe.audio || []
  return tracks.length === 1 && !tracks[0].lang && !dubbed.test(tail(String(item.title).toLowerCase().replace(/[._[\]()+,-]+/g, ' ')))
}

// Quality, language, codec, HDR, audio and episode from a release name (the API sends only the name).
export function parseReleaseName (name) {
  var raw = String(name || ''), s = ' ' + raw.toLowerCase().replace(/[._[\]()+,]+/g, ' ') + ' '
  function has (re) { return re.test(s) }
  var quality = has(/\b(2160p|4k|uhd)\b/) ? '4K' : has(/\b1080[pi]\b/) ? '1080p' : has(/\b720p\b/) ? '720p' : has(/\b(480p|576p|dvdrip|xvid)\b/) ? 'SD' : ''
  if (cinema.test(tail(s))) quality = 'Cine'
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

// How well a companion subtitle listed by TorrServer serves Spanish: 2 = Spanish, 1 = Latin American, 0 = another language or forced.
// Read from its name: TorrServer only recognises Russian, English and Japanese (`und` otherwise).
export function spanishSubtitle (track) {
  if (/forced|forzad/i.test(track.name)) return 0
  var found = languageEvidence(track.name, 'metadata', true).subtitles.filter(function (e) { return e.language === 'Spanish' })[0]
  return found ? found.variant === 'Latin America' ? 1 : 2 : /^(es|spa)\b/.test(track.lang) ? 2 : 0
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

// Codes of probed tracks (ISO 639-2, TorrServer /ffp) and device tracks (the TV mixes in ISO 639-1) → the names used by name evidence.
var codes = { spa: 'Spanish', eng: 'English', rus: 'Russian', fre: 'French', fra: 'French', ger: 'German', deu: 'German',
  ita: 'Italian', por: 'Portuguese', jpn: 'Japanese', kor: 'Korean', chi: 'Chinese', zho: 'Chinese', hin: 'Hindi',
  cat: 'Catalan', pol: 'Polish', ukr: 'Ukrainian', tur: 'Turkish', ara: 'Arabic', dut: 'Dutch', nld: 'Dutch',
  es: 'Spanish', en: 'English', ru: 'Russian', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', ja: 'Japanese',
  ko: 'Korean', zh: 'Chinese', hi: 'Hindi', ca: 'Catalan', pl: 'Polish', uk: 'Ukrainian', tr: 'Turkish', ar: 'Arabic', nl: 'Dutch' }
export var languageLabels = { Spanish: 'Español', Latino: 'Español (Latinoamérica)', vose: 'VOSE (subtítulos en español)',
  English: 'Inglés', Russian: 'Ruso', French: 'Francés', German: 'Alemán', Italian: 'Italiano', Portuguese: 'Portugués',
  Japanese: 'Japonés', Korean: 'Coreano', Chinese: 'Chino', Hindi: 'Hindi', Catalan: 'Catalán', Polish: 'Polaco',
  Ukrainian: 'Ucraniano', Turkish: 'Turco', Arabic: 'Árabe', Dutch: 'Neerlandés' }

// "Español ✓, Inglés": each language once, ✓ when a probed track proves it; forced subtitles are left out.
export function languageList (entries) {
  var index = {}, out = []
  entries.forEach(function (e) {
    if (e.forced) return
    var key = e.language === 'Spanish' && e.variant === 'Latin America' ? 'Latino' : e.language
    if (!(key in index)) { index[key] = out.length; out.push({ label: languageLabels[key] || key, verified: false }) }
    if (e.origin === 'track') out[index[key]].verified = true
  })
  return out.map(function (o) { return o.label + (o.verified ? ' ✓' : '') }).join(', ')
}

// A probed track; Spanish variants only from the track title ("Castellano", "ES" / "Latin American", "LA").
function trackEntry (track, primary) {
  var language = track && track.lang ? codes[track.lang] || track.lang : null, title = String(track && track.title || '')
  var variant = language !== 'Spanish' ? '' : /latin|latam|\bla\b|\blat\b/i.test(title) ? 'Latin America' :
    /castellano|castilian|spain|españa|espana|european|\bes\b/i.test(title) ? 'Spain' : ''
  return { language: language, variant: variant, origin: 'track', name: title, primary: primary, forced: !!(track && track.forced) || /forced|forzad/i.test(title) }
}

// 3 = the first audio track (plays by default) is the language; 2 = declared by the name or a file path;
// 1 = only a secondary audio track has it (the player cannot switch tracks yet); 0 = no evidence.
// `key`: a language name, 'Latino' (Latin American Spanish) or 'vose' (Spanish subtitles). 'Spanish' groups Spain and unknown variant.
export function languageTier (evaluation, key) {
  if (key === 'all') return 2
  if (key === 'vose') {
    var spanishSubs = function (e) { return e.language === 'Spanish' && !e.forced }
    return evaluation.subtitles.some(function (e) { return e.origin === 'track' && spanishSubs(e) }) ? 3 :
      evaluation.vose && evaluation.subtitles.some(spanishSubs) ? 2 : 0
  }
  var fits = matcher(key)
  var declared = evaluation.audio.some(function (e) { return e.origin !== 'track' && fits(e) }), tracks = evaluation.tracks
  if (!tracks.length) return declared ? 2 : 0
  if (fits(tracks[0])) return 3
  if (!tracks[0].language) return declared ? 2 : tracks.some(fits) ? 1 : 0 // an untagged first track may be the declared one
  return tracks.some(fits) || (declared && tracks.some(function (t) { return !t.language })) ? 1 : 0
}

// How well a source serves the audio `key`: 5 = a probed track has it and plays (first track, or `switchable`: the player starts
// on any track), 4 = declared by the name, 3 = other audio with subtitles in it, 2 = a secondary track that may not start,
// 1 = unknown language, 0 = another language.
export function languageLevel (evaluation, key, switchable) {
  var tier = languageTier(evaluation, key), subtitles = key === 'Latino' ? 'Spanish' : key
  if (key === 'all' || tier === 3 || (switchable && verifiedLanguage(evaluation, key))) return 5
  if (tier === 2) return 4
  if (evaluation.subtitles.some(function (e) { return e.language === subtitles && !e.forced })) return 3
  if (tier === 1) return 2
  return !evaluation.audio.length || evaluation.tracks.some(function (t) { return !t.language }) ? 1 : 0
}

function matcher (key) {
  var latin = key === 'Latino', language = latin ? 'Spanish' : key
  return function (e) { return e.language === language && !e.forced && (language !== 'Spanish' || (latin ? e.variant === 'Latin America' : e.variant !== 'Latin America')) }
}

// ffprobe codec of the default audio track → a type for canPlayType; codecs not listed are never judged.
var audioTypes = { aac: 'audio/mp4; codecs="mp4a.40.2"', ac3: 'audio/mp4; codecs="ac-3"', eac3: 'audio/mp4; codecs="ec-3"',
  dts: 'audio/mp4; codecs="dtsc"', truehd: 'audio/mp4; codecs="mlpa"', mp3: 'audio/mpeg', opus: 'audio/mp4; codecs="opus"', flac: 'audio/mp4; codecs="flac"' }

// The default (first) audio track's codec: the probe's, else DTS/TrueHD declared by the release name, else ''.
export function mainAudio (item) {
  var first = item.probe && item.probe.audio && item.probe.audio[0]
  if (first && first.codec) return String(first.codec).toLowerCase()
  return /truehd/i.test(item.title) ? 'truehd' : /\bdts/i.test(item.title) ? 'dts' : ''
}

function decodes (track, canPlay) {
  var type = audioTypes[String(track && track.codec || '').toLowerCase()]
  return !type || canPlay(type) !== ''
}

// False only when the device answers canPlayType('') for the default audio track: the player would fail to start.
// `switchable` (the player can start on another track): only when it says so for every probed track.
export function audioPlayable (item, canPlay, switchable) {
  var probed = item.probe && item.probe.audio || []
  if (switchable && probed.length) return probed.some(function (track) { return decodes(track, canPlay) })
  var type = audioTypes[mainAudio(item)]
  return !type || canPlay(type) !== ''
}

// Video codec declared by the release name (not probed; the server's HLS never converts video). 10-bit/HDR HEVC is Main10.
export function videoPlayable (item, canPlay) {
  var release = parseReleaseName(item.title)
  var type = release.codec === 'HEVC' ? 'video/mp4; codecs="' + (release.hdr || /10.?bit/i.test(item.title) ? 'hvc1.2.4.L150.90' : 'hvc1.1.6.L120.90') + '"' :
    release.codec === 'AV1' ? 'video/mp4; codecs="av01.0.08M.08"' : ''
  return !type || canPlay(type) !== ''
}

// 0-based index of the first probed audio track in the chosen language, else of the first one.
// `canPlay`: skip the tracks this device cannot decode (direct playback; the HLS converts them all).
export function audioTrack (item, key, canPlay) {
  var tracks = evaluateSource(item, { canPlay: canPlay }).tracks
  var track = key && key !== 'all' && tracks.filter(matcher(key))[0] || tracks[0]
  return track ? track.index : 0
}

// Position in the device's `audioTracks` of the probed track `index`, or -1. The Q70A leaves out the tracks it cannot decode:
// by position when the counts match (all tracks, or only the decodable ones), else the first in its language.
export function deviceTrack (list, probed, index, canPlay) {
  if (list.length === probed.length) return index
  var kept = probed.filter(function (track) { return decodes(track, canPlay) })
  if (list.length === kept.length) return kept.indexOf(probed[index])
  function name (code) { return codes[code] || code }
  for (var i = 0; i < list.length; i++) if (probed[index].lang && name(list[i].language) === name(probed[index].lang)) return i
  return -1
}

// Position of a remembered audio choice: the same device position when its language still matches, else the first in its language.
export function savedTrack (list, audio, canPlay) {
  var same = list[audio.device]
  return same && (codes[same.language] || same.language || '') === (codes[audio.lang] || audio.lang || '') ? audio.device : deviceTrack(list, [audio], 0, canPlay)
}

// A probed audio track proves the language (as first or secondary track).
export function verifiedLanguage (evaluation, key) {
  return key === 'vose' ? languageTier(evaluation, key) === 3 : evaluation.tracks.some(matcher(key))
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
  var probe = item.probe || {}
  var tracks = (probe.audio || []).map(function (track, i) { return Object.assign(trackEntry(track, i === 0), { index: i, decodes: !options.canPlay || decodes(track, options.canPlay) }) })
    .filter(function (track) { return track.decodes }) // a language the device cannot play is not offered
  var spanish = tracks.filter(function (t) { return t.language === 'Spanish' })
  var named = evidence.audio.filter(function (e) { return e.language === 'Spanish' && e.variant }).map(function (e) { return e.variant })
  // shortcut: one untitled Spanish track takes the name's only variant; packs with mixed variants keep it unknown.
  if (spanish.length === 1 && !spanish[0].variant && named.length && named.every(function (v) { return v === named[0] })) spanish[0].variant = named[0]
  var evaluation = { audio: evidence.audio.concat(tracks.filter(function (t) { return t.language })), tracks: tracks, vose: evidence.vose,
    subtitles: evidence.subtitles.concat((probe.subs || []).map(function (track) { return trackEntry(track, false) }).filter(function (t) { return t.language })) }
  var lang = options.lang || 'all', tier = languageTier(evaluation, lang)
  // Subtitles in the selected language also satisfy it; Spanish subtitles need explicit Spain (VOSE has its own key).
  var subtitles = lang !== 'vose' && evaluation.subtitles.some(function (e) { return !e.forced && e.language === lang && (lang !== 'Spanish' || e.variant === 'Spain') })
  var state = tier || subtitles ? 'candidate' : 'unknown'
  var reason = lang === 'all' ? 'Cualquier idioma.' : tier === 3 ? 'Idioma comprobado en el audio.' : tier === 2 ? 'Idioma según el nombre del archivo.' :
    tier === 1 ? 'El idioma elegido es una pista de audio secundaria.' : subtitles ? 'Idioma disponible en subtítulos.' : 'No consta el idioma elegido.'
  if (state === 'unknown' && lang === 'Spanish' && evaluation.audio.some(function (e) { return e.language === 'Spanish' && e.variant === 'Latin America' })) { state = 'incompatible'; reason = 'Solo se declara la variante latinoamericana.' }
  else if (state === 'unknown' && lang !== 'vose' && tracks.length && tracks.every(function (t) { return t.language })) { state = 'incompatible'; reason = 'Las pistas de audio comprobadas no incluyen el idioma elegido.' }
  else if (state === 'unknown' && evaluation.subtitles.some(function (e) { return e.language === lang && e.forced })) reason = 'Los subtítulos forzados no acreditan una traducción completa.'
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
  evaluation.state = state
  evaluation.tier = state === 'candidate' ? tier : 0
  evaluation.reasons = [reason]
  return evaluation
}
