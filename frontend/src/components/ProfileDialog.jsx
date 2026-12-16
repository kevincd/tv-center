import { Input } from './Input.jsx'
import React, { useState } from 'react'
import { useDialogFocus } from '../dialog.js'

export function ProfileDialog ({ onSave, onClose }) {
  var [name, setName] = useState('')
  var [status, setStatus] = useState('')
  var [busy, setBusy] = useState(false)
  useDialogFocus('#pname', '#pnew')
  function save (event) {
    event.preventDefault()
    if (busy) return
    if (!name.trim()) { setStatus('Escribe un alias'); return }
    setBusy(true)
    setStatus('Guardando…')
    onSave(name.trim()).then(onClose).catch(function (error) {
      setStatus(error.message)
      setBusy(false)
    })
  }
  return <section id="pdlg" className="open" role="dialog" aria-modal="true" aria-labelledby="pheading">
    <form id="pform" onSubmit={save}>
      <strong id="pheading">Nuevo usuario anónimo</strong>
      <label htmlFor="pname">Alias (sin contraseña)</label>
      <Input id="pname" maxLength={40} required autoComplete="off" placeholder="Usuario 1" value={name} onChange={function (e) { setName(e.target.value) }} />
      <span>Los perfiles y sus listas son compartidos desde cualquier dispositivo o red, sin contraseña.</span>
      <span id="pstatus" role="status" aria-live="polite">{status}</span>
      <div className="row">
        <button id="psave" type="submit" disabled={busy}>Crear usuario</button>
        <button id="pcancel" type="button" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  </section>
}
