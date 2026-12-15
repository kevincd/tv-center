import React, { useState } from 'react'

export function MediaCard ({ item, onOpen }) {
  var [failed, setFailed] = useState(false)
  var poster = item.poster && !failed
  var description = (item.type === 'movie' ? 'Película' : 'Serie') + (item.year ? ' · ' + item.year : '') + ' · IMDb ' + item.rating + '/10'
  return <div className={'card' + (poster ? '' : ' txt')} tabIndex={0} role="button" aria-label={item.title + ' · Ver torrents'} onClick={function () { onOpen(item) }}>
    {poster ? <>
      <img loading="lazy" src={item.poster} alt="" onError={function () { setFailed(true) }} />
      <div className="t">{item.title}</div><div className="m">{description}</div>
    </> : <><span className="name">{item.title}</span><span className="meta">{description}</span></>}
    <button className="card-options" onClick={function (event) { event.stopPropagation(); onOpen(item) }} aria-label={'Ver torrents de ' + item.title}>Ver torrents</button>
  </div>
}
