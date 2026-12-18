import { Input } from './Input.jsx'
import React, { useState } from 'react'
import { api } from '../api.js'
import { useDialogFocus } from '../dialog.js'
import { saveLogin } from '../media.js'

export function LoginDialog ({ onClose }) {
  var [user, setUser] = useState('')
  var [password, setPassword] = useState('')
  var [status, setStatus] = useState('')
  var [busy, setBusy] = useState(false)
  useDialogFocus('#luser', '#q')
  function login (event) {
    event.preventDefault()
    if (busy) return
    if (!user.trim() || !password) { setStatus('Escribe usuario y contraseña'); return }
    setBusy(true)
    setStatus('Comprobando…')
    saveLogin(user.trim(), password)
    api('/api/languages').then(function () { location.reload() }).catch(function (error) {
      if (error.status === 401) saveLogin('', '')
      setStatus(error.status === 401 ? 'Usuario o contraseña incorrectos.' : error.message)
      setBusy(false)
      setTimeout(function () { document.querySelector('#lpass').focus() }) // Entrar was disabled while checking
    })
  }
  return <section id="ldlg" className="open" role="dialog" aria-modal="true" aria-labelledby="lheading">
    <form id="lform" onSubmit={login}>
      <strong id="lheading">Iniciar sesión</strong>
      <label htmlFor="luser">Usuario</label>
      <Input id="luser" required autoComplete="username" value={user} onChange={function (e) { setUser(e.target.value) }} />
      <label htmlFor="lpass">Contraseña</label>
      <Input id="lpass" type="password" required autoComplete="current-password" value={password} onChange={function (e) { setPassword(e.target.value) }} />
      <span>Se guarda en este dispositivo. Los vídeos no se pueden reproducir a través del dominio público.</span>
      <span id="lstatus" role="status" aria-live="polite">{status}</span>
      <div className="row">
        <button id="lsave" type="submit" disabled={busy}>Entrar</button>
        <button id="lcancel" type="button" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  </section>
}
