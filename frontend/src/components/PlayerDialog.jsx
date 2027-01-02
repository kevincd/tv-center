import { Button } from './Button.jsx'
import { icons } from './AppHeader.jsx'
import { Input } from './Input.jsx'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDialogFocus } from '../dialog.js'
import { convertsAudio, hlsStream, torrRequest } from '../torrserver.js'
import { mediaUrl, vlcIntent } from '../media.js'
import { SubtitleControls } from './SubtitleControls.jsx'
import { AudioControls } from './AudioControls.jsx'

// start: seconds to resume initialUrl from; onProgress(position, duration, settings): only for initialUrl (another URL is not tracked).
// settings: { subtitle, subtitleLang, offset, audio } of the last playback of this file; restored here and returned by onProgress.
// audio: 0-based audio track to start on: through TorrServer's HLS outside the TV when the server supports it, else switched
// by AudioControls once the video lists its tracks (audioTracks: the probed ones).
export function PlayerDialog ({ server, onDownload, initialUrl, start, subtitles, subtitleTitle, settings, audio, audioTracks, direct, nextEpisode, onNext, onProgress, onClose }) {
  var [value, setValue] = useState(initialUrl)
  var [paused, setPaused] = useState(true)
  var [fullscreen, setFullscreen] = useState(!!direct)
  var [controlsHidden, setControlsHidden] = useState(false)
  var [tracksOpen, setTracksOpen] = useState(false) // closed: only hidden by CSS, so the chosen tracks and their warnings stay
  var controlsTimer = useRef(null), wasHidden = useRef(false), resumePosition = useRef(start)
  var tv = document.documentElement.classList.contains('tv')
  var android = !tv && /Android/.test(navigator.userAgent) // mobile browsers lack Dolby/DTS decoders; VLC has them
  var [playingUrl, setPlayingUrl] = useState(initialUrl)
  var [usingHls, setUsingHls] = useState(false), [selectedAudio, setSelectedAudio] = useState(audioTracks ? audio || 0 : settings && settings.audio && settings.audio.index || 0)
  var [status, setStatus] = useState(''), [adding, setAdding] = useState(false)
  var [failed, setFailed] = useState(false), [waiting, setWaiting] = useState(false)
  var [ended, setEnded] = useState(false), [nextBusy, setNextBusy] = useState(false)
  var videoRef = useRef(null), request = useRef(0), tracked = useRef(false), lastReport = useRef(0), hls = useRef('')
  var choices = useRef(null)
  if (!choices.current) choices.current = Object.assign({}, settings, audioTracks && audioTracks[selectedAudio] ? { audio: { index: selectedAudio, lang: audioTracks[selectedAudio].lang || '' } } : null)
  function choose (change) { Object.assign(choices.current, change) } // saved with the next progress report
  function report (video) {
    video = video || videoRef.current
    if (resumePosition.current > 0 || !onProgress || !tracked.current || !video || !(video.duration > 0) || !isFinite(video.duration)) return
    lastReport.current = Date.now()
    onProgress(Math.min(video.currentTime, video.duration), video.duration, Object.assign({}, choices.current))
  }
  var latestReport = useRef(null)
  latestReport.current = report
  useEffect(function () {
    if (!ended || playingUrl !== initialUrl || !nextEpisode || nextBusy) return
    clearTimeout(controlsTimer.current)
    setControlsHidden(false)
    document.querySelector('#vnext').focus()
  }, [ended, playingUrl, nextEpisode, nextBusy])
  useDialogFocus(initialUrl ? (tv ? '#vpause' : '#player') : '#vurl', '#vopen')
  useEffect(function () {
    if (failed && !controlsHidden) document.querySelector('#vretry').focus()
  }, [failed, controlsHidden])
  function failPlayback (error) {
    if (error && error.name === 'AbortError') { // pausing while loading rejects play(): not a failure
      if (videoRef.current.paused) { setStatus(''); setWaiting(false) }
      return
    }
    var code = videoRef.current.error && videoRef.current.error.code
    setFailed(true)
    setWaiting(false)
    setStatus(error && error.name === 'NotAllowedError' ? 'La reproducción automática está bloqueada. Pulsa «Reintentar vídeo» para iniciar.'
      : code === 2 ? 'Se ha interrumpido la conexión. Comprueba tu conexión y pulsa «Reintentar vídeo».'
      : code === 3 || code === 4 ? 'No se pudo reproducir este formato de vídeo. Prueba otra fuente compatible o ábrelo en VLC si está disponible.'
      : 'No se pudo cargar el vídeo. Puedes reintentarlo o probar otra fuente compatible.')
  }
  function retryPlayback () {
    var video = videoRef.current
    report()
    if (isFinite(video.currentTime) && video.currentTime > 0) resumePosition.current = video.currentTime
    play(playingUrl)
  }
  function togglePlayback () {
    var video = videoRef.current
    if (!video.getAttribute('src')) return
    if (!video.paused) { video.pause(); return }
    var result = video.play()
    var version = request.current
    if (result && result.catch) result.catch(function (error) { if (version === request.current) failPlayback(error) })
  }
  function seek (seconds) {
    var video = videoRef.current
    if (isFinite(video.duration) && video.duration > 0) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + seconds))
  }
  function restart () {
    var video = videoRef.current
    resumePosition.current = 0
    if (isFinite(video.duration) && video.duration > 0) video.currentTime = 0
    report()
    if (video.paused) togglePlayback()
  }
  function showControls () {
    clearTimeout(controlsTimer.current)
    setControlsHidden(false)
    if (fullscreen && !failed && !waiting && !videoRef.current.paused) controlsTimer.current = setTimeout(function () {
      if (document.querySelector('#selectdlg')) { showControls(); return }
      setControlsHidden(true)
      videoRef.current.focus()
    }, 4000)
  }
  useEffect(function () {
    showControls()
    return function () { clearTimeout(controlsTimer.current) }
  }, [fullscreen, paused, failed, waiting])
  useLayoutEffect(function () {
    if (!controlsHidden && wasHidden.current && document.activeElement === videoRef.current) document.querySelector(fullscreen ? '#vpause' : '#vfullscreen').focus()
    wasHidden.current = controlsHidden
  }, [controlsHidden, fullscreen])
  function wakeControls (event) {
    showControls()
    var key = event.keyCode || event.which
    // Programmatic clicks carry the remote Back and Play/Pause actions.
    if (controlsHidden && !(event.type === 'click' && event.detail === 0) && event.key !== 'Escape' && event.key !== 'MediaPlayPause' && key !== 27 && key !== 10009 && key !== 10252) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  function submit (event) {
    event.preventDefault()
    if (adding || direct) return
    var link = value.trim()
    if (!/^magnet:/i.test(link)) return play(value)
    setAdding(true)
    setStatus('Enviando a TorrServer…')
    var version = ++request.current
    torrRequest(server, 'add', { magnet: link.replace(/^magnet:/i, 'magnet:') }).then(function (result) {
      if (version === request.current) onDownload(result)
    }).catch(function (error) {
      if (version !== request.current) return
      setAdding(false)
      setStatus(error.message)
    })
  }
  function play (value, preserve) {
    var url
    try { url = mediaUrl(value, location.href) } catch (error) { setStatus(error.message); return }
    var video = videoRef.current, version = ++request.current
    report()
    if (value !== playingUrl && value !== initialUrl) resumePosition.current = 0
    var stayPaused = preserve && video.paused
    if (preserve && isFinite(video.currentTime) && video.currentTime > 0) resumePosition.current = video.currentTime
    tracked.current = value === initialUrl
    setPlayingUrl(value)
    lastReport.current = Date.now() // first periodic save after 15 s, never before the resume seek
    setStatus('Cargando vídeo…')
    setFailed(false)
    setWaiting(true)
    setUsingHls(!!(tracked.current && hls.current))
    video.src = tracked.current && hls.current || url
    video.addEventListener('loadedmetadata', function () {
      if (version !== request.current) return
      if (resumePosition.current > 0 && resumePosition.current < video.duration) video.currentTime = resumePosition.current
      resumePosition.current = 0
      if (stayPaused) { setStatus(''); setWaiting(false) }
    }, { once: true })
    if (!preserve) document.querySelector(tv ? '#vpause' : '#player').focus()
    if (stayPaused) return
    var result = video.play()
    if (result && result.catch) result.catch(function (error) {
      if (version !== request.current) return
      failPlayback(error)
    })
  }
  useEffect(function () {
    var video = videoRef.current, version = request.current
    if (initialUrl && subtitles) { // a TorrServer file: its HLS may carry the audio as AAC
      setStatus('Cargando vídeo…')
      convertsAudio(subtitles.base).then(function (ok) {
        if (version !== request.current) return
        try { if (ok) hls.current = mediaUrl(hlsStream(subtitles.base, subtitles.hash, subtitles.file, selectedAudio), location.href) } catch (_) {}
        play(initialUrl)
      })
    } else if (initialUrl) play(initialUrl)
    return function () {
      latestReport.current(video) // on unmount React has already cleared videoRef, and the first render's lists are stale
      request.current++
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [])
  return <section id="vdlg" className={'open' + (fullscreen ? ' player-fullscreen' : '') + (fullscreen && controlsHidden ? ' player-controls-hidden' : '')} onKeyDownCapture={wakeControls} onMouseMove={showControls} onClickCapture={wakeControls} role="dialog" aria-modal="true" aria-labelledby="vheading">
    <form id="vform" onSubmit={submit}>
      <strong id="vheading">Reproducir vídeo</strong>
      <Button id="vclose" variant="icon" className="dialog-close" aria-label="Cerrar reproductor" onClick={onClose}>×</Button>
      {!direct && <>
      <label htmlFor="vurl">URL de vídeo, stream o magnet</label>
      <div className="row">
        <Input id="vurl" required autoComplete="off" readOnly={adding} placeholder="https://…, /media/pelicula.mp4 o magnet:?xt=…" value={value} onChange={function (e) { setValue(e.target.value) }} />
        <button className="video-submit" type="submit" disabled={adding}>Reproducir</button>
      </div>
      {/^magnet:/i.test(value.trim()) && <span>La fuente se guardará en TorrServer para que elijas un archivo de vídeo.</span>}
      </>}
      <video id="player" ref={videoRef} controls={!tv && !fullscreen} playsInline preload="metadata" tabIndex={0} aria-label="Reproductor de vídeo"
        onPlay={function () { setPaused(false); setEnded(false) }} onPlaying={function () { setStatus(''); setFailed(false); setWaiting(false) }}
        onWaiting={function () { if (!failed) { setStatus('Esperando datos del vídeo… La reproducción continuará cuando estén disponibles.'); setWaiting(true) } }}
        onPause={function () { setPaused(true); report() }} onEnded={function () { setPaused(true); setEnded(true); report() }}
        onTimeUpdate={function () { if (Date.now() - lastReport.current >= 15000) report() }} onError={function () {
          if (hls.current && videoRef.current.src === hls.current) { hls.current = ''; play(initialUrl, true); return } // HLS refused (e.g. AVI): direct stream
          if (videoRef.current.getAttribute('src')) failPlayback()
        }} />
      <div id="vcontrols" className={tracksOpen ? '' : 'tracks-closed'}>
        <span id="vstatus" role="status" aria-live="polite">{status}</span>
        <div className="row" id="vbar">
          <Button id="vpause" variant="icon" disabled={!playingUrl || adding} aria-label={paused ? 'Continuar reproducción' : 'Pausar reproducción'} title={paused ? 'Continuar' : 'Pausar'} onClick={togglePlayback}>
            <svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{paused ? icons.play : icons.pause}</svg>
          </Button>
          <Button variant="ghost" disabled={!playingUrl || adding} aria-label="Retroceder 10 segundos" onClick={function () { seek(-10) }}><span aria-hidden="true">↶</span> 10 s</Button>
          <Button variant="ghost" disabled={!playingUrl || adding} aria-label="Avanzar 10 segundos" onClick={function () { seek(10) }}><span aria-hidden="true">↷</span> 10 s</Button>
          <Button id="vrestart" variant="icon" disabled={!playingUrl || adding} aria-label="Reiniciar" title="Reiniciar" onClick={restart}><svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.restart}</svg></Button>
          {failed && <Button id="vretry" variant="primary" onClick={retryPlayback}>Reintentar vídeo</Button>}
          {ended && playingUrl === initialUrl && nextEpisode && <Button id="vnext" variant="primary" disabled={nextBusy} onClick={function () {
            setNextBusy(true)
            setStatus('Buscando el siguiente episodio…')
            onNext().catch(function (error) { setNextBusy(false); setStatus(error.message) })
          }}>{nextBusy ? 'Preparando…' : 'Siguiente · T' + nextEpisode.season + ' · E' + nextEpisode.episode}</Button>}
          <span className="player-gap" />
          {android && <Button id="vvlc" disabled={!playingUrl || adding} onClick={function () {
            videoRef.current.pause()
            location.href = vlcIntent(mediaUrl(playingUrl, location.href))
          }}>Abrir en VLC</Button>}
          <Button id="vtracks" variant="ghost" disabled={!playingUrl || adding} aria-label="Audio y subtítulos" aria-expanded={tracksOpen} onClick={function () { setTracksOpen(!tracksOpen) }}>
            <svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.tracks}</svg><span>Audio y subtítulos</span>
          </Button>
          <Button id="vfullscreen" variant="icon" disabled={!playingUrl || adding} aria-label="Pantalla completa" title={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'} aria-pressed={fullscreen} onClick={function () { setControlsHidden(false); setFullscreen(!fullscreen) }}>
            <svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{fullscreen ? icons.shrink : icons.expand}</svg>
          </Button>
        </div>
        {playingUrl && <AudioControls key={playingUrl} videoRef={videoRef} hlsTracks={usingHls && audioTracks && audioTracks.length ? audioTracks : null} probed={playingUrl === initialUrl ? audioTracks : null} selected={selectedAudio} saved={playingUrl === initialUrl && !usingHls && settings ? settings.audio : null} onChoose={function (track) { choose({ audio: track }) }} onSelect={function (index) {
          if (index === selectedAudio || !subtitles || !hls.current) return
          hls.current = mediaUrl(hlsStream(subtitles.base, subtitles.hash, subtitles.file, index), location.href)
          setSelectedAudio(index)
          choose({ audio: { index: index, lang: audioTracks[index].lang || '' } })
          play(initialUrl, true)
        }} />}
        {subtitles && playingUrl === initialUrl && <SubtitleControls key={subtitles.base + '|' + subtitles.hash + '|' + subtitles.file} source={subtitles} title={subtitleTitle} videoRef={videoRef} saved={settings} start={start} onChoose={choose} />}
      </div>
    </form>
  </section>
}
