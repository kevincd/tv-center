import React from 'react'
import { TitleCard } from './TitleCard.jsx'

// Destacados: TMDB weekly trending titles from /api/media/featured, one horizontal row above the catalog.
export function Featured ({ items, lists, onOpen, onSeen }) {
  return <section className="container featured" aria-labelledby="featured-title">
    <h2 id="featured-title">Destacados</h2>
    <div id="featured">{items.map(function (item) {
      var saved = lists && lists.downloaded.find(function (entry) { return entry.imdb === item.id })
      return <TitleCard key={item.id} item={item} imdb badges={{}} seen={!!saved} onOpen={onOpen} onSeen={onSeen && function () { onSeen(item, saved) }} />
    })}</div>
  </section>
}
