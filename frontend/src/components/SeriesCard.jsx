import React, { useEffect, useState } from 'react'
import { posterFor } from '../catalog.js'

export function SeriesCard ({ show, lang, onOpen }) {
  var [poster, setPoster] = useState(undefined)
  useEffect(function () {
    var active = true
    setPoster(undefined)
    posterFor({ title: show.title, imdb: show.imdb }, lang).then(function (url) { if (active) setPoster(url) })
    return function () { active = false }
  }, [show.id, show.imdb, lang])
  var seasons = show.episodes.filter(function (e, i, all) { return !i || all[i - 1].season !== e.season }).length
  var meta = seasons + (seasons === 1 ? ' temporada' : ' temporadas') + ' · ' + show.episodes.length + ' torrents'
  return <div className={'card' + (poster === null ? ' txt' : '')} tabIndex={0} role="button" aria-label={show.title} onClick={function () { onOpen(show) }}>
    {poster === null ? <>
      <span className="name">{show.title}</span><span className="meta">{meta}</span>
    </> : <>
      <img loading="lazy" alt="" src={poster || undefined} onError={function () { setPoster(null) }} />
      <div className="t">{show.title}</div><div className="m">{meta}</div>
    </>}
  </div>
}
