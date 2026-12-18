import React, { useEffect, useState } from 'react'
import { catalogMatch, posterFor, titleOf } from '../catalog.js'
import { Badge } from './Badge.jsx'
import { Button } from './Button.jsx'

export function Poster ({ src, title, priority }) {
  var [state, setState] = useState('loading')
  if (src === null || state === 'error') {
    var color = 0
    for (var i = 0; i < title.length; i++) color = (color * 31 + title.charCodeAt(i)) % 4
    return <span className={'poster-fallback poster-' + color} aria-hidden="true">{title}</span>
  }
  var responsive = /^https:\/\/images\.metahub\.space\/poster\/small\/tt\d+\/img$/.test(src)
  return <>
    {src && <img src={src} alt="" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : undefined} decoding="async"
      srcSet={responsive ? src + ' 300w, ' + src.replace('/small/', '/medium/') + ' 500w' : undefined}
      sizes={responsive ? '200px' : undefined} onLoad={function () { setState('loaded') }} onError={function () { setState('error') }} />}
    {state === 'loading' && <span className="poster-loading" />}
  </>
}

export function TitleCard ({ item, imdb, wiki, progress, onOpen, seen, onSeen, badges, priority }) {
  var [poster, setPoster] = useState(item.poster), [meta, setMeta] = useState()
  useEffect(function () {
    if (imdb) return
    var active = true
    setMeta(undefined)
    setPoster(item.poster)
    catalogMatch(item).then(function (value) { if (active) setMeta(value) })
    posterFor(item, wiki).then(function (url) { if (active) setPoster(url || null) })
    return function () { active = false }
  }, [imdb, item.id, item.title, item.imdb, item.poster, wiki])
  var clean = imdb ? item.title : titleOf(item.title)
  var year = item.year || (!imdb && (clean.match(/ (19\d\d|20\d\d)$/) || [])[1]) || (meta && parseInt(meta.releaseInfo, 10))
  var title = imdb ? item.titleEs || item.title : item.name || clean.replace(/ (19\d\d|20\d\d)$/, '') || item.title
  var type = imdb ? item.type : meta && meta.type
  var label = { movie: 'Película', series: 'Serie' }[type] || (meta === undefined ? 'Identificando…' : 'Sin identificar')
  var rating = imdb ? item.rating : meta && +meta.imdbRating
  var action = (seen ? 'Quitar marca de visto de ' : 'Marcar como visto ') + title
  var src = imdb ? item.poster || null : poster
  var percent = progress && (progress.finished ? 100 : Math.round(100 * progress.position / progress.duration))
  return <article className="title-card">
    <button type="button" className="card" aria-label={'Abrir ficha de ' + title + (rating > 0 ? ', nota ' + rating.toFixed(1) : '') + (seen ? ', visto' : '')} aria-describedby={'meta-' + item.id} onClick={function () { onOpen(item) }}>
      <Poster key={src} src={src} title={title} priority={priority} />
      {seen && <span className="poster-seen" aria-hidden="true"><Badge>✓ Visto</Badge></span>}
      <span className="poster-badges" aria-hidden="true">
        {badges.quality && <Badge>{badges.quality}</Badge>}
        {badges.language && <Badge>{badges.language}</Badge>}
        {rating > 0 && <Badge className="rating">★ {rating.toFixed(1)}</Badge>}
      </span>
      <span className="poster-play" aria-hidden="true"><svg viewBox="0 0 56 56"><path d="M22 16v24l18-12z" /></svg></span>
      {progress && <span className="progress" title={'Visto ' + percent + '%'}><span style={{ width: percent + '%' }} /></span>}
    </button>
    <div className="title-info">
      <div><strong title={title}>{title}</strong><small id={'meta-' + item.id}>{label + (year ? ' · ' + year : '')}</small></div>
      <Button variant="icon" className="card-options" aria-label={action} aria-pressed={seen} disabled={!onSeen}
        title={onSeen ? action : 'Selecciona un perfil para marcar como visto'} onClick={onSeen}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m7 12 3 3 7-7" /></svg>
      </Button>
    </div>
  </article>
}
