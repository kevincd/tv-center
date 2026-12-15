import assert from 'node:assert/strict'
import test from 'node:test'
import { episodeOf, fmtSize, groupSeries, keep, magnetFor, posterFor, searchTorrents, titleOf } from './src/catalog.js'

const realFetch = globalThis.fetch
const hash = 'a'.repeat(40)
test.afterEach(() => { globalThis.fetch = realFetch })

function mockJSON(data) {
  const calls = []
  globalThis.fetch = url => { calls.push(new URL(url)); return Promise.resolve({ json: () => Promise.resolve(data) }) }
  return calls
}

test('title cleanup, sizes and magnet construction preserve the torrent model', () => {
  assert.equal(titleOf('The.Matrix.1999.1080p.BluRay.x264.Castellano.mkv'), 'The Matrix 1999')
  assert.equal(fmtSize(1024 ** 3), '1.0 GB')
  const magnet = new URL(magnetFor(hash, 'Movie & title'))
  assert.equal(magnet.searchParams.get('xt'), 'urn:btih:' + hash)
  assert.equal(magnet.searchParams.get('dn'), 'Movie & title')
  assert.equal(magnet.searchParams.getAll('tr').length, 3)
})

test('all sources keep minimum seeds and the existing language marker rules', () => {
  for (const source of ['rarbg', 'ybt', 'csv']) {
    assert.equal(keep({ title: 'Movie Castellano', seeds: 4 }, { source, lang: 'all', minSeeds: 5 }), false)
    assert.equal(keep({ title: 'Movie Castellano', seeds: 5 }, { source, lang: 'es', minSeeds: 5 }), true)
    assert.equal(keep({ title: 'Movie Spanish Latino', seeds: 10 }, { source, lang: 'es', minSeeds: 5 }), false)
    assert.equal(keep({ title: 'Movie English', seeds: 10 }, { source, lang: 'en', minSeeds: 5 }), true)
  }
  assert.equal(keep({ title: 'Movie', seeds: 10 }, { source: 'rarbg', lang: 'es', minSeeds: 5 }), true)
  assert.equal(keep({ title: 'Movie', seeds: 10 }, { source: 'csv', lang: 'es', minSeeds: 5 }), false)
})

test('RarBg browses an empty query with server language/seeds and normalizes metadata', async () => {
  const calls = mockJSON({ results: [{ infoHash: hash, name: 'Movie Castellano', magnet: 'magnet:test', seeders: 10, size: 1024, imdb: 'tt0133093' }] })
  const items = await searchTorrents({ source: 'rarbg', lang: 'es', minSeeds: 5, query: '' })
  assert.equal(calls[0].searchParams.get('q'), '')
  assert.equal(calls[0].searchParams.get('language'), 'Spanish')
  assert.equal(calls[0].searchParams.get('min_seeders'), '5')
  assert.deepEqual(items[0], { id: hash, title: 'Movie Castellano', description: '1.0 KB · 10 seeds', magnet: 'magnet:test', seeds: 10, imdb: 'tt0133093' })
})

test('YourBittorrent uses the language fallback query and filters low-seed releases', async () => {
  const calls = mockJSON({ results: [
    { infohash: hash, name: 'Movie English', magnet: 'magnet:test', seeds: 10, size_bytes: 2048 },
    { infohash: 'b'.repeat(40), name: 'Other English', seeds: 1 }
  ] })
  const items = await searchTorrents({ source: 'ybt', lang: 'en', minSeeds: 5, query: '' })
  assert.equal(calls[0].searchParams.get('q'), 'english')
  assert.deepEqual(items, [{ id: hash, title: 'Movie English', description: '2.0 KB · 10 seeds', magnet: 'magnet:test', seeds: 10 }])
})

