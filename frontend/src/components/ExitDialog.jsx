import React, { useState } from 'react'
import { useDialogFocus } from '../dialog.js'
import { Button } from './Button.jsx'

export function ExitDialog ({ onClose }) {
  var [status, setStatus] = useState('')
  useDialogFocus('#xstay', '#q')
  return <section id="xdlg" className="open" role="dialog" aria-modal="true" aria-labelledby="xheading">
    <div className="exit-box">
      <h2 id="xheading">¿Quieres salir de TV Center?</h2>
      <p>Podrás volver a abrir la app para continuar.</p>
      <div className="row">
        <Button id="xstay" variant="primary" onClick={onClose}>Seguir aquí</Button>
        <Button id="xleave" onClick={function () {
          try { tizen.application.getCurrentApplication().hide(); onClose() } catch (error) { setStatus('No se pudo salir de la app. Inténtalo de nuevo.') }
        }}>Salir</Button>
      </div>
      {status && <p role="alert">{status}</p>}
    </div>
  </section>
}
