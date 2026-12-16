import React, { useEffect } from 'react'

// Live region that always exists, so screen readers announce each confirmation; it hides itself after 5 s.
export function Toast ({ toast, onClose }) {
  useEffect(function () {
    if (!toast) return
    var timer = setTimeout(onClose, 5000)
    return function () { clearTimeout(timer) }
  }, [toast])
  return <div id="toast" role="status" aria-live="polite">
    {toast && <div className="toast">
      <span>{toast.message}</span>
      {toast.undo && <button type="button" onClick={function () { onClose(); toast.undo() }}>Deshacer</button>}
    </div>}
  </div>
}
