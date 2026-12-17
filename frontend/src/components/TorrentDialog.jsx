import React, { useEffect, useRef, useState } from 'react'
import { Button } from './Button.jsx'
import { icons } from './AppHeader.jsx'
import { listNames } from '../api.js'
import { fmtSize } from '../catalog.js'
import { evaluateSource } from '../releases.js'
import { useDialogFocus } from '../dialog.js'
import { inspectMetadata } from '../torrserver.js'

export function TorrentDialog ({ item, lists, busy, onToggle, onDownload, onPlay, onClose, lang, episode, server, files, onInspected }) {
  var [pending, setPending] = useState('')
  var [inspection, setInspection] = useState(null)
  var inspectionRequest = useRef(null)
  useEffect(function () {
    var request = { active: true, controller: typeof AbortController === 'function' ? new AbortController() : null }
    inspectionRequest.current = request
    setInspection(null)
    setPending('')
    return function () {
      request.active = false
      if (request.controller) request.controller.abort()
    }
  }, [item.id, server])
  var evaluation = evaluateSource(item, { lang: lang, episode: episode, files: inspection && inspection.data ? inspection.data.files : files })
  useEffect(function () {
    if (pending) document.getElementById('tconfirm').focus()
  }, [pending])
  function inspect () {
    if (!inspectionRequest.current) return
    var request = inspectionRequest.current
    setInspection({ loading: true })
    inspectMetadata(server, item, request.controller ? request.controller.signal : undefined).then(function (data) {
      if (request.active) {
        setInspection({ data: data })
        if (onInspected) onInspected(data)
      }
    }, function (error) {
      if (request.active) setInspection({ error: error.message })
    })
  }
  function start (action) {
    setPending('')
    setDownloading(true)
    setStatus('Preparando fuente…')
    var result = action === 'play' ? onPlay(item) : onDownload(item)
    result.catch(function (error) { setStatus(error.message); setDownloading(false) })
  }
  var [downloading, setDownloading] = useState(false)
  var [copied, setCopied] = useState(false)
  var [status, setStatus] = useState('')
  useDialogFocus('#tplay:not(:disabled), #tinspect', '.card, #q')
  function copyMagnet () {
    var input = document.getElementById('tmagnet')
    input.select()
    var result = navigator.clipboard ? navigator.clipboard.writeText(input.value) : document.execCommand('copy')
    Promise.resolve(result).then(function () { setCopied(true) }).catch(function () { setStatus('No se pudo copiar el magnet.') })
  }
  return <section id="tdlg" className="open" role="dialog" aria-modal="true" aria-label="Fuente">
    <div className="box">
      <strong id="tname">{item.title}</strong>
      <span id="tmeta" className="meta">{item.description}</span>
      <p>Audio declarado: {evaluation.audio.map(function (e) { return ({ Spanish: 'Español', English: 'Inglés', Russian: 'Ruso' }[e.language] || e.language) + (e.variant === 'Spain' ? ' (España)' : e.variant === 'Latin America' ? ' (Latinoamérica)' : '') + (e.forced ? ' (forzados)' : '') + (e.origin === 'metadata' ? ' [archivo]' : ' [nombre]') }).join(', ') || 'sin confirmar'}. Subtítulos declarados: {evaluation.subtitles.map(function (e) { return ({ Spanish: 'Español', English: 'Inglés', Russian: 'Ruso' }[e.language] || e.language) + (e.variant === 'Spain' ? ' (España)' : e.variant === 'Latin America' ? ' (Latinoamérica)' : '') + (e.forced ? ' (forzados)' : '') + (e.origin === 'metadata' ? ' [archivo]' : ' [nombre]') }).join(', ') || 'sin confirmar'}.</p>
      <p>{evaluation.reasons.join(' · ')}</p>
      {pending && <div role="alert"><p>El nombre de la fuente no demuestra el contenido real ni que sus pistas sean utilizables. El idioma y los archivos pueden no corresponder a lo anunciado.</p><Button id="tconfirm" disabled={evaluation.state === 'incompatible'} onClick={function () { start(pending) }}>Continuar con esta fuente</Button><Button onClick={function () { document.getElementById(pending === 'play' ? 'tplay' : 'tdownload').focus(); setPending('') }}>Cancelar</Button></div>}
      {evaluation.state === 'incompatible' && <p>Esta fuente no cumple el idioma seleccionado. Selecciona «Cualquier idioma» para revisarla.</p>}
      <div>
        <Button id="tinspect" disabled={downloading || !!(inspection && inspection.loading)} onClick={inspect}>Inspeccionar metadata</Button>
        <p role="status">{inspection && (inspection.loading ? 'Consultando metadata…' : inspection.error || '')}</p>
        {inspection && inspection.data && <div>
          <p>Archivos encontrados. Los nombres de archivo no comprueban las pistas internas.</p>
          <ul>{inspection.data.files.map(function (file) {
            return <li key={file.id}>{file.path} · {fmtSize(file.length)}</li>
          })}</ul>
        </div>}
      </div>
      <input id="tmagnet" readOnly value={item.magnet} aria-label="Magnet" />
      <div className="row">{Object.keys(listNames).map(function (name) {
        var present = lists && lists[name].some(function (it) { return it.id.toLowerCase() === String(item.id).toLowerCase() })
        return <button key={name} id={{ favorites: 'tfavorite', downloaded: 'tdownloaded', wishlist: 'twishlist' }[name]} data-list={name}
          aria-pressed={!!present} disabled={!lists || busy} onClick={function () {
            setStatus('Guardando…')
            onToggle(name).then(setStatus).catch(function (error) { setStatus(error.message) })
          }}>{name === 'downloaded' ? (present ? 'Quitar marca de visto' : 'Marcar como visto') : (present ? 'Quitar de ' : 'Añadir a ') + listNames[name].toLowerCase()}</button>
      })}</div>
      <span id="tstatus" role="status" aria-live="polite">{status || (lists ? 'Visto es una marca manual.' : 'Selecciona un usuario para guardar tus listas.')}</span>
      <div className="row">
        <Button id="tplay" variant="primary" disabled={downloading || evaluation.state === 'incompatible'} onClick={function () {
          setPending('play')
        }}><svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.play}</svg>{downloading ? 'Preparando…' : 'Reproducir'}</Button>
        <button id="tdownload" disabled={downloading || evaluation.state === 'incompatible'} onClick={function () {
          setPending('download')
        }}>{downloading ? 'Enviando…' : 'Descargar'}</button>
        <button id="tcopy" onClick={copyMagnet}>{copied ? 'Copiado' : 'Copiar magnet'}</button>
        <Button id="tclose" variant="icon" className="dialog-close" aria-label="Cerrar fuente" onClick={onClose}>×</Button>
      </div>
    </div>
  </section>
}
