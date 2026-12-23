import React, { useEffect, useRef, useState } from 'react'
import { Button } from './Button.jsx'
import { icons } from './AppHeader.jsx'
import { Select } from './Select.jsx'
import { torrRequest } from '../torrserver.js'
import { api, apiBase } from '../api.js'

export function SubtitleControls ({ source, title, videoRef }) {
  var [tracks, setTracks] = useState(null), [selected, setSelected] = useState('')
  var [status, setStatus] = useState('Buscando subtítulos…'), [refresh, setRefresh] = useState(0)
  var [language, setLanguage] = useState('es'), [external, setExternal] = useState([]), [searching, setSearching] = useState(false)
  var [searchStatus, setSearchStatus] = useState(''), searchRequest = useRef(0)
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
      setSearchStatus(list.length && list[0].translated ? 'Sin subtítulos en español. Elige uno en inglés para traducirlo; comprueba la sincronización.' : list.length ? 'SubDL · Coincidencias por título y versión; comprueba la sincronización.' : 'No hay subtítulos SRT o VTT disponibles en este idioma.')
    }).catch(function (error) { if (version === searchRequest.current) setSearchStatus(error.message) })
      .then(function () { if (version === searchRequest.current) setSearching(false) })
  }
  useEffect(function () {
    var active = true
    setTracks(null)
    setSelected('')
    setStatus('Buscando subtítulos…')
    torrRequest(source.base, 'subs', { hash: source.hash, file: source.file }).then(function (list) {
      if (!active) return
      setTracks(list)
      setStatus(list.length ? '' : 'No hay subtítulos externos para este vídeo.')
    }).catch(function (error) {
      if (active) { setTracks([]); setStatus(error.message) }
    })
    return function () { active = false }
  }, [source.base, source.hash, source.file, refresh])
  useEffect(function () {
    if (!selected) return
    var active = true, video = videoRef.current, track, url, shown, timer, message = ''
    setStatus('Cargando subtítulos…')
    var info = selected.indexOf('subdl:') === 0 ? external.find(function (entry) { return 'subdl:' + entry.id === selected }) : (tracks || []).find(function (entry) { return String(entry.index) === selected })
    if (!info || selected.indexOf('subdl:') === 0 && info.lang !== language) return
    function remove () {
      if (track) { track.track.mode = 'disabled'; track.remove() }
      if (url) URL.revokeObjectURL(url)
    }
    // A translation answers at once in English and is polled while the server fills in the Spanish chunks.
    function translate () {
      return api(query + '&track=' + encodeURIComponent(info.id) + '&translated=1&at=' + Math.floor(video.currentTime || 0)).then(function (data) {
        if (!active) return data.text
        if (data.pending && !data.error) {
          timer = setTimeout(function () {
            translate().then(show).catch(function (error) { if (active) setStatus(error.message) })
          }, 10000)
        }
        message = data.error || (data.pending ? 'Traduciendo al castellano… ' + Math.round(100 * (data.total - data.pending) / data.total) + ' %. Mientras tanto se ve en inglés.' : '')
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
      track.onload = function () { if (active) { track.track.mode = 'showing'; setStatus(message) } }
      track.onerror = function () { if (active) setStatus('No se pudo mostrar el subtítulo. Prueba con otro.') }
      track.src = url
      video.appendChild(track)
      track.track.mode = 'showing'
    }
    loading.then(show).catch(function (error) { if (active) setStatus(error.message) })
    return function () {
      active = false
      clearTimeout(timer)
      remove()
    }
  }, [source.base, source.hash, source.file, selected])
  return <div id="subtitle-controls">
    <div className="row">
      <label>Subtítulos <Select id="subtitles" aria-label="Subtítulos" value={selected} disabled={!(tracks && tracks.length) && !external.length} onChange={function (e) { setSelected(e.target.value); setStatus('') }}>
        <option value="">Desactivados</option>
        {(tracks || []).map(function (track) { return <option key={track.index} value={track.index}>{(track.lang !== 'und' ? track.lang + ' · ' : '') + track.name}</option> })}
        {external.map(function (track) { return <option key={track.id} value={'subdl:' + track.id}>{(track.translated ? 'Castellano (traducido)' : track.lang) + ' · SubDL · ' + track.name}</option> })}
      </Select></label>
      <Button disabled={!tracks} onClick={function () { setRefresh(function (n) { return n + 1 }) }}><svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.refresh}</svg>Actualizar subtítulos</Button>
    </div>
    <span id="substatus" role="status" aria-live="polite">{status}</span>
    {apiBase && imdb && file && <>
      <div className="row">
        <label>Idioma <Select id="subtitle-language" aria-label="Idioma de subtítulos" value={language} onChange={function (e) { setLanguage(e.target.value) }}>
          <option value="es">Español</option><option value="en">Inglés</option><option value="fr">Francés</option><option value="de">Alemán</option><option value="it">Italiano</option>
        </Select></label>
        <Button id="subtitle-search" disabled={searching} onClick={search}>Buscar en SubDL</Button>
      </div>
      <span role="status" aria-live="polite">{searchStatus}</span>
    </>}
  </div>
}
