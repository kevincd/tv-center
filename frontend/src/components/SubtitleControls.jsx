import React, { useEffect, useState } from 'react'
import { Button } from './Button.jsx'
import { icons } from './AppHeader.jsx'
import { Select } from './Select.jsx'
import { torrRequest } from '../torrserver.js'

export function SubtitleControls ({ source, videoRef }) {
  var [tracks, setTracks] = useState(null), [selected, setSelected] = useState('')
  var [status, setStatus] = useState('Buscando subtítulos…'), [refresh, setRefresh] = useState(0)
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
    var active = true, video = videoRef.current, track, url
    setStatus('Cargando subtítulos…')
    torrRequest(source.base, 'subtitle', { hash: source.hash, file: source.file, track: +selected }).then(function (text) {
      if (!active) return
      // Same-origin Blob tracks keep cross-origin subtitle loading independent of video CORS.
      url = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }))
      track = document.createElement('track')
      track.kind = 'subtitles'
      var info = tracks.filter(function (entry) { return entry.index === +selected })[0]
      track.label = info.name
      track.srclang = info.lang
      track.onload = function () { if (active) { track.track.mode = 'showing'; setStatus('') } }
      track.onerror = function () { if (active) setStatus('No se pudo mostrar el subtítulo. Prueba con otro.') }
      track.src = url
      video.appendChild(track)
      track.track.mode = 'showing'
    }).catch(function (error) { if (active) setStatus(error.message) })
    return function () {
      active = false
      if (track) { track.track.mode = 'disabled'; track.remove() }
      if (url) URL.revokeObjectURL(url)
    }
  }, [source.base, source.hash, source.file, selected])
  return <div id="subtitle-controls">
    <div className="row">
      <label>Subtítulos <Select id="subtitles" aria-label="Subtítulos" value={selected} disabled={!tracks || !tracks.length} onChange={function (e) { setSelected(e.target.value); setStatus('') }}>
        <option value="">Desactivados</option>
        {(tracks || []).map(function (track) { return <option key={track.index} value={track.index}>{(track.lang !== 'und' ? track.lang + ' · ' : '') + track.name}</option> })}
      </Select></label>
      <Button disabled={!tracks} onClick={function () { setRefresh(function (n) { return n + 1 }) }}><svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.refresh}</svg>Actualizar subtítulos</Button>
    </div>
    <span id="substatus" role="status" aria-live="polite">{status}</span>
  </div>
}
