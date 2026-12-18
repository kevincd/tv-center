import React, { useEffect, useState } from 'react'
import { api } from '../api.js'
import { remember } from '../cache.js'
import { catalogMatch, fmtSize } from '../catalog.js'
import { useDialogFocus } from '../dialog.js'
import { genreLabel, parseReleaseName, rankSources } from '../filters.js'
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

function SourceRow ({ row, recommended, title, onPlay, onSelect }) {
  var release = row.release, item = row.item
  var details = [release.codec, release.hdr, release.audio].filter(Boolean).join(' · ')
  var language = release.language || 'Idioma sin indicar'
  return <li className="source-row">
    {release.quality ? <Badge>{release.quality}</Badge> : <Badge className="muted">?</Badge>}
    <div className="source-info">
      <strong>{language + (item.size ? ' · ' + fmtSize(item.size).replace('.', ',') : '')}{recommended && <Badge className="recommended">Candidata</Badge>}</strong>
      <small className="source-evidence">Audio declarado: {(row.evaluation.audio || []).map(function (e) { return ({ Spanish: 'Español', English: 'Inglés', Russian: 'Ruso' }[e.language] || e.language) + (e.variant === 'Spain' ? ' (España)' : e.variant === 'Latin America' ? ' (Latinoamérica)' : '') + (e.forced ? ' (forzados)' : '') + (e.origin === 'metadata' ? ' [archivo]' : ' [nombre]') }).join(', ') || 'sin confirmar'} · Subtítulos declarados: {(row.evaluation.subtitles || []).map(function (e) { return ({ Spanish: 'Español', English: 'Inglés', Russian: 'Ruso' }[e.language] || e.language) + (e.variant === 'Spain' ? ' (España)' : e.variant === 'Latin America' ? ' (Latinoamérica)' : '') + (e.forced ? ' (forzados)' : '') + (e.origin === 'metadata' ? ' [archivo]' : ' [nombre]') }).join(', ') || 'sin confirmar'}</small>
      <small className="source-evidence">{row.evaluation.reasons.join(' · ')}</small>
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

export function TitleDrawer ({ item, lang, languages, quality, minSeeds, lists, busy, progress, files, onReleases, onPlay, onToggle, onSelect, onClose }) {
  var [items, setItems] = useState([]), [status, setStatus] = useState(''), [loading, setLoading] = useState(true), [attempt, setAttempt] = useState(0)
  var [meta, setMeta] = useState(null), [episode, setEpisode] = useState(item.episode || null), [showHidden, setShowHidden] = useState(false)
  var [season, setSeason] = useState(item.episode ? item.episode.season : 0), [message, setMessage] = useState('')
  var [detail, setDetail] = useState(item) // the API's stored data plus OMDb; list cards carry everything but `omdb`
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
      setSeason(function (current) { return current || ((value.videos || []).filter(function (v) { return v.season > 0 })[0] || {}).season || 0 })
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

  var ranked = rankSources(items, { lang: lang, languages: languages, quality: quality, minSeeds: minSeeds, type: item.type, files: files, season: episode && episode.season, episode: episode && episode.episode })
  var rows = showHidden ? ranked.shown.concat(ranked.hidden) : ranked.shown
  var best = ranked.shown[0]
  function saved (name) { return lists && lists[name].filter(function (entry) { return entry.imdb === item.id })[0] }
  var favorite = saved('favorites'), seen = saved('downloaded')
  var hashes = items.map(function (it) { return it.id }).concat(lists ? [].concat(lists.favorites, lists.downloaded, lists.wishlist).filter(function (entry) { return entry.imdb === item.id }).map(function (entry) { return entry.id.toLowerCase() }) : [])
  var watched = {} // "season:episode" → newest progress entry of this title's torrents
  progress.forEach(function (p) {
    var release = parseReleaseName(p.path)
    var key = release.season + ':' + release.episode
    if (release.episode && hashes.includes(p.id) && !watched[key]) watched[key] = p
  })
  var videos = meta && meta.type === 'series' ? (meta.videos || []).filter(function (v) { return v.season > 0 && v.episode > 0 }).sort(function (a, b) { return a.season - b.season || a.episode - b.episode }) : []
  var seasons = videos.map(function (v) { return v.season }).filter(function (s, i, all) { return all.indexOf(s) === i }).sort(function (a, b) { return a - b })
  var runtime = duration(meta && meta.runtime)
  var label = item.type === 'series' ? 'Serie' : 'Película'
  var genres = (detail.genres || (meta && meta.genres || []).map(genreLabel)).slice(0, 3).join(', ')
  var name = detail.titleEs || item.title, omdb = detail.omdb || {}
  function play (source) {
    setMessage('Preparando vídeo…')
    onPlay(source, episode).then(function () { setMessage('') }, function (error) { setMessage(error.message) })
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
            <svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.play}</svg>Reproducir candidata{episode ? ' · ' + episodeLabel(episode) : ''}
          </Button>
          <Button aria-pressed={!!favorite} disabled={!lists || busy || (!favorite && !best)} onClick={function () { toggle('favorites', favorite || best.item) }}>
            {favorite ? '✓ En mi lista' : '+ Mi lista'}
          </Button>
          <Button aria-pressed={!!seen} disabled={!lists || busy || (!seen && !best)} onClick={function () { toggle('downloaded', seen || best.item) }}>
            {seen ? '✓ Visto' : 'Marcar como visto'}
          </Button>
        </div>
        <p role="status" className="drawer-status">{message || (!lists ? 'Selecciona un usuario para guardar en tus listas.' : item.markingSeen ? 'Pulsa «Marcar como visto» para guardar la fuente candidata.' : '')}</p>
        {(detail.overview || (meta && meta.description)) && <p className="drawer-synopsis">{detail.overview || meta.description}</p>}
        <dl className="drawer-facts">
          {item.rating > 0 && <div><dt>Valoración</dt><dd>★ {item.rating.toFixed(1)}</dd></div>}
          {genres && <div><dt>Género</dt><dd>{genres}</dd></div>}
          {runtime && <div><dt>Duración</dt><dd>{runtime}</dd></div>}
          {omdb.rated && <div><dt>Clasificación</dt><dd>{omdb.rated}</dd></div>}
          {omdb.rottenTomatoes && <div><dt>Rotten Tomatoes</dt><dd>{omdb.rottenTomatoes}</dd></div>}
          {omdb.metacritic && <div><dt>Metacritic</dt><dd>{omdb.metacritic}</dd></div>}
          {omdb.director && <div><dt>Dirección</dt><dd>{omdb.director}</dd></div>}
          {omdb.actors && <div><dt>Reparto</dt><dd>{omdb.actors}</dd></div>}
          {omdb.awards && <div><dt>Premios</dt><dd lang="en">{omdb.awards}</dd></div>}
        </dl>
        {seasons.length > 0 && <div className="drawer-episodes">
          <label>Temporada <Select id="mseason" aria-label="Temporada" value={season} onChange={function (e) { setSeason(+e.target.value) }}>
            {seasons.map(function (s) { return <option key={s} value={s}>Temporada {s}</option> })}
          </Select></label>
          <ol>{videos.filter(function (v) { return v.season === season }).map(function (v) {
            var p = watched[v.season + ':' + v.episode], selected = episode && episode.season === v.season && episode.episode === v.episode
            var state = p ? (p.finished ? '✓ Visto' : Math.round(100 * p.position / p.duration) + ' %') : ''
            return <li key={v.id || v.season + ':' + v.episode}><Button variant="ghost" aria-pressed={!!selected} onClick={function () {
              setEpisode(selected ? null : { season: v.season, episode: v.episode })
              setShowHidden(false)
            }}><span>E{v.episode}</span> {v.name || v.title || 'Episodio ' + v.episode}{state && <small className={p.finished ? 'seen' : ''}>{state}</small>}</Button></li>
          })}</ol>
        </div>}
        <h3>Fuentes disponibles{episode ? ' · ' + episodeLabel(episode) : ''}</h3>
        <p className="drawer-subtitle">Candidatas por idioma declarado, calidad, episodio y seeds. Los nombres no prueban las pistas reales.</p>
        {!loading && !status && !best && <p>{item.type === 'series' && !episode ? 'Selecciona un episodio para buscar una fuente adecuada.' : 'No hay candidatas con estos filtros. Revisa las fuentes sin verificar, las fuentes con pocas seeds o selecciona «Cualquier idioma».'}</p>}
        {loading ? <ul className="sources" aria-busy="true">{[0, 1, 2].map(function (n) { return <li key={n} className="source-row skeleton" /> })}</ul>
          : status ? <div className="sources-state"><p role="alert">{status}</p><Button onClick={function () { setAttempt(attempt + 1) }}>Reintentar</Button></div>
          : !rows.length && !ranked.hidden.length ? <p className="sources-state">{episode ? 'No hay fuentes para ' + episodeLabel(episode) + '. Prueba con otro episodio o quita la selección.' : 'No hay candidatas para este título con estos filtros.'}</p>
          : <ul className="sources">{rows.map(function (row, i) {
            return <SourceRow key={row.item.id} row={row} recommended={i === 0 && row === best} title={name + (episode ? ' ' + episodeLabel(episode) : '')}
              onPlay={play} onSelect={function (item) { onSelect(item, episode) }} />
          })}</ul>}
        {!loading && !status && ranked.unknown.length > 0 && <details><summary>Revisar fuentes sin verificar ({ranked.unknown.length})</summary><ul className="sources">{ranked.unknown.map(function (row) { return <SourceRow key={row.item.id} row={row} title={name} onPlay={play} onSelect={function (item) { onSelect(item, episode) }} /> })}</ul></details>}
        {!loading && !status && !showHidden && ranked.hidden.length > 0 && <Button variant="ghost" onClick={function () { setShowHidden(true) }}>
          Mostrar {ranked.hidden.length} {ranked.hidden.length === 1 ? 'fuente' : 'fuentes'} con pocas seeds
        </Button>}
      </div>
    </div>
  </section>
}
