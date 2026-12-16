import React from 'react'
import { Button } from './Button.jsx'

export function AppHeader ({ view, type, typeSupported, onCatalog, onList, lists, profile, panel, onPanel, onPlay, children }) {
  function section (name, label) {
    var catalog = name === 'all' || name === 'movie' || name === 'series'
    var active = catalog ? view === 'catalog' && type === name : view === name
    return <Button variant="ghost" aria-current={active ? 'page' : undefined}
      disabled={catalog ? name !== 'all' && !typeSupported : !lists}
      onClick={function () { if (catalog) onCatalog(name); else onList(name) }}>{label}</Button>
  }
  var name = profile ? profile.name : 'Sin perfil'
  var color = profile ? profile.id.charCodeAt(0) % 4 : 0
  return <header>
    <div className="container header-row">
      <a className="brand" href="./" aria-label="TV Center · Inicio" onClick={function (e) {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        onCatalog('all')
      }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="3" width="20" height="15" rx="3" /><path d="M8 21h8M10 7l5 3.5-5 3.5z" fill="currentColor" /></svg>
        <span>TV Center</span>
      </a>
      <nav aria-label="Secciones">
        {section('all', 'Inicio')}
        {section('movie', 'Películas')}
        {section('series', 'Series')}
        {section('favorites', 'Mi lista')}
        {section('downloaded', 'Descargados')}
      </nav>
      <div className="header-search">
        <label className="sr-only" htmlFor="q">Buscar en el catálogo</label>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg>
        {children}
        <kbd aria-hidden="true">Ctrl K</kbd>
      </div>
      <div className="header-actions">
        <Button id="vopen" variant="icon" aria-label="Reproducir desde URL o magnet" title="Reproducir desde URL o magnet" onClick={onPlay}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m10 8 6 4-6 4z" /></svg>
        </Button>
        <Button id="settings" variant="icon" aria-label="Ajustes y fuentes" title="Ajustes y fuentes" aria-haspopup="dialog"
          aria-expanded={panel === 'settings'} onClick={function () { onPanel('settings') }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3m5 0h10M3 17h10m5 0h3" /><circle cx="8.5" cy="7" r="2.5" /><circle cx="15.5" cy="17" r="2.5" /></svg>
        </Button>
        <Button id="profile" variant="ghost" aria-label={'Usuario: ' + name} title={name} aria-haspopup="dialog"
          aria-expanded={panel === 'profile'} onClick={function () { onPanel('profile') }}>
          <span className={'avatar avatar-' + color}>{profile ? (Array.from(name)[0] || '?').toUpperCase() : '?'}</span>
          <span className="profile-name">{name}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </Button>
      </div>
    </div>
  </header>
}
