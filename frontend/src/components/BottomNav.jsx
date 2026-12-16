import React from 'react'
import { icons } from './AppHeader.jsx'

// Phone-only (CSS) fixed navigation; the header keeps every destination on wider screens and on the TV.
export function BottomNav ({ view, type, lists, onCatalog, onList, onPlay }) {
  function item (label, icon, active, onClick, disabled) {
    return <button type="button" aria-current={active ? 'page' : undefined} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{icon}</svg><span>{label}</span>
    </button>
  }
  return <nav id="bottom-nav" aria-label="Navegación principal">
    {item('Inicio', icons.home, view === 'catalog' && type === 'all', function () { onCatalog('all') })}
    {item('Mi lista', icons.list, view === 'favorites', function () { onList('favorites') }, !lists)}
    {item('Descargas', <><path d="M12 4v11m-5-5 5 5 5-5" /><path d="M5 20h14" /></>, view === 'downloads', function () { onList('downloads') })}
    {item('Abrir URL', <><circle cx="12" cy="12" r="9" /><path d="m10 8 6 4-6 4z" /></>, false, onPlay)}
  </nav>
}