test('CSV searches castellano/all fallbacks and builds magnets from infohash', async () => {
  const calls = mockJSON({ torrents: [{ infohash: hash, name: 'Movie Castellano', seeders: 10, size_bytes: 1024 }] })
  const items = await searchTorrents({ source: 'csv', lang: 'es', minSeeds: 5, query: '' })
  assert.equal(calls[0].searchParams.get('q'), 'castellano')
  assert.equal(new URL(items[0].magnet).searchParams.get('xt'), 'urn:btih:' + hash)
  await searchTorrents({ source: 'csv', lang: 'all', minSeeds: 5, query: '' })
  assert.equal(calls[1].searchParams.get('q'), '1080p')
})

test('poster resolution falls back to the selected Wikipedia language and caches the resolved URL', async () => {
  const calls = []
  globalThis.fetch = url => {
    calls.push(url)
    const data = url.includes('wikipedia.org') ? { query: { pages: { one: { index: 1, description: 'película', thumbnail: { source: 'https://images.test/poster.jpg' } } } } } : { metas: [] }
    return Promise.resolve({ json: () => Promise.resolve(data) })
  }
  const item = { id: hash, title: 'Unique Poster Movie 2020' }
  assert.equal(await posterFor(item, 'es'), 'https://images.test/poster.jpg')
  assert.ok(calls.some(url => url.startsWith('https://es.wikipedia.org/')))
  const count = calls.length
  assert.equal(await posterFor(item, 'es'), 'https://images.test/poster.jpg')
  assert.equal(calls.length, count)
})

test('Russian filters RarBg on the server and other sources by RUS or Cyrillic markers', async () => {
  const calls = mockJSON({ results: [{ infoHash: hash, name: 'Whalefall [2026, WEB-DL 1080p] Dub', magnet: 'magnet:test', seeders: 10, size: 1024 }] })
  assert.equal((await searchTorrents({ source: 'rarbg', lang: 'ru', minSeeds: 5, query: '' })).length, 1)
  assert.equal(calls[0].searchParams.get('language'), 'Russian')
  const ybt = mockJSON({ results: [
    { infohash: hash, name: 'Слово пацана S01 WEB-DL', seeds: 10 },
    { infohash: 'b'.repeat(40), name: 'Movie.2026.1080p.RUS.ENG', seeds: 10 },
    { infohash: 'c'.repeat(40), name: 'Movie.2026.1080p.Castellano', seeds: 10 },
    { infohash: 'd'.repeat(40), name: 'Trust 2026 1080p', seeds: 10 }
  ] })
  const items = await searchTorrents({ source: 'ybt', lang: 'ru', minSeeds: 5, query: '' })
  assert.equal(ybt[0].searchParams.get('q'), 'rus')
  assert.deepEqual(items.map(it => it.id), [hash, 'b'.repeat(40)])
  assert.equal(titleOf('Слово пацана 2023 WEB-DL 1080p'), 'Слово пацана 2023')
  assert.equal(titleOf('Whalefall [2026, USA, thriller, WEB-DL 1080p] Dub (MovieDalen) + Original Eng + Sub (Rus, Eng)'), 'Whalefall 2026')
})

test('Russian posters fall back to Russian Wikipedia', async () => {
  const calls = []
  globalThis.fetch = url => {
    calls.push(url)
    const data = url.includes('wikipedia.org') ? { query: { pages: { one: { index: 1, description: 'российский телесериал 2023 года', thumbnail: { source: 'https://images.test/ru.jpg' } } } } } : { metas: [] }
    return Promise.resolve({ json: () => Promise.resolve(data) })
  }
  assert.equal(await posterFor({ id: hash, title: 'Слово пацана 2023 WEB-DL' }, 'ru'), 'https://images.test/ru.jpg')
  assert.ok(calls.some(url => url.startsWith('https://ru.wikipedia.org/')))
})

