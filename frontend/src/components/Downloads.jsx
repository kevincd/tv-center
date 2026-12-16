import { Input } from './Input.jsx'
import React, { useEffect, useRef, useState } from 'react'
import { Button } from './Button.jsx'
import { icons } from './AppHeader.jsx'
import { fmtSize } from '../catalog.js'
import { useDialogFocus } from '../dialog.js'
import { pickVideo, torrRequest, torrServerUrl, torrentStream, videoFiles } from '../torrserver.js'

export function Downloads ({ base, onServer, onOpen }) {
  var [value, setValue] = useState(base), [items, setItems] = useState([]), [status, setStatus] = useState('Cargando descargas…')
  var [refresh, setRefresh] = useState(0)
  useEffect(function () {
    if (!base) { setStatus('Escribe la dirección de TorrServer y pulsa Conectar / actualizar.'); return }
    var active = true, timer
    setItems([])
    setStatus('Cargando descargas…')
    function load () {
      torrRequest(base, 'list').then(function (data) {
        if (!active) return
        setItems(data)
        setStatus(data.length ? '' : 'Todavía no hay descargas. Abre una fuente del catálogo y pulsa Descargar.')
      }).catch(function (error) { if (active) setStatus(error.message) }).then(function () {
        if (active) timer = setTimeout(load, 5000)
      })
    }
    load()
    return function () { active = false; clearTimeout(timer) }
  }, [base, refresh])
  return <>
    <form id="downloads-config" onSubmit={function (e) {
      e.preventDefault()
      try {
        var next = torrServerUrl(value, location.href)
        localStorage.setItem('tv-center-torrserver', next)
        onServer(next)
        setRefresh(function (n) { return n + 1 })
      } catch (error) { setStatus(error.message) }
    }}>
      <label htmlFor="tserver">Servidor de descargas</label>
      <Input id="tserver" value={value} required onChange={function (e) { setValue(e.target.value) }} />
      <button type="submit">Conectar / actualizar</button>
      <p>TorrServer guarda las fuentes y reproduce mientras descarga. Su caché no es una copia permanente del vídeo.</p>
      <p role="status">{status}</p>
    </form>
    <main id="grid">{items.map(function (item) {
      return <button type="button" key={item.hash} className="card txt" onClick={function () { onOpen(item) }}>
        <span className="name">{item.title || item.name || item.hash}</span>
        <span className="meta">{downloadStatus(item)}</span>
      </button>
    })}</main>
  </>
}
function downloadStatus (item) {
  var states = ['Añadido', 'Buscando archivos…', 'Preparando vídeo…', 'Disponible para reproducir', 'Inactivo', 'Guardado']
  return (states[item.stat] || 'Esperando estado') + ' · Caché: ' + fmtSize(item.preloaded_bytes || 0) + ' · ' + fmtSize(item.download_speed || 0) + '/s'
}
export function DownloadDialog ({ base, item, progress, onPlay, onRemove, onClose }) {
  var [info, setInfo] = useState(item), [status, setStatus] = useState('Buscando archivos…'), [refresh, setRefresh] = useState(0)
  var [removing, setRemoving] = useState(false), played = useRef(false)
  useDialogFocus('#dclose', '.card, #settings')
  useEffect(function () {
    var active = true, timer
    function load () {
      torrRequest(base, 'stat', item).then(function (data) {
        if (!active) return
        setInfo(data)
        var files = videoFiles(data)
        if (item.autoplay && !played.current && files.length) { // autoplay: play the drawer's episode or the main video once
          played.current = true
          var auto = pickVideo(files, item.autoplay.episode, item.autoplay.single)
          if (auto) { onPlay(torrentStream(base, data.hash, auto.id), auto); return }
          setStatus(item.autoplay.episode ? 'No encuentro ese episodio en la fuente. Elige el archivo.' : 'Hay varios archivos de vídeo. Elige cuál reproducir.')
        } else if (!(played.current && files.length)) {
          setStatus(files.length ? '' : item.autoplay ? 'Preparando reproducción… buscando los archivos de la fuente.' : 'No hay archivos de vídeo disponibles todavía. Comprueba los peers y reintenta.')
        }
        timer = setTimeout(load, 5000)
      }).catch(function (error) { if (active) setStatus(error.message) })
    }
    load()
    return function () { active = false; clearTimeout(timer) }
  }, [base, item.hash, refresh])
  return <section id="tdlg" className="open" role="dialog" aria-modal="true" aria-label="Descarga">
    <div className="box">
      <strong>{info.title || info.name || info.hash}</strong>
      <span className="meta">{downloadStatus(info)}</span>
      <span role="status">{status}</span>
      <div className="download-files">{videoFiles(info).map(function (file) {
        var seen = progress(file.id)
        return <button key={file.id} onClick={function () { onPlay(torrentStream(base, info.hash, file.id), file) }}>{file.path} · {fmtSize(file.length || 0)}
          {seen ? ' · ' + (seen.finished ? 'Visto' : 'Visto ' + Math.round(100 * seen.position / seen.duration) + '%') : ''}</button>
      })}</div>
      <div className="row">
        <Button onClick={function () { setStatus('Buscando archivos…'); setRefresh(function (n) { return n + 1 }) }}><svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.refresh}</svg>Actualizar archivos</Button>
        <button id="dremove" disabled={removing} onClick={function () {
          setRemoving(true)
          setStatus('Eliminando…')
          torrRequest(base, 'rem', item).then(onRemove).catch(function (error) { setStatus(error.message); setRemoving(false) })
        }}>{removing ? 'Eliminando…' : 'Eliminar descarga'}</button>
        <Button id="dclose" variant="icon" className="dialog-close" aria-label="Cerrar descarga" onClick={onClose}>×</Button>
      </div>
    </div>
  </section>
}
