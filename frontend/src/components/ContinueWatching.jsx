import React, { useEffect, useState } from 'react'
import { posterFor } from '../catalog.js'
import { Button } from './Button.jsx'
import { Poster } from './TitleCard.jsx'

function ContinueCard ({ entry, wiki, onPlay, onOptions }) {
  var [poster, setPoster] = useState(entry.item.poster)
  useEffect(function () {
    var active = true
    posterFor(entry.item, wiki).then(function (url) { if (active) setPoster(url || null) })
    return function () { active = false }
  }, [entry.item.id, wiki])
  var p = entry.progress, percent = p.finished ? 0 : Math.round(100 * p.position / p.duration)
  return <article className="continue-card">
    <button type="button" className="card" aria-label={'Continuar ' + entry.title + ', ' + entry.episode + ', ' + entry.remaining} onClick={function () { onPlay(entry) }}>
      <span className="continue-thumb"><Poster key={poster} src={poster} title={entry.title} /></span>
      <span className="continue-info">
        <strong title={entry.title}>{entry.title}</strong>
        <small>{entry.episode}</small>
        <span className="progress"><span style={{ width: percent + '%' }} /></span>
        <small>{entry.remaining}</small>
      </span>
    </button>
    <Button variant="icon" className="card-options" aria-label={'Opciones de ' + entry.title} title="Opciones" onClick={function () { onOptions(entry) }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></svg>
    </Button>
  </article>
}

export function ContinueWatching ({ entries, wiki, onPlay, onOptions }) {
  return <section className="container continue" aria-labelledby="continue-title">
    <h2 id="continue-title">Continuar viendo</h2>
    <div id="continue" aria-busy={!entries}>{entries ? entries.map(function (entry) {
      return <ContinueCard key={entry.progress.id + '/' + entry.progress.file + (entry.progress.finished ? '/next' : '')} entry={entry} wiki={wiki} onPlay={onPlay} onOptions={onOptions} />
    }) : [0, 1, 2].map(function (n) { return <div key={n} className="continue-card skeleton" aria-hidden="true" /> })}</div>
  </section>
}
