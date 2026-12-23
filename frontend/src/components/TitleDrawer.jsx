import React, { useEffect, useState } from 'react'
import { api } from '../api.js'
import { remember } from '../cache.js'
import { catalogMatch, fmtSize } from '../catalog.js'
import { useDialogFocus } from '../dialog.js'
import { convertsAudio } from '../torrserver.js'
import { canPlay, seriesEpisodes, seriesStart, switchesAudio } from '../media.js'
import { audioOptions, bestSource, genreLabel, parseReleaseName, rankSources, sortSources, supply } from '../filters.js'
import { audioPlayable, videoPlayable, languageLabels, languageLevel, languageList, likelyOriginal } from '../releases.js'
import { Badge } from './Badge.jsx'
import { Button } from './Button.jsx'
import { icons } from './AppHeader.jsx'
import { Select } from './Select.jsx'

function duration (runtime) {
  var minutes = parseInt(runtime, 10)
  if (!(minutes > 0)) return ''
  return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '')
}
function health (seeds) { return seeds > 200 ? 'ok' : seeds >= 50 ? 'warn' : 'off' }
function episodeLabel (episode) { return 'T' + episode.season + ' · E' + episode.episode }

function SourceRow ({ row, title, onPlay, onSelect }) {
  var release = row.release, item = row.item
  var details = [release.codec, release.hdr, release.audio].filter(Boolean).join(' · ')
  var language = languageList(row.evaluation.audio) || (likelyOriginal(item) ? 'V.O. probable' : 'Idioma sin indicar')
  return <li className="source-row">
    {release.quality ? <Badge>{release.quality}</Badge> : <Badge className="muted">?</Badge>}
    <div className="source-info">
      <strong>{language + (item.size ? ' · ' + fmtSize(item.size).replace('.', ',') : '')}</strong>
      {row.evaluation.subtitles.length > 0 && <small>Subtítulos: {languageList(row.evaluation.subtitles)}</small>}
      {details && <small>{details}</small>}
      <small className={'health ' + health(item.seeds)}><span aria-hidden="true">●</span> {item.seeds} seeds</small>
    </div>
    <Button variant="icon" className="source-play" aria-label={'Reproducir ' + title + ' · ' + [release.quality, language, item.seeds + ' seeds'].filter(Boolean).join(' · ')}
      title={item.title} onClick={function () { onPlay(item) }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
    </Button>
    <Button variant="icon" className="source-more" aria-label={'Más opciones de ' + item.title} title="Descargar, copiar magnet o guardar esta fuente" onClick={function () { onSelect(item) }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></svg>
    </Button>
  </li>
}

// What the main button will play, in plain words: language evidence and low seeds.
function note (row, key, minSeeds, switchable) {
  var level = languageLevel(row.evaluation, key, switchable)
  return [key === 'all' ? '' : level === 5 ? (key === 'vose' ? 'subtítulos comprobados' : 'audio comprobado') : level === 3 ? 'otro audio, con subtítulos en este idioma' :
    level === 2 ? 'el audio elegido es una pista secundaria' : 'idioma según el nombre del archivo',
    supply(row, minSeeds) === 2 ? '' : row.item.seeds < minSeeds ? 'pocas seeds' : 'pocas seeds para su tamaño'].filter(Boolean).join(' · ')
}

export function TitleDrawer ({ item, lang, languages, quality, minSeeds, lists, favorite, favoritesReady, favoriteStatus, onRetryFavorites, busy, progress, files, server, onReleases, onPlay, onToggle, onSelect, onClose }) {
  var [items, setItems] = useState([]), [status, setStatus] = useState(''), [loading, setLoading] = useState(true), [attempt, setAttempt] = useState(0)
  var [meta, setMeta] = useState(null), [selected, setEpisode] = useState(item.episode || null)
  var [audio, setAudio] = useState(''), [picked, setPicked] = useState({ '4k': '4K', '1080p': '1080p', '720p': '720p' }[quality] || '')
  var [message, setMessage] = useState('')
  var [detail, setDetail] = useState(item) // the API's stored data plus OMDb; list cards carry everything but `omdb`
  var [converts, setConverts] = useState(false) // the server's HLS makes any audio playable here
  useEffect(function () { convertsAudio(server).then(setConverts) }, [server])
  useDialogFocus('#mclose', '.card, #q')
  useEffect(function () {
    var root = document.documentElement, previous = root.style.overflow
    root.style.overflow = 'hidden' // page scroll stays put behind the drawer
    return function () { root.style.overflow = previous }
  }, [])
  useEffect(function () {
    var active = true
    api('/api/media/' + encodeURIComponent(item.id)).then(function (data) { if (active) setDetail(Object.assign({}, item, data.item)) }).catch(function () {})
    return function () { active = false }
  }, [item.id])
  useEffect(function () {
    var active = true
    catalogMatch(item, true).then(function (value) {
      if (!active || !value) return
      setMeta(value)
    })
    return function () { active = false }
  }, [item.id])
  useEffect(function () {
    var active = true
    setLoading(true)
    setStatus('')
    remember('sources|' + item.id, function () { return api('/api/media/' + encodeURIComponent(item.id) + '/torrents') }).then(function (data) {
      if (!active) return
      onReleases(item.id, data.items)
      setItems(data.items)
    }).catch(function (error) {
      if (active) setStatus(error.message)
    }).then(function () { if (active) setLoading(false) })
    return function () { active = false }
  }, [item.id, attempt])

  var savedReleases = lists ? [].concat(lists.favorites, lists.downloaded, lists.wishlist).filter(function (entry) { return entry.imdb === item.id }) : []
  var known = new Set(items.map(function (it) { return it.id.toLowerCase() }))
  var available = items.concat(savedReleases.filter(function (entry) {
    var hash = entry.id.toLowerCase()
    if (known.has(hash)) return false
    known.add(hash)
    return true
  }))
  var hashes = available.map(function (it) { return it.id.toLowerCase() })
  var titleProgress = progress.filter(function (p) { return hashes.includes(p.id) })
  var videos = seriesEpisodes(meta && meta.type === 'series' ? meta.videos : [])
  var suggested = seriesStart(videos, titleProgress), episode = selected || suggested || videos[0] || null
  var season = episode ? episode.season : 0
  var watched = {} // "season:episode" → newest progress entry of this title's torrents
  titleProgress.forEach(function (p) {
    var release = parseReleaseName(p.path), key = release.season + ':' + release.episode
    if (release.episode && !watched[key]) watched[key] = p
  })
  // Grouped like a streaming platform: one audio option per language, the app picks the torrent.
  // Sources this device cannot decode are left out: video always, audio unless the server's HLS converts it.
  var switches = switchesAudio(), switchable = converts || switches
  var playable = available.filter(function (it) { return videoPlayable(it, canPlay) && (converts || audioPlayable(it, canPlay, switches)) }), unplayable = available.length - playable.length
  var rows = rankSources(playable, { lang: 'all', canPlay: switches && !converts ? canPlay : null, languages: languages, quality: '', minSeeds: minSeeds, type: item.type, files: files, season: episode && episode.season, episode: episode && episode.episode }).rows
  var options = audioOptions(rows), key = audio || lang
  var option = options.filter(function (o) { return o.key === key })[0]
  var qualities = option ? option.qualities : rows.map(function (row) { return row.release.quality }).filter(function (q, i, all) { return q && all.indexOf(q) === i })
  var chosen = qualities.indexOf(picked) >= 0 ? picked : ''
  var best = bestSource(rows, key, chosen, minSeeds, switchable)
  var episodeProgress = episode && watched[episode.season + ':' + episode.episode]
  if (episodeProgress && !episodeProgress.finished) {
    best = bestSource(rows.filter(function (row) { return row.item.id.toLowerCase() === episodeProgress.id }), key, chosen, minSeeds, switchable) || best
  }
  var action = 'Reproducir'
  if (episode && !selected) {
    action = !suggested ? 'Volver a empezar' : titleProgress.length ? 'Continuar' : 'Empezar'
    if (episodeProgress && !episodeProgress.finished && best && best.item.id.toLowerCase() !== episodeProgress.id) action = 'Reproducir'
  }
  var listed = sortSources(rows, key, minSeeds, switchable)
  function saved (name) { return lists && lists[name].filter(function (entry) { return entry.imdb === item.id })[0] }
  var seen = saved('downloaded')
  var seasons = videos.map(function (v) { return v.season }).filter(function (s, i, all) { return all.indexOf(s) === i }).sort(function (a, b) { return a - b })
  var runtime = duration(meta && meta.runtime)
  var label = item.type === 'series' ? 'Serie' : 'Película'
  var genres = (detail.genres || (meta && meta.genres || []).map(genreLabel)).slice(0, 3).join(', ')
  var name = detail.titleEs || item.title, omdb = detail.omdb || {}
  function play (source) {
    setMessage('Preparando vídeo…')
    onPlay(source, episode, key, item.type === 'series' && episode && videos.length ? {
      item: item, videos: videos, episode: episode, lang: key, quality: chosen
    } : null).then(function () { setMessage('') }, function (error) { setMessage(error.message) })
  }
  function toggle (name, entry) {
    setMessage('Guardando…')
    onToggle(name, entry).then(function () { setMessage('') }).catch(function (error) { setMessage(error.message) }) // the toast confirms it
  }
  return <section id="mdlg" className="open drawer-backdrop" role="dialog" aria-modal="true" aria-label={name}
    onClick={function (e) { if (e.target === e.currentTarget) onClose() }}>
    <div className="drawer">
      <div className="drawer-hero" style={{ backgroundImage: 'url("' + (detail.backdrop || (meta && meta.background) || item.poster || '') + '")' }}>
        <Button id="mclose" variant="icon" aria-label="Cerrar ficha" onClick={onClose}>×</Button>
        <div>
          <small>{[label, item.year, runtime].filter(Boolean).join(' · ')}</small>
          <h2>{name}</h2>
          {name !== item.title && <small lang="en">{item.title}</small>}
        </div>
      </div>
      <div className="drawer-body">
        <div className="drawer-actions">
          <Button variant="primary" className="drawer-play" disabled={!best} onClick={function () { play(best.item) }}>
            <svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.play}</svg>{action}{episode ? ' · ' + episodeLabel(episode) : ''}
          </Button>
          <Button id="mfavorite" aria-pressed={!!favorite} disabled={!lists || busy || !favoritesReady} onClick={function () { toggle('favorites', detail) }}>
            {favorite ? '✓ En mi lista' : '+ Mi lista'}
          </Button>
          <Button aria-pressed={!!seen} disabled={!lists || busy || (!seen && !best)} onClick={function () { toggle('downloaded', seen || best.item) }}>
            {seen ? '✓ Visto' : 'Marcar como visto'}
          </Button>
        </div>
        {(best || options.length > 0) && <div className="drawer-choice">
          <p>{best ? [key === 'all' ? 'Cualquier idioma' : languageLabels[key] || key, best.release.quality].filter(Boolean).join(' · ') + (note(best, key, minSeeds, switchable) ? ' (' + note(best, key, minSeeds, switchable) + ')' : '')
            : 'No hay fuentes con audio ni subtítulos en ' + (languageLabels[key] || key) + '. Elige otro idioma.'}</p>
          <label>Audio <Select id="maudio" aria-label="Audio" value={key} onChange={function (e) { setAudio(e.target.value) }}>
            <option value="all">Cualquier idioma</option>
            {!option && key !== 'all' && <option value={key} disabled>{languageLabels[key] || key}</option>}
            {options.map(function (o) { return <option key={o.key} value={o.key}>{o.label + (o.verified ? ' ✓' : '')}</option> })}
          </Select></label>
          <label>Calidad <Select id="mquality" aria-label="Calidad" value={chosen} onChange={function (e) { setPicked(e.target.value) }}>
            <option value="">Automática</option>
            {qualities.map(function (q) { return <option key={q} value={q}>{q}</option> })}
          </Select></label>
        </div>}
        <p role="status" className="drawer-status">{message || favoriteStatus || (!lists ? 'Selecciona un usuario para guardar en tus listas.' : item.markingSeen ? 'Pulsa «Marcar como visto» para guardar la fuente elegida.' : '')}</p>
        {favoriteStatus && lists && <Button disabled={busy} onClick={onRetryFavorites}>Reintentar Mi lista</Button>}
        {(detail.overview || (meta && meta.description)) && <p className="drawer-synopsis">{detail.overview || meta.description}</p>}
        <p className="drawer-meta">
          {item.rating > 0 && <strong>★ {item.rating.toFixed(1)}</strong>}
          {genres && <span>{genres}</span>}
        </p>
        <details className="drawer-info">
          <summary>Información del título</summary>
          <dl className="drawer-facts">
            {omdb.rated && <div><dt>Clasificación</dt><dd>{omdb.rated}</dd></div>}
            {omdb.rottenTomatoes && <div><dt>Rotten Tomatoes</dt><dd>{omdb.rottenTomatoes}</dd></div>}
            {omdb.metacritic && <div><dt>Metacritic</dt><dd>{omdb.metacritic}</dd></div>}
            {omdb.director && <div><dt>Dirección</dt><dd>{omdb.director}</dd></div>}
            {omdb.actors && <div><dt>Reparto</dt><dd>{omdb.actors}</dd></div>}
            {omdb.awards && <div><dt>Premios</dt><dd lang="en">{omdb.awards}</dd></div>}
            {options.length > 0 && <div><dt>Audio disponible</dt><dd>{options.map(function (o) { return o.label + (o.verified ? ' ✓' : '') }).join(', ')}</dd></div>}
          </dl>
        </details>
        {seasons.length > 0 && <div className="drawer-episodes">
          <h3>Episodios</h3>
          <label>Temporada <Select id="mseason" aria-label="Temporada" value={season} onChange={function (e) {
            setEpisode(videos.filter(function (v) { return v.season === +e.target.value })[0] || null)
          }}>
            {seasons.map(function (s) { return <option key={s} value={s}>Temporada {s}</option> })}
          </Select></label>
          <ol>{videos.filter(function (v) { return v.season === season }).map(function (v) {
            var p = watched[v.season + ':' + v.episode], selected = episode && episode.season === v.season && episode.episode === v.episode
            var state = p ? (p.finished ? '✓ Visto' : Math.round(100 * p.position / p.duration) + ' %') : ''
            return <li key={v.id || v.season + ':' + v.episode}><Button variant="ghost" aria-pressed={!!selected} onClick={function () {
              setEpisode(v)
            }}><span className="episode-number">E{v.episode}</span><span className="episode-name">{v.name || v.title || 'Episodio ' + v.episode}</span>{state && <small className={p.finished ? 'seen' : ''}>{state}</small>}</Button></li>
          })}</ol>
        </div>}
        {!loading && !status && !best && item.type === 'series' && !episode && <p>Selecciona un episodio para buscar una fuente adecuada.</p>}
        {loading ? <ul className="sources" aria-busy="true">{[0, 1, 2].map(function (n) { return <li key={n} className="source-row skeleton" /> })}</ul>
          : status ? <div className="sources-state"><p role="alert">{status}</p><Button onClick={function () { setAttempt(attempt + 1) }}>Reintentar</Button></div>
          : !rows.length ? <p className="sources-state">{episode ? 'No hay fuentes para ' + episodeLabel(episode) + '. Prueba con otro episodio o quita la selección.' : unplayable ? 'No hay fuentes que este dispositivo pueda reproducir.' : 'No hay fuentes para este título.'}</p>
          : <details><summary>Ver todas las fuentes{episode ? ' · ' + episodeLabel(episode) : ''} ({rows.length})</summary><ul className="sources">{listed.map(function (row) {
            return <SourceRow key={row.item.id} row={row} title={name + (episode ? ' ' + episodeLabel(episode) : '')}
              onPlay={play} onSelect={function (item) { onSelect(item, episode) }} />
          })}</ul></details>}
        {!loading && !status && unplayable > 0 && <p className="drawer-status">{unplayable === 1 ? '1 fuente oculta' : unplayable + ' fuentes ocultas'}: formato no compatible con este dispositivo.</p>}
      </div>
    </div>
  </section>
}
