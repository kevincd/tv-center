import React, { useEffect, useState } from 'react'
import { Select } from './Select.jsx'

export function AudioControls ({ videoRef, hlsTracks, selected, onSelect }) {
  var [tracks, setTracks] = useState([]), [nativeSelected, setNativeSelected] = useState('')
  var [status, setStatus] = useState('')
  useEffect(function () {
    var video = videoRef.current, list = video.audioTracks
    function update () {
      var rows = [], current = ''
      for (var i = 0; list && i < list.length; i++) {
        rows.push({ lang: list[i].language, title: list[i].label })
        if (list[i].enabled) current = String(i)
      }
      setTracks(rows)
      setNativeSelected(current)
      setStatus('')
    }
    update()
    video.addEventListener('loadedmetadata', update)
    video.addEventListener('emptied', update)
    if (list) ['addtrack', 'removetrack', 'change'].forEach(function (event) { list.addEventListener(event, update) })
    return function () {
      video.removeEventListener('loadedmetadata', update)
      video.removeEventListener('emptied', update)
      if (list) ['addtrack', 'removetrack', 'change'].forEach(function (event) { list.removeEventListener(event, update) })
    }
  }, [videoRef])
  var options = hlsTracks || tracks
  function change (event) {
    var index = +event.target.value
    if (!Number.isInteger(index) || index < 0 || index >= options.length) return
    if (hlsTracks) { onSelect(index); return }
    var list = videoRef.current.audioTracks
    if (!list || !list[index]) return
    try {
      // Enable the new track first so a rejected switch leaves the current audio playing.
      list[index].enabled = true
      if (!list[index].enabled) throw new Error('Audio track rejected')
      for (var i = 0; i < list.length; i++) if (i !== index) list[i].enabled = false
      setNativeSelected(String(index))
      setStatus('')
    } catch (_) { setStatus('No se pudo cambiar la pista de audio en este dispositivo.') }
  }
  return <div className="row" id="audio-controls">
    <label>Audio <Select id="vaudio" aria-label="Pista de audio" value={hlsTracks ? String(selected) : nativeSelected} disabled={!options.length} onChange={change}>
      {!options.length && <option value="">No disponible</option>}
      {!!options.length && !hlsTracks && nativeSelected === '' && <option value="" disabled>Elegir pista</option>}
      {options.map(function (track, index) { return <option key={index} value={index}>{'Pista ' + (index + 1) + (track.lang ? ' · ' + track.lang : '') + (track.title ? ' · ' + track.title : '')}</option> })}
    </Select></label>
    <span role="status" aria-live="polite">{status || (!options.length ? 'No hay pistas de audio seleccionables para este vídeo en este dispositivo.' : '')}</span>
  </div>
}
