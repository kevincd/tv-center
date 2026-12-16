import React from 'react'
import { useDialogFocus } from '../dialog.js'
import { Button } from './Button.jsx'

export function HeaderPanel ({ title, initial, trigger, onClose, children }) {
  useDialogFocus(initial, trigger)
  return <section id="hpanel" className="open" role="dialog" aria-modal="true" aria-labelledby="htitle"
    onClick={function (e) { if (e.target === e.currentTarget) onClose() }}>
    <div className="header-panel">
      <h2 id="htitle">{title}</h2>
      {children}
      <Button variant="icon" className="dialog-close" aria-label="Cerrar panel" onClick={onClose}>×</Button>
    </div>
  </section>
}