test('custom sources fill {q}, follow nested fields, drop invalid hashes and build their own magnets', async () => {
  const calls = mockJSON({ data: { items: [
    { info: { hash: hash.toUpperCase() }, name: 'Movie Castellano', stats: { seeders: '12.7' }, bytes: 1024 },
    { info: { hash: 'not-a-hash' }, name: 'Bad Castellano', stats: { seeders: 50 } },
    { info: { hash: 'b'.repeat(40) }, name: 'Low Castellano', stats: { seeders: 1 } }
  ] } })
  const custom = { url: 'https://api.example/search?q={q}&limit=50', results: 'data.items', hash: 'info.hash', title: 'name', seeds: 'stats.seeders', size: 'bytes' }
  const items = await searchTorrents({ source: 'custom-id', custom, lang: 'es', minSeeds: 5, query: '' })
  assert.equal(calls[0].href, 'https://api.example/search?q=castellano&limit=50')
  assert.deepEqual(items.map(it => [it.id, it.seeds, it.description]), [[hash, 12, '1.0 KB · 12 seeds']])
  assert.equal(new URL(items[0].magnet).searchParams.get('xt'), 'urn:btih:' + hash)
  mockJSON([{ h: hash, n: 'Root English', s: 9 }])
  assert.equal((await searchTorrents({ source: 'x', custom: { ...custom, results: '', hash: 'h', title: 'n', seeds: 's', size: '' }, lang: 'en', minSeeds: 5, query: 'root' })).length, 1)
})

test('RarBg falls back to the Worker proxy with the same query when the direct request fails', async () => {
  const calls = []
  globalThis.fetch = url => {
    calls.push(new URL(url))
    if (calls.length === 1) return Promise.reject(new TypeError('Failed to fetch'))
    return Promise.resolve({ json: () => Promise.resolve({ results: [{ infoHash: hash, name: 'Movie', magnet: 'magnet:test', seeders: 10, size: 1024 }] }) })
  }
  const items = await searchTorrents({ source: 'rarbg', proxy: 'https://api.example/api/rarbg', lang: 'es', minSeeds: 5, query: 'odisea' })
  assert.equal(calls[1].origin + calls[1].pathname, 'https://api.example/api/rarbg')
  assert.equal(calls[1].search, calls[0].search)
  assert.equal(items.length, 1)
  globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
  await assert.rejects(searchTorrents({ source: 'rarbg', lang: 'es', minSeeds: 5, query: '' }))
})

test('series names parse season/episode formats and group by show', async () => {
  assert.deepEqual(episodeOf('The.Bear.S02E05.1080p.WEB.x264'), { season: 2, episode: 5 })
  assert.deepEqual(episodeOf('The Bear 2x07 720p'), { season: 2, episode: 7 })
  assert.deepEqual(episodeOf('The Bear [HDTV 720p][Cap.1012][AC3 Castellano]'), { season: 10, episode: 12 })
  assert.deepEqual(episodeOf('The Bear - Temporada 3 [1080p]'), { season: 3, episode: 0 })
  assert.deepEqual(episodeOf('The.Bear.S01.COMPLETE.1080p'), { season: 1, episode: 0 })
  assert.equal(episodeOf('The.Matrix.1999.1080p.x264'), null)
  const shows = groupSeries([
    { id: '1', title: 'The.Bear.S02E05.1080p', seeds: 5 },
    { id: '2', title: 'The Matrix 1999 1080p', seeds: 50 },
    { id: '3', title: 'The Bear - Temporada 1 [1080p]', seeds: 9 },
    { id: '4', title: 'The Bear [HDTV][Cap.205]', seeds: 20 },
    { id: '5', title: 'Shogun 1x02 720p', seeds: 1 }
  ])
  assert.deepEqual(shows.map(s => s.title), ['The Bear', 'Shogun'])
  assert.deepEqual(shows[0].episodes.map(e => e.item.id), ['3', '4', '1'])
  assert.equal(titleOf('Shogun 1x02 720p'), 'Shogun')
  assert.equal(titleOf('The Bear S01e01-08 byMe7alh'), 'The Bear')
  const calls = mockJSON({ results: [] })
  await searchTorrents({ source: 'rarbg', category: 'tv', lang: 'es', minSeeds: 5, query: '' })
  assert.equal(calls[0].searchParams.get('category'), 'tv')
})
