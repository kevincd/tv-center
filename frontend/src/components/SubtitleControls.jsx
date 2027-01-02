import React, { useEffect, useRef, useState } from 'react'
import { Button } from './Button.jsx'
import { icons } from './AppHeader.jsx'
import { Select } from './Select.jsx'
import { torrRequest } from '../torrserver.js'
import { api, apiBase } from '../api.js'
import { spanishSubtitle } from '../releases.js'

// Moves the loaded cues to `seconds` from the file's own timing. Copied first: changing a cue reorders the live list.
function shiftCues (element, seconds) {
  var delta = seconds - (element.shifted || 0)
  if (!delta || element.readyState !== 2) return // not loaded yet: onload applies it
  Array.from(element.track.cues).forEach(function (cue) {
    cue.startTime += delta
    cue.endTime += delta
  })
  element.shifted = seconds
}

// saved: { subtitle, subtitleLang, offset } of the last playback, selected again once its list is loaded; onChoose(change) remembers a choice.
// start: resume position, for translations asked before the video has seeked to it.
export function SubtitleControls ({ source, title, videoRef, saved, start, onChoose }) {
  var [tracks, setTracks] = useState(null), [selected, setSelected] = useState('')
  var [status, setStatus] = useState('Buscando subtítulos…'), [refresh, setRefresh] = useState(0)
  var [language, setLanguage] = useState(saved && saved.subtitleLang || 'es'), [external, setExternal] = useState([]), [searching, setSearching] = useState(false)
  var [searchStatus, setSearchStatus] = useState(''), searchRequest = useRef(0), [failed, setFailed] = useState(false)
  var [offset, setOffset] = useState(0), offsetRef = useRef(0) // seconds; positive shows the subtitle later
  var restore = useRef(saved && saved.subtitle ? saved : null), startOffset = useRef(0)
  function sync (seconds) {
    offsetRef.current = seconds
    setOffset(seconds)
    var element = videoRef.current.querySelector('track')
    if (element) shiftCues(element, seconds)
  }
  // Spanish inside the torrent is made for this video: nothing else is searched, downloaded or translated unless it fails to load.
  var own = language === 'es' && !failed && (tracks || []).some(spanishSubtitle)
  var imdb = title && title.imdb, file = title && title.path
  var query = '/api/subtitles?imdb=' + encodeURIComponent(imdb || '') + '&file=' + encodeURIComponent(file || '') + '&lang=' + language
  useEffect(function () {
    searchRequest.current++
    setExternal([])
    setSearching(false)
    setSearchStatus('')
    if (selected.indexOf('subdl:') === 0) { setSelected(''); setStatus('') }
    return function () { searchRequest.current++ }
  }, [imdb, file, language])
  function select (list, id) { // the remembered subtitle, unless the viewer already chose another
    var want = restore.current
    restore.current = null
    if (!want || !list.some(function (track) { return id(track) === want.subtitle })) return
    startOffset.current = want.offset || 0
    setSelected(want.subtitle)
  }
  useEffect(function () {
    if (!tracks || !restore.current) return
    if (restore.current.subtitle.indexOf('subdl:')) select(tracks, function (track) { return String(track.index) })
    else if (apiBase && imdb && file) search()
  }, [tracks, imdb, file])
  function search () {
    var version = ++searchRequest.current
    setSearching(true)
    setSearchStatus('Buscando en SubDL…')
    api(query).then(function (data) {
      if (version !== searchRequest.current) return
      var list = Array.isArray(data.tracks) ? data.tracks.filter(function (track) {
        return track && /^[\w-]{1,100}\/[\w-]{1,100}$/.test(track.id) && typeof track.name === 'string' && track.name.length <= 500 && track.lang === language
      }) : []
      setExternal(list)
      setSelected(function (current) { return current.indexOf('subdl:') === 0 && !list.some(function (track) { return 'subdl:' + track.id === current }) ? '' : current })
      setSearchStatus(list.length && list[0].translated ? 'SubDL no tiene subtítulos en español. Elige uno en ' + (list[0].from === 'ru' ? 'ruso' : 'inglés') + ' para traducirlo; comprueba la sincronización.' : list.length ? 'SubDL · Coincidencias por título y versión; comprueba la sincronización.' : 'No hay subtítulos SRT o VTT disponibles en este idioma.')
      select(list, function (track) { return 'subdl:' + track.id })
    }).catch(function (error) { if (version === searchRequest.current) setSearchStatus(error.message) })
      .then(function () { if (version === searchRequest.current) setSearching(false) })
  }
  useEffect(function () {
    var active = true
    setTracks(null)
    setFailed(false)
    setSelected('')
    setStatus('Buscando subtítulos…')
    torrRequest(source.base, 'subs', { hash: source.hash, file: source.file }).then(function (list) {
      if (!active) return
      setTracks(list.sort(function (a, b) { return spanishSubtitle(b) - spanishSubtitle(a) }))
      setStatus(list.length ? '' : 'No hay subtítulos externos para este vídeo.')
    }).catch(function (error) {
      if (active) { setTracks([]); setStatus(error.message) }
    })
    return function () { active = false }
  }, [source.base, source.hash, source.file, refresh])
  useEffect(function () {
    sync(startOffset.current) // another file has its own timing; a translation update keeps the adjustment
    startOffset.current = 0
    if (!selected) return
    var active = true, video = videoRef.current, track, url, shown, timer, failures = 0, message = ''
    setStatus('Cargando subtítulos…')
    var info = selected.indexOf('subdl:') === 0 ? external.find(function (entry) { return 'subdl:' + entry.id === selected }) : (tracks || []).find(function (entry) { return String(entry.index) === selected })
    if (!info || selected.indexOf('subdl:') === 0 && info.lang !== language) return
    var original = info.from === 'ru' ? 'ruso' : 'inglés'
    function remove () {
      if (track) { track.track.mode = 'disabled'; track.remove() }
      if (url) URL.revokeObjectURL(url)
    }
    // A translation answers at once in its original language and is polled while the server fills in the Spanish chunks.
    // Three failures in a row stop it: a retry may spend the daily quota.
    function again (delay) {
      timer = setTimeout(function () {
        translate().then(show).catch(function (error) {
          if (!active) return
          setStatus(error.message)
          if (++failures < 3) again(30000)
        })
      }, delay)
    }
    function translate () {
      return api(query + '&track=' + encodeURIComponent(info.id) + '&translated=' + (info.from === 'ru' ? 'ru' : '1') + '&at=' + Math.floor(video.currentTime || start || 0)).then(function (data) {
        if (!active) return data.text
        failures = data.error ? failures + 1 : 0
        if (data.pending && failures < 3) again(data.error ? 30000 : 10000)
        message = data.error || (data.queued ? 'En cola: hay otras traducciones en curso. Mientras tanto se ve en ' + original + '.' : data.pending ? 'Traduciendo al castellano… ' + Math.round(100 * (data.total - data.pending) / data.total) + ' %. Mientras tanto se ve en ' + original + '.' : '')
        return check(data)
      })
    }
    function check (data) {
      if (typeof data.text !== 'string' || data.text.length > 2097152 || !/^WEBVTT(?:\s|$)/.test(data.text)) throw new Error('El subtítulo descargado no es válido.')
      return data.text
    }
    var loading = info.translated ? translate() : selected.indexOf('subdl:') === 0 ? api(query + '&track=' + encodeURIComponent(info.id)).then(check) : torrRequest(source.base, 'subtitle', { hash: source.hash, file: source.file, track: +selected })
    function show (text) {
      if (!active) return
      if (text === shown) { setStatus(message); return }
      remove()
      shown = text
      // Same-origin Blob tracks keep cross-origin subtitle loading independent of video CORS.
      url = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }))
      track = document.createElement('track')
      track.kind = 'subtitles'
      track.label = info.name
      track.srclang = info.lang
      track.onload = function () { if (active) { shiftCues(track, offsetRef.current); track.track.mode = 'showing'; setStatus(message) } }
      track.onerror = function () { if (active) setStatus('No se pudo mostrar el subtítulo. Prueba con otro.') }
      track.src = url
      video.appendChild(track)
      track.track.mode = 'showing'
    }
    loading.then(show).catch(function (error) {
      if (!active) return
      setStatus(error.message)
      if (spanishSubtitle(info) && selected.indexOf('subdl:') !== 0) setFailed(true)
    })
    return function () {
      active = false
      clearTimeout(timer)
      remove()
    }
  }, [source.base, source.hash, source.file, selected])
  return <div id="subtitle-controls">
    <div className="row">
      <label>Subtítulos <Select id="subtitles" aria-label="Subtítulos" value={selected} disabled={!(tracks && tracks.length) && !external.length} onChange={function (e) {
        restore.current = null
        setSelected(e.target.value)
        setStatus('')
        onChoose({ subtitle: e.target.value, subtitleLang: language, offset: 0 })
      }}>
        <option value="">Desactivados</option>
        {(tracks || []).map(function (track) { return <option key={track.index} value={track.index}>{(track.lang !== 'und' ? track.lang + ' · ' : spanishSubtitle(track) ? 'es · ' : '') + track.name}</option> })}
        {external.map(function (track) { return <option key={track.id} value={'subdl:' + track.id}>{(track.translated ? 'Castellano (traducido del ' + (track.from === 'ru' ? 'ruso' : 'inglés') + ')' : track.lang) + ' · SubDL · ' + track.name}</option> })}
      </Select></label>
      <Button variant="icon" aria-label="Actualizar subtítulos" title="Actualizar subtítulos" disabled={!tracks} onClick={function () { setRefresh(function (n) { return n + 1 }) }}><svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.refresh}</svg></Button>
      {apiBase && imdb && file && <>
        <label>Idioma <Select id="subtitle-language" aria-label="Idioma de subtítulos" value={language} onChange={function (e) { setLanguage(e.target.value) }}>
          <option value="es">Español</option><option value="en">Inglés</option><option value="fr">Francés</option><option value="de">Alemán</option><option value="it">Italiano</option>
        </Select></label>
        {!own && <Button id="subtitle-search" disabled={searching || !tracks} onClick={search}>Buscar en SubDL</Button>}
      </>}
    </div>
    {selected && <div className="row" id="subtitle-sync">
      {[-5, -0.5, 0.5, 5].map(function (step) {
        var seconds = String(Math.abs(step)).replace('.', ','), label = (step < 0 ? 'Adelantar' : 'Retrasar') + ' subtítulos ' + seconds + ' segundos'
        return <Button key={step} aria-label={label} title={label} onClick={function () {
          sync(offset + step)
          onChoose({ subtitle: selected, subtitleLang: language, offset: offset + step })
        }}>{(step < 0 ? '−' : '+') + seconds + ' s'}</Button>
      })}
      <span role="status" aria-live="polite">{'Sincronización: ' + (offset > 0 ? '+' : '') + offset.toFixed(1).replace('.', ',') + ' s'}</span>
    </div>}
    <span id="substatus" className={selected ? '' : 'track-note'} role="status" aria-live="polite">{status}</span>
    {apiBase && imdb && file && <span role="status" aria-live="polite" className="track-note">{own ? 'El torrent ya trae subtítulos en español: están los primeros de la lista.' : searchStatus}</span>}
  </div>
}
