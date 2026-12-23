import React, { useState } from 'react'
import { useDialogFocus } from '../dialog.js'
import { Button } from './Button.jsx'
import { Chip } from './Chip.jsx'
import { Select } from './Select.jsx'

// Phone filters: edits a draft and applies it at once (Aplicar) or resets every filter but the type (Limpiar).
export function FilterSheet ({ filters, genres, lang, languages, imdb, onChange, onClose }) {
  var [draft, setDraft] = useState({ genre: filters.genre, lang: lang, quality: filters.quality, order: filters.order || '' })
  useDialogFocus('#fapply', '.filters-button')
  function set (patch) { setDraft(Object.assign({}, draft, patch)) }
  return <section id="fsheet" className="open" role="dialog" aria-modal="true" aria-labelledby="fsheet-title"
    onClick={function (e) { if (e.target === e.currentTarget) onClose() }}>
    <div className="sheet">
      <h2 id="fsheet-title">Filtros</h2>
      {imdb && <p id="sheet-scope" className="filter-scope">Género y orden se aplican a los títulos cargados.</p>}
      <Button variant="icon" className="dialog-close" aria-label="Cerrar filtros" onClick={onClose}>×</Button>
      {Object.keys(genres).length > 0 && <div className="genres" role="group" aria-label="Géneros" aria-describedby={imdb ? 'sheet-scope' : undefined}>
        <Chip pressed={!draft.genre} onClick={function () { set({ genre: '' }) }}>Todos</Chip>
        {Object.keys(genres).map(function (key) {
          return <Chip key={key} pressed={draft.genre === key} onClick={function () { set({ genre: key }) }}>{genres[key]}</Chip>
        })}
      </div>}
      <label>Idioma <Select aria-label="Idioma" value={draft.lang} onChange={function (e) { set({ lang: e.target.value }) }}>
        <option value="all">Cualquiera</option>
        {Object.keys(languages).map(function (key) { return <option key={key} value={key}>{languages[key].label}</option> })}
        <option value="vose">VOSE</option>
      </Select></label>
      <label>Calidad <Select aria-label="Calidad" value={draft.quality} onChange={function (e) { set({ quality: e.target.value }) }}>
        <option value="">Todas</option><option value="4k">4K</option><option>1080p</option><option>720p</option>
      </Select></label>
      <label>Orden <Select aria-label="Orden" aria-describedby={imdb ? 'sheet-scope' : undefined} value={draft.order} onChange={function (e) { set({ order: e.target.value }) }}>
        <option value="">{imdb ? 'Populares' : 'De la fuente'}</option>
        <option value="rating">Mejor valoradas</option><option value="year">Más recientes</option><option value="title">A–Z</option>
      </Select></label>
      <div className="sheet-actions">
        <Button onClick={function () { onChange({ genre: '', lang: '', quality: '', order: '' }); onClose() }}>Limpiar</Button>
        <Button id="fapply" variant="primary" onClick={function () {
          onChange(Object.assign({}, draft, { lang: draft.lang === Object.keys(languages)[0] ? '' : draft.lang, order: draft.order })) // defaults stay out of the URL and the count
          onClose()
        }}>Aplicar</Button>
      </div>
    </div>
  </section>
}
