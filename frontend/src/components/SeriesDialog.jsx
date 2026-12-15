import React from 'react'
import { useDialogFocus } from '../dialog.js'

export function SeriesDialog ({ show, onPick, onClose }) {
  useDialogFocus('#edlg .episodes button', '.card, #q')
  var seasons = show.episodes.reduce(function (acc, e) {
    var last = acc[acc.length - 1]
    if (last && last.season === e.season) last.episodes.push(e)
    else acc.push({ season: e.season, episodes: [e] })
    return acc
  }, [])
  return <section id="edlg" className="open" role="dialog" aria-modal="true" aria-labelledby="ename">
    <div className="box">
      <strong id="ename">{show.title}</strong>
      {seasons.map(function (s) {
        return <div key={s.season} className="episodes">
          <span className="meta">Temporada {s.season}</span>
          {s.episodes.map(function (e) {
            return <button key={e.item.id} onClick={function () { onPick(e.item) }}>
              {e.episode ? 'Episodio ' + e.episode : 'Temporada completa'}<span className="meta">{e.item.title + ' · ' + e.item.description}</span>
            </button>
          })}
        </div>
      })}
      <div className="row"><button id="eclose" onClick={onClose}>Cerrar</button></div>
    </div>
  </section>
}
