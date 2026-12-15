import React, { useEffect, useRef, useState } from 'react'
import { useDialogFocus } from '../dialog.js'
import { mediaUrl } from '../media.js'

export function PlayerDialog ({ initialUrl, onClose }) {
  var [value, setValue] = useState(initialUrl)
  var [status, setStatus] = useState('')
  var videoRef = useRef(null), request = useRef(0)
  useDialogFocus('#vurl', '#vopen')
  function play (value) {
    var url
    try { url = mediaUrl(value, location.href) } catch (error) { setStatus(error.message); return }
    var video = videoRef.current, version = ++request.current
    setStatus('Cargando vídeo…')
    video.src = url
    video.focus()
    var result = video.play()
    if (result && result.catch) result.catch(function (error) {
      if (version !== request.current) return
      setStatus(error.name === 'NotAllowedError' ? 'Pulsa Reproducir en los controles del vídeo.' : 'No se pudo reproducir. Revisa la URL y los formatos compatibles con tu TV.')
    })
  }
  useEffect(function () {
    var video = videoRef.current
    if (initialUrl) play(initialUrl)
    return function () {
      request.current++
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [])
  return <section id="vdlg" className="open" role="dialog" aria-modal="true" aria-labelledby="vheading">
    <form id="vform" onSubmit={function (e) { e.preventDefault(); play(value) }}>
      <strong id="vheading">Reproducir vídeo</strong>
      <label htmlFor="vurl">URL del vídeo o del stream</label>
      <input id="vurl" required autoComplete="off" placeholder="https://… o /media/pelicula.mp4" value={value} onChange={function (e) { setValue(e.target.value) }} />
      <div className="row"><button type="submit">Reproducir</button><button id="vclose" type="button" onClick={onClose}>Cerrar</button></div>
      <video id="player" ref={videoRef} controls playsInline preload="metadata" tabIndex={0} aria-label="Reproductor de vídeo"
        onPlaying={function () { setStatus('') }} onError={function () {
          if (videoRef.current.getAttribute('src')) setStatus('No se pudo cargar el vídeo. Revisa la URL, la conexión y los formatos compatibles con tu TV.')
        }} />
      <span id="vstatus" role="status" aria-live="polite">{status}</span>
    </form>
  </section>
}
