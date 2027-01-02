import React, { useEffect, useRef, useState } from 'react'
import { canPlay } from '../media.js'
import { deviceTrack, savedTrack } from '../releases.js'
import { Select } from './Select.jsx'

// Enables the new track first so a rejected switch leaves the current audio playing.
function enable (list, index) {
  try {
    list[index].enabled = true
    if (!list[index].enabled) return false
    for (var i = 0; i < list.length; i++) if (i !== index) list[i].enabled = false
    return true
  } catch (_) { return false }
}

// probed: the file's probed tracks; direct playback starts on `selected` of them (HLS already does through its URL).
// saved: the track remembered from the last playback, used when there is no probe; onChoose(audio) remembers a native choice.
export function AudioControls ({ videoRef, hlsTracks, probed, selected, saved, onSelect, onChoose }) {
  var [tracks, setTracks] = useState([]), [nativeSelected, setNativeSelected] = useState('')
  var [status, setStatus] = useState('')
  var latest = useRef(null), settled = useRef(false), warning = useRef('')
  latest.current = { hls: !!hlsTracks, probed: probed, selected: selected, saved: saved }
  useEffect(function () {
    var video = videoRef.current, list = video.audioTracks
    function start () { // once per video, when its tracks are known; a user's choice also settles it
      var want = latest.current
      var known = want.probed ? want.selected > 0 && want.probed[want.selected] : want.saved && (want.saved.index > 0 || want.saved.device > 0)
      if (settled.current || want.hls || !known || !(video.readyState > 0)) return
      var index = !list || !list.length ? -1 : want.probed ? deviceTrack(list, want.probed, want.selected, canPlay) : savedTrack(list, want.saved, canPlay)
      warning.current = 'No se pudo iniciar en el audio elegido: suena otra pista.'
      if (index < 0) return // the device may still add tracks
      settled.current = true
      if (enable(list, index)) warning.current = ''
    }
    function update () {
      start()
      var rows = [], current = ''
      for (var i = 0; list && i < list.length; i++) {
        rows.push({ lang: list[i].language, title: list[i].label })
        if (list[i].enabled) current = String(i)
      }
      setTracks(rows)
      setNativeSelected(current)
      setStatus(warning.current)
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
    settled.current = true
    warning.current = ''
    if (enable(list, index)) {
      setNativeSelected(String(index))
      setStatus('')
      onChoose({ index: probed && probed.length === list.length ? index : undefined, device: index, lang: list[index].language || '' })
    } else setStatus('No se pudo cambiar la pista de audio en este dispositivo.')
  }
  return <div className="row" id="audio-controls">
    <label>Audio <Select id="vaudio" aria-label="Pista de audio" value={hlsTracks ? String(selected) : nativeSelected} disabled={!options.length} onChange={change}>
      {!options.length && <option value="">No disponible</option>}
      {!!options.length && !hlsTracks && nativeSelected === '' && <option value="" disabled>Elegir pista</option>}
      {options.map(function (track, index) { return <option key={index} value={index}>{'Pista ' + (index + 1) + (track.lang ? ' · ' + track.lang : '') + (track.title ? ' · ' + track.title : '')}</option> })}
    </Select></label>
    <span role="status" aria-live="polite" className={status ? '' : 'track-note'}>{status || (!options.length ? 'No hay pistas de audio seleccionables para este vídeo en este dispositivo.' : '')}</span>
  </div>
}
