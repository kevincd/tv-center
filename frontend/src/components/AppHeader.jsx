import React from 'react'
import { Button } from './Button.jsx'

export var icons = {
  play: <path d="m9 5 11 7-11 7z" />,
  pause: <><path d="M8 5v14M16 5v14" /></>,
  refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1" /></>,
  restart: <path d="M6 5v14M19 5 9 12l10 7z" />,
  expand: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  shrink: <path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" />,
  tracks: <path d="M3 5h18v14H3zM7 11h4M14 11h3M7 15h7" />,
  link: <><path d="m10 13 4-4M8 15l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M13 18a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1" /></>,
  home: <><path d="M3 11 12 4l9 7" /><path d="M5 10v10h14V10" /></>,
  list: <path d="M6 3h12v18l-6-4-6 4z" />
}

export function AppHeader ({ view, type, typeSupported, onCatalog, onList, lists, profile, panel, onPanel, onPlay, children }) {
  function section (name, label, icon) {
    var catalog = name === 'all' || name === 'movie' || name === 'series'
    var active = catalog ? view === 'catalog' && type === name : view === name
    return <Button variant="ghost" aria-current={active ? 'page' : undefined} title={label}
      disabled={catalog ? name !== 'all' && !typeSupported : !lists}
      onClick={function () { if (catalog) onCatalog(name); else onList(name) }}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{icon}</svg><span className="nav-label">{label}</span>
    </Button>
  }
  var name = profile ? profile.name : 'Sin perfil'
  var color = profile ? profile.id.charCodeAt(0) % 4 : 0
  return <header>
    <div className="container header-row">
      <h1 className="brand-title"><a className="brand" href="./" aria-label="TV Center · Inicio" onClick={function (e) {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        onCatalog('all')
      }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="3" width="20" height="15" rx="3" /><path d="M8 21h8M10 7l5 3.5-5 3.5z" fill="currentColor" /></svg>
        <span>TV Center</span>
      </a></h1>
      <nav aria-label="Secciones">
        {section('all', 'Inicio', icons.home)}
        {section('movie', 'Películas', <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4" /></>)}
        {section('series', 'Series', <><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M8 21h8M12 17v4" /></>)}
        {section('favorites', 'Mi lista', icons.list)}
        {section('downloaded', 'Vistos', <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>)}
      </nav>
      <div className="header-search">
        <label className="sr-only" htmlFor="q">Buscar en el catálogo</label>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg>
        {children}
        <kbd aria-hidden="true">Ctrl K</kbd>
      </div>
      <div className="header-actions">
        <Button id="vopen" variant="icon" aria-label="Abrir URL o magnet" title="Abrir URL o magnet" onClick={onPlay}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{icons.link}</svg>
        </Button>
        <Button id="settings" variant="icon" aria-label="Ajustes y fuentes" title="Ajustes y fuentes" aria-haspopup="dialog"
          aria-expanded={panel === 'settings'} onClick={function () { onPanel('settings') }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3m5 0h10M3 17h10m5 0h3" /><circle cx="8.5" cy="7" r="2.5" /><circle cx="15.5" cy="17" r="2.5" /></svg>
        </Button>
        <Button id="profile" variant="ghost" title={name} aria-haspopup="dialog"
          aria-expanded={panel === 'profile'} onClick={function () { onPanel('profile') }}>
          <span aria-hidden="true" className={'avatar avatar-' + color}>{profile ? (Array.from(name)[0] || '?').toUpperCase() : '?'}</span>
          <span className="sr-only">Usuario: </span><span className="profile-name">{name}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </Button>
      </div>
    </div>
  </header>
}
