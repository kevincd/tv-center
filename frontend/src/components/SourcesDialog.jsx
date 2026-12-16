import { Button } from './Button.jsx'
import { Input } from './Input.jsx'
import React, { useState } from 'react'
import { useDialogFocus } from '../dialog.js'

var fields = [
  ['name', 'Nombre', 'Mi fuente'],
  ['url', 'URL de búsqueda HTTPS con {q} (debe permitir CORS)', 'https://ejemplo.com/api/search?q={q}'],
  ['results', 'Ruta a la lista de resultados (vacío si la respuesta es la lista)', 'torrents'],
  ['hash', 'Campo infohash', 'infohash'],
  ['title', 'Campo nombre', 'name'],
  ['seeds', 'Campo seeds', 'seeders'],
  ['size', 'Campo tamaño en bytes (opcional)', 'size_bytes']
]

export function SourcesDialog ({ sources, onAdd, onRemove, onClose }) {
  var [form, setForm] = useState({ name: '', url: '', results: '', hash: '', title: '', seeds: '', size: '' })
  var [status, setStatus] = useState(''), [busy, setBusy] = useState(false)
  useDialogFocus('#sname', '#sopen')
  function run (promise, done) {
    setBusy(true)
    setStatus('Guardando…')
    promise.then(function () { setStatus(done); setBusy(false) }).catch(function (error) { setStatus(error.message); setBusy(false) })
  }
  return <section id="sdlg" className="open" role="dialog" aria-modal="true" aria-labelledby="sheading">
    <form id="sform" onSubmit={function (e) {
      e.preventDefault()
      if (!busy) run(onAdd(form).then(function () { setForm({ name: '', url: '', results: '', hash: '', title: '', seeds: '', size: '' }) }), 'Fuente añadida')
    }}>
      <strong id="sheading">Fuentes</strong>
      <span>The RarBg, YourBittorrent y torrents-csv son fijas. Las fuentes añadidas se comparten con todos los usuarios.</span>
      {sources.map(function (source) {
        return <div key={source.id} className="row">
          <span className="source-name">{source.name}</span>
          <button type="button" disabled={busy} onClick={function () { run(onRemove(source.id), 'Fuente eliminada') }}>Eliminar</button>
        </div>
      })}
      {fields.map(function (f) {
        return <label key={f[0]} htmlFor={'s' + f[0]}>{f[1]}
          <Input id={'s' + f[0]} autoComplete="off" placeholder={f[2]} required={f[0] !== 'results' && f[0] !== 'size'} value={form[f[0]]}
            onChange={function (e) { var next = Object.assign({}, form); next[f[0]] = e.target.value; setForm(next) }} />
        </label>
      })}
      <span id="sstatus" role="status" aria-live="polite">{status}</span>
      <div className="row">
        <button id="ssave" type="submit" disabled={busy}>Añadir fuente</button>
        <Button id="sclose" variant="icon" className="dialog-close" aria-label="Cerrar fuentes" onClick={onClose}>×</Button>
      </div>
    </form>
  </section>
}
