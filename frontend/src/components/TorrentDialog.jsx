import React, { useState } from 'react'
import { Button } from './Button.jsx'
import { icons } from './AppHeader.jsx'
import { listNames } from '../api.js'
import { useDialogFocus } from '../dialog.js'

export function TorrentDialog ({ item, lists, busy, onToggle, onDownload, onPlay, onClose }) {
  var [downloading, setDownloading] = useState(false)
  var [copied, setCopied] = useState(false)
  var [status, setStatus] = useState('')
  useDialogFocus('#tplay', '.card, #q')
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
        <Button id="tplay" variant="primary" disabled={downloading} onClick={function () {
          setDownloading(true)
          setStatus('Preparando reproducción…')
          onPlay(item).catch(function (error) { setStatus(error.message); setDownloading(false) })
        }}><svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">{icons.play}</svg>{downloading ? 'Preparando…' : 'Reproducir'}</Button>
        <button id="tdownload" disabled={downloading} onClick={function () {
          setDownloading(true)
          setStatus('Enviando fuente…')
          onDownload(item).catch(function (error) { setStatus(error.message); setDownloading(false) })
        }}>{downloading ? 'Enviando…' : 'Descargar'}</button>
        <button id="tcopy" onClick={copyMagnet}>{copied ? 'Copiado' : 'Copiar magnet'}</button>
        <Button id="tclose" variant="icon" className="dialog-close" aria-label="Cerrar fuente" onClick={onClose}>×</Button>
      </div>
    </div>
  </section>
}
