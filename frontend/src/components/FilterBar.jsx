import React from 'react'
import { Button } from './Button.jsx'
import { Chip } from './Chip.jsx'
import { Select } from './Select.jsx'

export function FilterBar ({ filters, type, typeSupported, genres, lang, languages, imdb, onChange, onSheet }) {
  var keys = Object.keys(genres), types = { all: 'Todos', movie: 'Películas', series: 'Series' }
  var extra = keys.slice(7)
  var active = [filters.genre, lang !== Object.keys(languages)[0], filters.quality, filters.order].filter(Boolean).length
  return <div id="filters" className="container">
    <div id="type" role="group" aria-label="Tipo">
      {Object.keys(types).map(function (key) {
        return <Button key={key} disabled={!typeSupported} aria-pressed={type === key}
          onClick={function () { onChange({ type: key }) }}>{types[key]}</Button>
      })}
    </div>
    <Button className="filters-button" aria-haspopup="dialog" onClick={onSheet}>Filtros{active ? ' · ' + active : ''}</Button>
    <div className="genres" role="group" aria-label="Géneros" aria-describedby={imdb ? 'catalog-scope' : undefined}>
      <Chip pressed={!filters.genre} onClick={function () { onChange({ genre: '' }) }}>Todos</Chip>
      {keys.slice(0, 7).map(function (key) {
        return <Chip key={key} pressed={filters.genre === key} onClick={function () { onChange({ genre: key }) }}>{genres[key]}</Chip>
      })}
      {extra.length > 0 && <Select aria-label="Más géneros" className={extra.includes(filters.genre) ? 'chip select selected' : 'chip select'} value={extra.includes(filters.genre) ? filters.genre : ''}
        onChange={function (e) { onChange({ genre: e.target.value }) }}>
        <option value="" disabled>Más…</option>
        {extra.map(function (key) { return <option key={key} value={key}>{genres[key]}</option> })}
      </Select>}
    </div>
    <div className="filter-selects">
      <label>Idioma <Select aria-label="Idioma" id="lang" value={lang} onChange={function (e) { onChange({ lang: e.target.value }) }}>
        <option value="all">Cualquiera</option>
        {Object.keys(languages).map(function (key) { return <option key={key} value={key}>{languages[key].label}</option> })}
        <option value="vose">VOSE</option>
      </Select></label>
      <label>Calidad <Select aria-label="Calidad" id="quality" value={filters.quality} onChange={function (e) { onChange({ quality: e.target.value }) }}>
        <option value="">Todas</option><option value="4k">4K</option><option>1080p</option><option>720p</option>
      </Select></label>
      <label>Orden <Select aria-label="Orden" id="order" aria-describedby={imdb ? 'catalog-scope' : undefined} value={filters.order || ''}
        onChange={function (e) { onChange({ order: e.target.value }) }}>
        <option value="">{imdb ? 'Populares' : 'De la fuente'}</option>
        <option value="rating">Mejor valoradas</option><option value="year">Más recientes</option><option value="title">A–Z</option>
      </Select></label>
    </div>
  </div>
}
