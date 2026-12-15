import React, { useEffect, useState } from 'react'
import { posterFor, titleOf } from '../catalog.js'
import { webtorUrl } from '../media.js'

export function TorrentCard ({ item, wiki, progress, onOpen }) {
  var [poster, setPoster] = useState(undefined)
  useEffect(function () {
    var active = true
    setPoster(undefined)
    posterFor(item, wiki).then(function (url) { if (active) setPoster(url) })
    return function () { active = false }
  }, [item.id, item.title, item.imdb, item.poster, wiki])
  var bar = progress && <span className="progress" title={progress.finished ? 'Visto' : 'Visto ' + Math.round(100 * progress.position / progress.duration) + '%'}>
    <span style={{ width: (progress.finished ? 100 : Math.round(100 * progress.position / progress.duration)) + '%' }} />
  </span>
  return <div className={'card' + (poster === null ? ' txt' : '')} tabIndex={0} role="link" title="Abrir en Webtor" onClick={function () { location.assign(webtorUrl(item.magnet)) }}>
    {poster === null ? <>
      <span className="name">{item.title}</span><span className="meta">{item.description}</span>{bar}
    </> : <>
      <img loading="lazy" alt="" src={poster || undefined} onError={function () { setPoster(null) }} />{bar}
      <div className="t">{item.name ? item.name + (item.year ? ' ' + item.year : '') : titleOf(item.title) || item.title}</div><div className="m">{item.description}</div>
    </>}
    <button className="card-options" onClick={function (e) { e.stopPropagation(); onOpen(item) }} aria-label={'Opciones de ' + item.title}>Opciones</button>
  </div>
}
