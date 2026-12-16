import React, { useEffect, useState } from 'react'
import { filterReleases } from '../filters.js'
import { api } from '../api.js'
import { useDialogFocus } from '../dialog.js'

export function MediaDialog ({ item, lang, languages, quality, onReleases, onSelect, onClose }) {
  var [items, setItems] = useState([]), [status, setStatus] = useState('Cargando torrents…')
  var [attempt, setAttempt] = useState(0), [loading, setLoading] = useState(true)
  useDialogFocus('#mclose', '.card, #q')
  useEffect(function () {
    var active = true
    setLoading(true)
    setItems([])
    setStatus('Cargando torrents…')
    api('/api/media/' + encodeURIComponent(item.id) + '/torrents').then(function (data) {
      if (!active) return
      onReleases(item.id, data.items)
      setItems(data.items)
      setStatus(data.items.length ? '' : 'No hay torrents verificados para este título.')
    }).catch(function (error) {
      if (active) setStatus(error.message)
    }).then(function () { if (active) setLoading(false) })
    return function () { active = false }
  }, [item.id, attempt])
  var releases = filterReleases(items, lang, languages, quality)
  return <section id="mdlg" className="open" role="dialog" aria-modal="true" aria-label={'Torrents de ' + item.title}>
    <div className="box">
      <strong>{item.title + (item.year ? ' (' + item.year + ')' : '')}</strong>
      <span className="meta">{'IMDb ' + item.rating + '/10 · ' + item.votes.toLocaleString('es') + ' votos'}</span>
      {item.markingSeen && <strong>Elige una fuente y pulsa «Marcar como visto».</strong>}
      <span role="status" aria-live="polite">{status || (!releases.length && 'Sin torrents para el idioma y la calidad seleccionados.')}</span>
      <div className="row">
        <button disabled={loading} onClick={function () { setAttempt(attempt + 1) }}>Actualizar torrents</button>
        <button id="mclose" onClick={onClose}>Cerrar</button>
      </div>
      <div className="download-files">{releases.map(function (torrent) {
        return <button key={torrent.id} onClick={function () { onSelect(torrent) }}>{torrent.title}<br /><span className="meta">{torrent.description}</span></button>
      })}</div>
    </div>
  </section>
}
