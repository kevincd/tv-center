import { releaseBadges, catalogMetadata, catalogPage, filterReleases, filterUrl, parseReleaseName, evaluateSource, rankSources, readFilters, audioOptions, bestSource, sortSources } from './src/filters.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { favoriteItems, continueItems, fmtSize, keep, libraryItem, magnetFor, metadataFor, posterFor, searchTorrents, titleOf } from './src/catalog.js'
import { spanishSubtitle } from './src/releases.js'
import languages from '../backend/languages.mjs'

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
    assert.equal(keep({ title: 'Movie Castellano', seeds: 4 }, { source, lang: 'all', languages, minSeeds: 5 }), false)
    assert.equal(keep({ title: 'Movie Castellano', seeds: 5 }, { source, lang: 'Spanish', languages, minSeeds: 5 }), true)
    assert.equal(keep({ title: 'Movie Spanish Latino', seeds: 10 }, { source, lang: 'Spanish', languages, minSeeds: 5 }), false)
    assert.equal(keep({ title: 'Movie English', seeds: 10 }, { source, lang: 'English', languages, minSeeds: 5 }), true)
  }
  assert.equal(keep({ title: 'Movie', seeds: 10 }, { source: 'rarbg', lang: 'Spanish', languages, minSeeds: 5 }), true)
  assert.equal(keep({ title: 'Movie', seeds: 10 }, { source: 'rarbg', lang: 'English', languages, minSeeds: 5 }), true)
  assert.equal(keep({ title: 'Movie', seeds: 10 }, { source: 'csv', lang: 'Spanish', languages, minSeeds: 5 }), false)
})

test('RarBg browses an empty query with server language/seeds and normalizes metadata', async () => {
  const calls = mockJSON({ results: [{ infoHash: hash, name: 'Movie Castellano', magnet: 'magnet:test', seeders: 10, size: 1024, imdb: 'tt0133093' }] })
  const items = await searchTorrents({ source: 'rarbg', lang: 'Spanish', languages, minSeeds: 5, query: '' })
  assert.equal(calls[0].searchParams.get('q'), '')
  assert.equal(calls[0].searchParams.get('language'), 'Spanish')
  assert.equal(calls[0].searchParams.get('min_seeders'), '5')
  assert.deepEqual(items[0], { id: hash, title: 'Movie Castellano', description: '1.0 KB · 10 seeds', magnet: 'magnet:test', seeds: 10, size: 1024, imdb: 'tt0133093' })
})

test('YourBittorrent uses the language fallback query and filters low-seed releases', async () => {
  const calls = mockJSON({ results: [
    { infohash: hash, name: 'Movie English', magnet: 'magnet:test', seeds: 10, size_bytes: 2048 },
    { infohash: 'b'.repeat(40), name: 'Other English', seeds: 1 }
  ] })
  const items = await searchTorrents({ source: 'ybt', lang: 'English', languages, minSeeds: 5, query: '' })
  assert.equal(calls[0].searchParams.get('q'), 'english')
  assert.deepEqual(items, [{ id: hash, title: 'Movie English', description: '2.0 KB · 10 seeds', magnet: 'magnet:test', seeds: 10, size: 2048 }])
})

test('type is sent to RarBg and YourBittorrent in the query without filtering returned content', async () => {
  for (const [source, categories] of [['rarbg', ['movies,tv', 'movies', 'tv']], ['ybt', [null, '1', '3']]]) {
    for (const [i, type] of ['all', 'movie', 'series'].entries()) {
      const calls = mockJSON({ results: [{ infoHash: hash, infohash: hash, name: 'Unidentified release', seeders: 10, seeds: 10, size: 1024, size_bytes: 1024 }] })
      const items = await searchTorrents({ source, type, lang: 'all', languages, minSeeds: 5, query: 'release & test' })
      assert.equal(calls.length, 1, 'source search must not wait for or depend on Cinemeta')
      assert.equal(calls[0].searchParams.get('category'), categories[i])
      assert.equal(calls[0].searchParams.get('q'), 'release & test')
      assert.equal(items.length, 1, 'unidentified results from the source must stay visible')
    }
  }
})

test('sources without category support retain their query and results when type is provided', async () => {
  let calls = mockJSON({ torrents: [{ infohash: hash, name: 'Unknown recording', seeders: 10, size_bytes: 1024 }] })
  const options = { type: 'movie', lang: 'all', languages, minSeeds: 5, query: 'recording' }
  assert.equal((await searchTorrents({ ...options, source: 'csv' })).length, 1)
  assert.equal(calls[0].href, 'https://torrents-csv.com/service/search?size=250&q=recording')
  calls = mockJSON([{ h: hash, n: 'Unknown recording', s: 10 }])
  const custom = { url: 'https://custom.example/search?q={q}', results: '', hash: 'h', title: 'n', seeds: 's' }
  assert.equal((await searchTorrents({ ...options, source: 'custom', custom })).length, 1)
  assert.equal(calls[0].href, 'https://custom.example/search?q=recording')
})

test('RarBg preserves the selected category when retrying through the Worker proxy', async () => {
  const calls = []
  globalThis.fetch = url => {
    calls.push(new URL(url))
    if (calls.length === 1) return Promise.reject(new TypeError('DNS blocked'))
    return Promise.resolve({ json: () => Promise.resolve({ results: [] }) })
  }
  await searchTorrents({ source: 'rarbg', type: 'series', proxy: 'https://api.example/api/rarbg', lang: 'Spanish', languages, minSeeds: 5, query: '' })
  assert.equal(calls[0].searchParams.get('category'), 'tv')
  assert.equal(calls[1].search, calls[0].search)
})

test('source timeouts cover stalled response bodies, including browsers without AbortController', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const controller = globalThis.AbortController
  t.after(() => { globalThis.AbortController = controller })
  for (const supportsAbort of [true, false]) {
    globalThis.AbortController = supportsAbort ? controller : undefined
    for (const source of ['rarbg', 'ybt', 'csv', 'custom']) {
      let signal
      globalThis.fetch = (url, options) => {
        signal = options && options.signal
        return Promise.resolve({ json: () => new Promise(() => {}) })
      }
      const custom = { url: 'https://custom.example/?q={q}', results: '', hash: 'hash', title: 'title', seeds: 'seeds' }
      const pending = searchTorrents({ source, custom, lang: 'all', languages, minSeeds: 5, query: 'test' })
      const rejected = assert.rejects(pending, /tardó demasiado/)
      t.mock.timers.tick(7999)
      if (supportsAbort) assert.equal(signal.aborted, false)
      t.mock.timers.tick(1)
      await rejected
      if (supportsAbort) assert.equal(signal.aborted, true)
    }
  }
})

test('RarBg retries a stalled direct connection through the proxy after four seconds', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  globalThis.fetch = (url, options) => {
    calls.push({ url: new URL(url), signal: options.signal })
    if (calls.length === 1) return new Promise(() => {})
    return Promise.resolve({ json: () => Promise.resolve({ results: [] }) })
  }
  const pending = searchTorrents({ source: 'rarbg', type: 'series', proxy: 'https://api.example/api/rarbg', lang: 'all', languages, minSeeds: 5, query: 'test' })
  t.mock.timers.tick(3999)
  assert.equal(calls.length, 1)
  t.mock.timers.tick(1)
  assert.deepEqual(await pending, [])
  assert.equal(calls.length, 2)
  assert.equal(calls[0].signal.aborted, true)
  assert.equal(calls[1].url.origin, 'https://api.example')
  assert.equal(calls[1].url.search, calls[0].url.search)
})

test('RarBg also bounds a stalled proxy and preserves results when language discovery times out', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  globalThis.fetch = () => new Promise(() => {})
  const options = { source: 'rarbg', lang: 'all', languages, minSeeds: 5, query: 'test' }
  const failed = assert.rejects(searchTorrents({ ...options, proxy: 'https://api.example/api/rarbg' }), /tardó demasiado/)
  t.mock.timers.tick(4000)
  await new Promise(setImmediate)
  t.mock.timers.tick(8000)
  await failed

  globalThis.fetch = url => new URL(url).searchParams.has('language') ? new Promise(() => {}) :
    Promise.resolve({ json: () => Promise.resolve({ results: [{ infoHash: hash, name: 'Movie Castellano', seeders: 10 }] }) })
  const partial = searchTorrents({ ...options, lang: 'Spanish', includeUnknown: true })
  await new Promise(setImmediate)
  t.mock.timers.tick(8000)
  assert.equal((await partial)[0].id, hash)
})

test('CSV searches castellano/all fallbacks and builds magnets from infohash', async () => {
  const calls = mockJSON({ torrents: [{ infohash: hash, name: 'Movie Castellano', seeders: 10, size_bytes: 1024 }] })
  const items = await searchTorrents({ source: 'csv', lang: 'Spanish', languages, minSeeds: 5, query: '' })
  assert.equal(calls[0].searchParams.get('q'), 'castellano')
  assert.equal(new URL(items[0].magnet).searchParams.get('xt'), 'urn:btih:' + hash)
  await searchTorrents({ source: 'csv', lang: 'all', languages, minSeeds: 5, query: '' })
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

test('IMDb poster lookup tries series when the movie endpoint has no match', async () => {
  const calls = []
  globalThis.fetch = url => {
    calls.push(url)
    return Promise.resolve({ json: () => url.includes('/meta/series/')
      ? Promise.resolve({ meta: { id: 'tt0903747', type: 'series', name: 'Breaking Bad', poster: 'https://images.test/series.jpg' } })
      : Promise.reject(new SyntaxError('empty response')) })
  }
  assert.equal(await posterFor({ title: 'Breaking Bad S01E01', imdb: 'tt0903747' }, 'en'), 'https://images.test/series.jpg')
  assert.ok(calls.some(url => url.includes('/meta/movie/tt0903747.json')))
  assert.ok(calls.some(url => url.includes('/meta/series/tt0903747.json')))
})

test('Cinemeta classifies IMDb movies and series independently of poster availability', async () => {
  for (const [id, type] of [['tt1000001', 'movie'], ['tt1000002', 'series']]) {
    globalThis.fetch = url => Promise.resolve({ json: () => Promise.resolve(url.includes('/' + type + '/')
      ? { meta: { id, type, name: 'Identified title' } } : {}) })
    assert.deepEqual(await metadataFor({ title: 'Unrelated translated release name', imdb: id }), { type, poster: null })
  }
})

test('Cinemeta rejects mismatched IDs and unsupported types', async () => {
  mockJSON({ meta: { id: 'tt1000004', type: 'movie', poster: 'https://images.test/wrong.jpg' } })
  assert.equal(await metadataFor({ title: 'Wrong ID', imdb: 'tt1000003' }), null)
  mockJSON({ meta: { id: 'tt1000005', type: 'channel' } })
  assert.equal(await metadataFor({ title: 'A channel', imdb: 'tt1000005' }), null)
})

test('conflicting IMDb endpoints require title/year corroboration instead of preferring movies', async () => {
  globalThis.fetch = url => Promise.resolve({ json: () => Promise.resolve({ meta: url.includes('/movie/')
    ? { id: 'tt1000006', type: 'movie', name: 'Unrelated Movie', releaseInfo: '1975' }
    : { id: 'tt1000006', type: 'series', name: 'Confirmed Series', releaseInfo: '2008–2013' } }) })
  assert.deepEqual(await metadataFor({ title: 'Confirmed.Series.S01E01', imdb: 'tt1000006' }), { type: 'series', poster: null })
  globalThis.fetch = url => Promise.resolve({ json: () => Promise.resolve({ meta: {
    id: 'tt1000007', type: url.includes('/movie/') ? 'movie' : 'series', name: 'Unknown Original Name', releaseInfo: '2021'
  } }) })
  assert.equal(await metadataFor({ title: 'Translated Ambiguous Name', imdb: 'tt1000007' }), null)
})

test('IMDb response cache allows each release title to disambiguate independently', async () => {
  const calls = []
  globalThis.fetch = url => {
    calls.push(url)
    return Promise.resolve({ json: () => Promise.resolve({ meta: url.includes('/movie/')
      ? { id: 'tt1000008', type: 'movie', name: 'Unrelated Feature', releaseInfo: '1970' }
      : { id: 'tt1000008', type: 'series', name: 'Actual Series', releaseInfo: '2010–2015' } }) })
  }
  assert.equal(await metadataFor({ title: 'Translated Unknown Title', imdb: 'tt1000008' }), null)
  assert.deepEqual(await metadataFor({ title: 'Actual.Series.S01E01', imdb: 'tt1000008' }), { type: 'series', poster: null })
  assert.equal(calls.length, 2)
})

test('a failed IMDb endpoint cannot turn unrelated content from the other endpoint into a movie', async () => {
  globalThis.fetch = url => url.includes('/movie/')
    ? Promise.resolve({ json: () => Promise.resolve({ meta: { id: 'tt1000009', type: 'movie', name: 'Wrong Feature', releaseInfo: '1970' } }) })
    : Promise.reject(new Error('series endpoint unavailable'))
  assert.equal(await metadataFor({ title: 'Actual Series', imdb: 'tt1000009' }), null)
})

test('title lookup requires a unique exact title and matching year across both types', async () => {
  let calls = mockJSON({ metas: [
    { id: 'tt2000001', type: 'movie', name: 'Exact Title Match', releaseInfo: '2021' },
    { id: 'tt2000002', type: 'movie', name: 'Exact Title Match Again', releaseInfo: '2022' },
    { id: 'tt2000003', type: 'movie', name: 'Exact Title Match', releaseInfo: '2022', poster: 'https://images.test/exact.jpg' }
  ] })
  assert.deepEqual(await metadataFor({ title: 'Exact.Title.Match.2022.1080p' }), { type: 'movie', poster: 'https://images.test/exact.jpg' })
  assert.equal(calls[0].pathname, '/catalog/movie/top/search=Exact%20Title%20Match.json')
  mockJSON({ metas: [
    { id: 'tt2000004', type: 'movie', name: 'Ambiguous Match', releaseInfo: '2023' },
    { id: 'tt2000005', type: 'series', name: 'Ambiguous Match', releaseInfo: '2023-' }
  ] })
  assert.equal(await metadataFor({ title: 'Ambiguous.Match.2023.WEB-DL' }), null)
  mockJSON({ metas: [{ id: 'tt2000006', type: 'movie', name: 'Wrong Year', releaseInfo: '2000' }] })
  assert.equal(await metadataFor({ title: 'Wrong.Year.2024.1080p' }), null)
  mockJSON({ metas: [{ id: 'tt2000007', type: 'movie', name: 'Similar Name Extra', releaseInfo: '2024' }] })
  assert.equal(await metadataFor({ title: 'Similar.Name.2024.1080p' }), null)
})

test('series title lookup recognizes a unique series without a year and ignores missing posters', async () => {
  mockJSON({ metas: [{ id: 'tt3000001', type: 'series', name: 'Unique Series', releaseInfo: '2020-' }] })
  assert.deepEqual(await metadataFor({ title: 'Unique.Series.S01E02.1080p' }), { type: 'series', poster: null })
})

test('classification and posters share in-flight Cinemeta requests across release variants', async () => {
  const calls = mockJSON({ meta: { id: 'tt4000001', type: 'movie', name: 'Shared Lookup', poster: 'https://images.test/shared.jpg' } })
  const item = { title: 'Shared.Lookup.2021.1080p', imdb: 'tt4000001' }
  const [meta, poster, variant] = await Promise.all([
    metadataFor(item), posterFor(item, 'es'), metadataFor({ ...item, title: 'Shared.Lookup.2021.2160p' })
  ])
  assert.deepEqual(meta, { type: 'movie', poster: 'https://images.test/shared.jpg' })
  assert.equal(poster, meta.poster)
  assert.deepEqual(variant, meta)
  assert.equal(calls.length, 2)
})

test('metadata failures and no matches remain unidentified even when Wikipedia finds a poster', async () => {
  globalThis.fetch = () => Promise.reject(new Error('offline'))
  assert.equal(await metadataFor({ title: 'Offline Unique Release' }), null)
  globalThis.fetch = url => Promise.resolve({ json: () => Promise.resolve(url.includes('wikipedia.org')
    ? { query: { pages: { one: { index: 1, description: 'película', thumbnail: { source: 'https://images.test/unidentified.jpg' } } } } }
    : { metas: [] }) })
  const item = { title: 'Unidentified Unique Release' }
  assert.equal(await posterFor(item, 'es'), 'https://images.test/unidentified.jpg')
  assert.equal(await metadataFor(item), null)
})

test('an unresponsive metadata service stops loading after ten seconds', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  globalThis.fetch = () => new Promise(() => {})
  const pending = metadataFor({ title: 'Unresponsive Unique Release' })
  t.mock.timers.tick(10000)
  assert.equal(await pending, null)
})

test('Russian filters RarBg on the server and other sources by RUS or Cyrillic markers', async () => {
  const calls = mockJSON({ results: [{ infoHash: hash, name: 'Whalefall [2026, WEB-DL 1080p] Dub', magnet: 'magnet:test', seeders: 10, size: 1024 }] })
  assert.equal((await searchTorrents({ source: 'rarbg', lang: 'Russian', languages, minSeeds: 5, query: '' })).length, 1)
  assert.equal(calls[0].searchParams.get('language'), 'Russian')
  const ybt = mockJSON({ results: [
    { infohash: hash, name: 'Слово пацана S01 WEB-DL', seeds: 10 },
    { infohash: 'b'.repeat(40), name: 'Movie.2026.1080p.RUS.ENG', seeds: 10 },
    { infohash: 'c'.repeat(40), name: 'Movie.2026.1080p.Castellano', seeds: 10 },
    { infohash: 'd'.repeat(40), name: 'Trust 2026 1080p', seeds: 10 }
  ] })
  const items = await searchTorrents({ source: 'ybt', lang: 'Russian', languages, minSeeds: 5, query: '' })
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
  const items = await searchTorrents({ source: 'custom-id', custom, lang: 'Spanish', languages, minSeeds: 5, query: '' })
  assert.equal(calls[0].href, 'https://api.example/search?q=castellano&limit=50')
  assert.deepEqual(items.map(it => [it.id, it.seeds, it.description]), [[hash, 12, '1.0 KB · 12 seeds']])
  assert.equal(new URL(items[0].magnet).searchParams.get('xt'), 'urn:btih:' + hash)
  mockJSON([{ h: hash, n: 'Root English', s: 9 }])
  assert.equal((await searchTorrents({ source: 'x', custom: { ...custom, results: '', hash: 'h', title: 'n', seeds: 's', size: '' }, lang: 'English', languages, minSeeds: 5, query: 'root' })).length, 1)
})

test('RarBg falls back to the Worker proxy with the same query when the direct request fails', async () => {
  const calls = []
  globalThis.fetch = url => {
    calls.push(new URL(url))
    if (calls.length === 1) return Promise.reject(new TypeError('Failed to fetch'))
    return Promise.resolve({ json: () => Promise.resolve({ results: [{ infoHash: hash, name: 'Movie', magnet: 'magnet:test', seeders: 10, size: 1024 }] }) })
  }
  const items = await searchTorrents({ source: 'rarbg', proxy: 'https://api.example/api/rarbg', lang: 'Spanish', languages, minSeeds: 5, query: 'odisea' })
  assert.equal(calls[1].origin + calls[1].pathname, 'https://api.example/api/rarbg')
  assert.equal(calls[1].search, calls[0].search)
  assert.equal(items.length, 1)
  globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
  await assert.rejects(searchTorrents({ source: 'rarbg', lang: 'Spanish', languages, minSeeds: 5, query: '' }))
})

test('a language added to the table drives the query, markers and RarBg parameter', async () => {
  const table = { ...languages, French: { label: 'Francés', query: 'french', wiki: 'fr', include: String.raw`\b(french|vf)\b`, exclude: String.raw`\bvostfr\b` } }
  const options = { source: 'ybt', lang: 'French', languages: table, minSeeds: 5 }
  assert.equal(keep({ title: 'Movie VF', seeds: 10 }, options), true)
  assert.equal(keep({ title: 'Movie French VOSTFR', seeds: 10 }, options), false)
  assert.equal(keep({ title: 'Movie English', seeds: 10 }, options), false)
  const calls = mockJSON({ results: [] })
  await searchTorrents({ ...options, query: '' })
  assert.equal(calls[0].searchParams.get('q'), 'french')
  await searchTorrents({ ...options, source: 'rarbg', query: '' })
  assert.equal(calls[1].searchParams.get('language'), 'French')
})

test('library entries keep the torrent and add poster, clean name, year, source and language', async () => {
  globalThis.fetch = url => Promise.resolve({ json: () => Promise.resolve(url.includes('/meta/movie/') ? { meta: { id: 'tt0133093', type: 'movie', name: 'The Matrix', poster: 'https://images.metahub.space/p.jpg' } } : {}) })
  const it = { id: hash, title: 'The.Matrix.1999.1080p.BluRay.Castellano', description: '1.0 GB · 9 seeds', magnet: 'magnet:test', seeds: 9, size: 1024 ** 3, imdb: 'tt0133093' }
  const entry = await libraryItem(it, { source: 'rarbg', lang: 'Spanish', wiki: 'es' })
  assert.deepEqual(entry, { ...it, source: 'rarbg', lang: 'Spanish', name: 'The Matrix', year: 1999, poster: 'https://images.metahub.space/p.jpg' })
  const saved = { ...entry, source: 'ybt', poster: 'https://saved.example/p.jpg' }
  globalThis.fetch = () => { throw new Error('a saved poster must not be resolved again') }
  assert.equal((await libraryItem(saved, { source: 'csv', lang: 'all', wiki: 'en' })).source, 'ybt')
  assert.equal(await posterFor(saved, 'en'), 'https://saved.example/p.jpg')
  globalThis.fetch = () => Promise.resolve({ json: () => Promise.resolve({}) })
  const plain = await libraryItem({ id: 'c'.repeat(40), title: 'Untitled Thing', magnet: 'magnet:x', seeds: 1 }, { source: 'csv', lang: 'all', wiki: 'en' })
  assert.equal(plain.name, 'Untitled Thing')
  assert.equal('poster' in plain || 'year' in plain, false)
})

test('catalog links round-trip all filters while preserving playback and unrelated parameters', function () {
  var href = 'https://example.org/tv/?play=movie.mp4#top'
  var filters = { type: 'series', genre: 'drama', lang: 'vose', quality: '4k', order: 'year', query: 'A & B' }
  var link = filterUrl(href, filters)
  assert.match(link, /tipo=serie&genero=drama/)
  assert.deepEqual(readFilters(link), filters)
  assert.equal(filterUrl(link, readFilters(href)), href)
  assert.deepEqual(readFilters('https://example.org/?tipo=bad&genero=constructor&calidad=8k&orden=bad'), readFilters(href))
})

test('IMDb genres use the known type and ID, keeping missing metadata visible until filtered', async function () {
  var a = { id: 'tt0123456', type: 'movie', title: 'Zeta', year: 2020, rating: 7 }
  var b = { id: 'tt0123457', type: 'series', title: 'Beta', year: 2010, rating: 8 }
  var calls = mockJSON({ meta: { ...a, genres: ['Drama', 'Sci-Fi'] } })
  var items = [a, b], data = await catalogMetadata(items, true)
  assert.deepEqual(calls.map(function (url) { return url.pathname }), ['/meta/movie/tt0123456.json', '/meta/series/tt0123457.json'])
  var page = catalogPage(items, data, {}, true)
  assert.deepEqual(page.genres, { drama: 'Drama', 'sci-fi': 'Ciencia ficción' })
  assert.deepEqual(page.items, [a, b]) // default keeps the API order (popularity)
  assert.deepEqual(catalogPage(items, data, { order: 'rating' }, true).items, [b, a])
  assert.deepEqual(catalogPage(items, data, { genre: 'drama' }, true).items, [a])
  assert.deepEqual(catalogPage(items, data, { order: 'year' }, true).items, [a, b])
  assert.deepEqual(catalogPage(items, data, { order: 'title' }, true).items, [b, a])
})

test('catalog API genres map to filter keys without Cinemeta and Spanish titles sort A-Z', async function () {
  var calls = mockJSON({ meta: null })
  var a = { id: 'tt0000001', type: 'series', title: 'Zeta', titleEs: 'Alfa', rating: 7, genres: ['Acción y aventura', 'Western', 'Película de TV'] }
  var b = { id: 'tt0000002', type: 'movie', title: 'Beta', rating: 8, genres: ['Ciencia ficción'] }
  var data = await catalogMetadata([a, b], true)
  assert.equal(calls.length, 0)
  assert.deepEqual(data.map(function (row) { return row.genres }), [['action', 'adventure', 'western'], ['sci-fi']])
  var page = catalogPage([a, b], data, { genre: 'adventure' }, true)
  assert.deepEqual(page.items, [a])
  assert.deepEqual(Object.keys(page.genres).sort(), ['action', 'adventure', 'sci-fi', 'western'])
  assert.deepEqual(catalogPage([b, a], data, { order: 'title' }, true).items, [a, b])
})

test('VOSE stays local and quality applies to both releases and direct searches', async function () {
  var calls = mockJSON({ results: [{ name: 'Film.VOSE.2160p', seeders: 10 }, { name: 'Film.720p', seeders: 10 }] })
  var items = await searchTorrents({ source: 'rarbg', query: 'Film', languages: languages, lang: 'vose', minSeeds: 5 })
  assert.equal(calls[0].searchParams.has('language'), false)
  assert.equal(items.length, 1)
  assert.deepEqual(filterReleases(items, 'vose', languages, '4k'), items)
  assert.deepEqual(filterReleases(items, 'English', languages, '4k'), [])
  assert.deepEqual(catalogPage(items, null, { quality: '720p' }, false).items, [])
})

test('card badges report the highest known resolution and explicit language tags only', function () {
  var cases = [
    ['Film.2160p.VOSE', '4K', 'VOSE'], ['Film.UHD.Castellano', '4K', 'ES'],
    ['Film 4K', '4K', ''], ['Film.1080p.SPA', '1080p', 'ES'], ['Film_720p_ES', '720p', 'ES'],
    ['Film.[Español]', '', 'ES'], ['Film 720p English', '720p', ''], ['Film 480p', '', ''],
    ['Film.1080pExtra', '', ''], ['Film MULTI', '', '']
  ]
  cases.forEach(function ([title, quality, language]) {
    assert.deepEqual(releaseBadges([{ title }]), { quality, language })
  })
  assert.deepEqual(releaseBadges([{ title: 'Film.720p' }, { title: 'Film.4k' }, { title: 'Film.1080p' }]), {})
})

test('favorites prefer title snapshots, deduplicate known IMDb identities and retain unmatched legacy magnets', () => {
  const title = { id: 'tt1234567', title: 'Title', type: 'series', savedAt: '2026-01-01' }
  const legacy = { id: 'a'.repeat(40), imdb: title.id, magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40), savedAt: '2026-02-01' }
  const unknown = { id: 'b'.repeat(40), magnet: 'magnet:?xt=urn:btih:' + 'b'.repeat(40) }
  assert.deepEqual(favoriteItems([title], [legacy, unknown]), [title, unknown])
  assert.deepEqual(favoriteItems([], [legacy, { ...legacy, id: 'c'.repeat(40) }, unknown]), [legacy, unknown])
  assert.equal(favoriteItems(null, [legacy])[0], legacy)
  assert.equal(legacy.magnet, 'magnet:?xt=urn:btih:' + 'a'.repeat(40))
})

test('continueItems keeps the 6 newest unfinished entries and labels episodes from saved or file names', () => {
  const hash = 'a'.repeat(40), other = 'b'.repeat(40)
  const progress = [
    { id: hash, file: 2, path: 'Show.S02E05.1080p/Show.S02E05.1080p.mkv', position: 600, duration: 2040, finished: false },
    { id: other, file: 1, path: 'Interstellar.2014.2160p.mkv', position: 6000, duration: 6060, finished: false },
    { id: hash, file: 1, path: 'Show.S02E04.mkv', position: 2000, duration: 2040, finished: true }
  ].concat(Array.from({ length: 6 }, (_, i) => ({ id: other, file: i + 2, path: 'x.mkv', position: 1, duration: 60, finished: false })))
  const saved = { id: hash.toUpperCase(), title: 'Show S02 1080p', name: 'Show', magnet: 'magnet:?xt=urn:btih:' + hash }
  const items = continueItems(progress, { favorites: [saved], downloaded: [], wishlist: [] })
  assert.equal(items.length, 6)
  assert.deepEqual(items.slice(0, 2).map(e => [e.title, e.episode, e.remaining]), [['Show', 'T2 · E5', '24 min restantes'], ['Interstellar', 'Película', '1 min restantes']])
  assert.equal(items[0].item, saved)
  assert.match(items[1].item.magnet, new RegExp('^magnet:\\?xt=urn:btih:' + other + '&dn=Interstellar'))
  assert.equal(continueItems(progress, null)[0].item.title, 'Show.S02E05.1080p.mkv')
  const known = progress.map(p => ({ ...p, imdb: 'tt0073179' }))
  assert.equal(continueItems(known, null)[0].item.imdb, 'tt0073179') // in no list: the title comes from the progress
  const identified = continueItems(known, { favorites: [saved], downloaded: [], wishlist: [] })[0].item
  assert.deepEqual(identified, { ...saved, imdb: 'tt0073179' })
  assert.equal(saved.imdb, undefined)
  const next = continueItems([{ id: hash, file: 3, path: 'Show/Show.S02E06.mkv', position: 1900, duration: 2000, finished: true },
    { id: hash, file: 2, path: 'Show/Show.S02E05.mkv', position: 1900, duration: 2000, finished: true },
    { id: other, file: 1, path: 'Movie.2014.mkv', position: 5900, duration: 6000, finished: true }], null)
  assert.deepEqual(next.map(e => [e.episode, e.next, e.remaining]), [['T2 · E6', null, 'Ver archivos']])
})

test('continue watching uses the actual catalog successor and removes a known final episode', () => {
  const hash = 'a'.repeat(40), imdb = 'tt1234567'
  const lists = { favorites: [{ id: hash, imdb, title: 'Show', lang: 'Spanish' }], downloaded: [], wishlist: [] }
  const progress = [{ id: hash, file: 7, path: 'Show.S01E02.mp4', position: 600, duration: 600, finished: true }]
  const meta = { id: imdb, type: 'series', name: 'Show', videos: [{ season: 1, episode: 2 }, { season: 2, episode: 1 }, { season: 2, episode: 2, released: '2999-01-01' }] }
  const entry = continueItems(progress, lists, { [imdb]: meta })[0]
  assert.deepEqual(entry.next, meta.videos[1])
  assert.equal(entry.episode, 'Siguiente: T2 · E1')
  assert.equal(entry.series.item.id, imdb)
  assert.equal(entry.series.lang, 'Spanish')
  const finished = [{ ...progress[0], path: 'Show.2x01.mp4' }]
  assert.deepEqual(continueItems(finished, lists, { [imdb]: meta }), [])
  for (const metadata of [undefined, {}, { [imdb]: null }]) {
    const fallback = continueItems(progress, lists, metadata)[0]
    assert.equal(fallback.next, null)
    assert.equal(fallback.series, null)
    assert.equal(fallback.remaining, 'Ver episodios')
  }
  const resumed = continueItems([{ ...progress[0], finished: false, position: 120 }], lists, { [imdb]: meta })[0]
  assert.equal(resumed.series.episode, meta.videos[0])
  assert.equal(resumed.remaining, '8 min restantes')
  assert.equal(resumed.next, null)
  const others = Array.from({ length: 6 }, (_, i) => ({ id: 'b'.repeat(40), file: i + 1, path: 'movie.mp4', position: 120, duration: 600, finished: false }))
  assert.equal(continueItems(finished.concat(others), lists, { [imdb]: meta }).length, 6)
})

test('parseReleaseName extracts quality, language, codec, HDR, audio and episode', () => {
  const cases = [
    ['Interstellar.2014.2160p.UHD.BluRay.x265.HDR10.DDP5.1.Atmos-GROUP', { quality: '4K', language: '', codec: 'HEVC', hdr: 'HDR10', audio: 'EAC3 5.1', season: 0, episode: 0 }],
    ['Interstellar (2014) [1080p] Castellano AC3 5.1 x264', { quality: '1080p', language: 'Castellano', codec: 'H.264', hdr: '', audio: 'AC3 5.1' }],
    ['Breaking.Bad.S02E05.720p.HDTV.x264-CTU', { quality: '720p', codec: 'H.264', season: 2, episode: 5 }],
    ['Breaking Bad Temporada 2 Completa 1080p Latino', { quality: '1080p', language: 'Latino', season: 2, episode: 0 }],
    ['Breaking.Bad.S03.COMPLETE.1080p.WEB-DL.AAC2.0.H.264', { quality: '1080p', codec: 'H.264', audio: 'AAC 2.0', season: 3, episode: 0 }],
    ['Dune Part Two 2024 2160p WEB-DL DV HDR10+ DDP5 1 Atmos H 265', { quality: '4K', codec: 'HEVC', hdr: 'DV', audio: 'EAC3 5.1' }],
    ['The.Matrix.1999.REMASTERED.1080p.BluRay.TrueHD.7.1.AV1', { quality: '1080p', codec: 'AV1', audio: 'TrueHD 7.1' }],
    ['Matrix 1999 VOSE 720p', { quality: '720p', language: 'VOSE' }],
    ['El Padrino 1972 DVDRip XviD Spanish', { quality: 'SD', language: 'Español', codec: 'XviD' }],
    ['Inception.2010.MULTi.1080p.BluRay.DTS.x264', { language: 'Multi', audio: 'DTS', codec: 'H.264' }],
    ['Breaking Bad (2008) Season 1-5 S01-S05 (1080p BluRay x265 HEVC 10bit AAC 5.1 Silence) [QxR]', { quality: '1080p', codec: 'HEVC', audio: 'AAC 5.1', season: 0, episode: 0 }],
    ['Friends 3x07 Dual 720p', { language: 'Dual', season: 3, episode: 7 }],
    ['Пацаны / The Boys S04E01 RUS 1080p HDR', { language: 'Ruso', hdr: 'HDR', season: 4, episode: 1 }],
    ['', { quality: '', language: '', codec: '', hdr: '', audio: '', season: 0, episode: 0 }]
  ]
  for (const [name, expected] of cases) {
    const parsed = parseReleaseName(name)
    for (const key of Object.keys(expected)) assert.equal(parsed[key], expected[key], name + ' → ' + key)
  }
})

test('rankSources puts preferred language/quality first, then seeds, hides low seeds and keeps the episode releases', () => {
  const item = (title, seeds) => ({ id: title, title, seeds })
  const items = [item('Show S02E05 720p', 900), item('Show S02E05 1080p Castellano', 40), item('Show S02E06 1080p', 999),
    item('Show S02 1080p', 300), item('Show S01E05 1080p', 500), item('Show Complete Series 720p', 2)]
  const all = rankSources(items, { lang: 'all', languages, quality: '', minSeeds: 0 })
  assert.deepEqual(all.shown.map(r => r.item.seeds), [999, 900, 500, 300, 40, 2])
  const episode = rankSources(items, { lang: 'Spanish', languages, quality: '1080p', minSeeds: 5, season: 2, episode: 5 })
  assert.deepEqual(episode.shown.map(r => r.item.title), ['Show S02E05 1080p Castellano'])
  assert.deepEqual(episode.hidden, [])
  assert.deepEqual(episode.unknown.map(r => r.item.title), ['Show S02 1080p'])
  assert.equal(episode.shown[0].release.language, 'Castellano')
})

test('remember caches a load for 10 minutes and forgets failures', async () => {
  const { remember } = await import('./src/cache.js')
  let calls = 0
  const load = () => { calls++; return Promise.resolve(calls) }
  assert.equal(await remember('k', load, 0), 1)
  assert.equal(await remember('k', load, 599999), 1)
  assert.equal(await remember('k', load, 600000), 2)
  const failing = () => { calls++; return Promise.reject(new Error('x')) }
  await assert.rejects(remember('f', failing, 0))
  await new Promise(resolve => setTimeout(resolve))
  assert.equal(await remember('f', load, 1), calls)
})

test('language selection preserves declarations without certifying names or MULTI', () => {
  const state = (title, lang = 'Spanish') => evaluateSource({ title }, { lang })
  for (const [title, expected] of [
    ['Film Castellano', 'candidate'], ['Film Spanish', 'candidate'], ['Film spa', 'candidate'],
    ['Film VOSE', 'unknown'], ['Film Latino', 'incompatible'], ['Film Spanish Latino', 'incompatible'], ['Film Latino MULTI', 'incompatible'], ['Film MULTI', 'unknown'],
    ['Film DUAL', 'unknown'], ['Film Castellano Latino DUAL', 'candidate'], ['Film', 'unknown']
  ]) assert.equal(state(title).state, expected, title)
  assert.equal(state('Film English', 'English').state, 'candidate')
  assert.equal(state('Film rus', 'Russian').state, 'candidate')
  assert.equal(state('Film VOSE', 'vose').state, 'candidate')
  assert.equal(state('Film Latino', 'all').state, 'candidate')
  const dual = state('Film Castellano English Russian MULTI')
  assert.deepEqual(dual.audio.map(e => e.language), ['Spanish', 'English', 'Russian'])
  assert.ok(dual.audio.every(e => e.origin === 'name'))
  assert.deepEqual(state('Film VOSE').audio, [])
})

test('external subtitle evidence belongs to the exact episode or unique movie basename', () => {
  const item = { title: 'Show MULTI' }, episode = { season: 2, episode: 5 }
  const files = [ { id: 1, path: 'Show.S02E05.mkv', length: 10 },
    { id: 2, path: 'Show.S02E06.eng.srt', length: 1 } ]
  assert.equal(evaluateSource(item, { lang: 'English', episode, files }).state, 'unknown')
  files.push({ id: 3, path: 'Show.S02E05.eng.srt', length: 1 })
  const evaluated = evaluateSource(item, { lang: 'English', episode, files })
  assert.equal(evaluated.state, 'candidate')
  assert.equal(evaluated.subtitles[0].origin, 'metadata')
  assert.equal(evaluated.subtitles[0].name, 'Show.S02E05.eng.srt')
  assert.equal(evaluateSource({ title: 'Movie' }, { lang: 'English', files: [
    { path: 'Movie.mkv' }, { path: 'Other.eng.srt' }
  ] }).state, 'unknown')
  assert.equal(evaluateSource({ title: 'Movie' }, { lang: 'English', files: [
    { path: 'Movie.mkv' }, { path: 'Movie.eng.srt' }
  ] }).state, 'candidate')
})

test('ranking never promotes incompatible, unknown, wrong quality or low seed releases', () => {
  const rows = ['Movie Latino 1080p', 'Movie Castellano 1080p', 'Movie MULTI 1080p', 'Movie Castellano 720p']
    .map((title, i) => ({ id: i, title, seeds: i === 1 ? 4 : 999 }))
  const result = rankSources(rows, { lang: 'Spanish', quality: '1080p', minSeeds: 5 })
  assert.equal(result.shown.length, 0)
  assert.deepEqual(result.hidden.map(r => r.item.id), [1])
  assert.deepEqual(result.unknown.map(r => r.item.id), [2])
  assert.deepEqual(result.incompatible.map(r => r.item.id), [0])
  rows[1].seeds = 5
  assert.deepEqual(rankSources(rows, { lang: 'Spanish', quality: '1080p', minSeeds: 5 }).shown.map(r => r.item.id), [1])
})


test('episode packs need episode evidence before becoming candidates', () => {
  const item = { title: 'Show S02 Castellano' }, episode = { season: 2, episode: 5 }
  assert.equal(evaluateSource(item, { lang: 'Spanish', episode }).state, 'unknown')
  assert.equal(evaluateSource(item, { lang: 'Spanish', episode, files: [{ path: 'Show.S02E05.mkv' }] }).state, 'candidate')
})


test('inspection subtitles require a matching video and only track labels after its basename', () => {
  const item = { title: 'Show MULTI' }, episode = { season: 2, episode: 5 }
  const evaluate = files => evaluateSource(item, { lang: 'English', episode, files })
  assert.equal(evaluate([{ path: 'Show.S02E05.eng.srt' }]).state, 'unknown')
  assert.equal(evaluate([{ path: 'Show.S02E05.mkv' }, { path: 'Other.S02E05.eng.srt' }]).state, 'unknown')
  assert.equal(evaluateSource({ title: 'Movie' }, { lang: 'English', files: [
    { path: 'Movie.mkv' }, { path: 'Movie.other.eng.srt' }
  ] }).state, 'unknown')
  assert.equal(evaluate([{ path: 'Show.S02E05.mkv' }, { path: 'Show.S02E05.eng.srt' }]).state, 'candidate')
})

test('series sources require selecting an episode even when language is declared', () => {
  assert.equal(evaluateSource({ title: 'Show Castellano' }, { lang: 'Spanish', type: 'series' }).state, 'unknown')
})

test('reviewable direct searches do not lose unknowns to the upstream language filter', async () => {
  const calls = mockJSON({ results: [{ name: 'Film MULTI', seeders: 10 }] })
  const items = await searchTorrents({ source: 'rarbg', query: 'Film', languages, lang: 'Spanish', minSeeds: 5, includeUnknown: true })
  assert.equal(calls[0].searchParams.has('language'), false)
  assert.equal(items.length, 1)
})


test('ranking prefers matching metadata evidence before seeds and keeps equal ties stable', () => {
  const items = [
    { id: 'name', title: 'Movie English', seeds: 999 },
    { id: 'files', title: 'Movie English', seeds: 5 },
    { id: 'tie', title: 'Movie English', seeds: 5 }
  ]
  const result = rankSources(items, { lang: 'English', minSeeds: 5, files: {
    files: [{ path: 'Movie.English.mkv' }], tie: [{ path: 'Movie.English.mkv' }]
  } })
  assert.deepEqual(result.shown.map(row => row.item.id), ['files', 'tie', 'name'])
  assert.deepEqual(releaseBadges([{ title: 'Movie.English.4K' }, { title: 'Movie.Castellano.720p' }]), {})
})

test('language evidence excludes title words and keeps per-language audio and subtitle declarations', () => {
  for (const title of ['El secreto en sus ojos 2009 1080p', 'Johnny English 2003 1080p', 'The Russian 2010 1080p', 'Пацаны 2020 1080p']) {
    assert.equal(evaluateSource({ title }, { lang: 'English' }).state, 'unknown', title)
    assert.equal(evaluateSource({ title }, { lang: 'Russian' }).state, 'unknown', title)
  }
  assert.equal(parseReleaseName('Johnny English 2003 1080p').language, '')
  assert.equal(parseReleaseName('El secreto en sus ojos 2009 1080p').language, '')
  assert.equal(evaluateSource({ title: 'Movie English Subs 1080p x264' }, { lang: 'English' }).subtitles[0].language, 'English')
  const mixed = evaluateSource({ title: 'Movie 2024 English SUBS Russian' }, { lang: 'Russian' })
  assert.equal(mixed.state, 'candidate')
  assert.deepEqual(mixed.audio.map(e => e.language), ['English'])
  assert.deepEqual(mixed.subtitles.map(e => e.language), ['Russian'])
  assert.equal(evaluateSource({ title: 'Movie 2024 RUS' }, { lang: 'Russian' }).state, 'candidate')
  assert.equal(evaluateSource({ title: 'Movie English' }, { lang: 'Russian' }).state, 'unknown')
})

test('metadata cannot borrow a language from another movie or directory name', () => {
  const item = { title: 'Movie MULTI' }
  assert.equal(evaluateSource(item, { lang: 'English', files: [
    { path: 'Other.English.mkv' }, { path: 'Movie.Russian.mkv' }
  ] }).state, 'unknown')
  assert.equal(evaluateSource(item, { lang: 'English', files: [
    { path: 'English/Movie.mkv' }
  ] }).state, 'unknown')
  assert.equal(evaluateSource(item, { lang: 'English', files: [
    { path: 'Movie.en.mkv' }
  ] }).state, 'candidate')
})

test('reviewable browsing retains language discovery and unindexed subtitle releases with partial upstream failures', async () => {
  const options = { source: 'rarbg', query: '', languages, lang: 'Spanish', minSeeds: 5, includeUnknown: true }
  const known = { infoHash: 'a'.repeat(40), name: 'Movie.2024.Castellano.1080p', seeders: 10 }
  const unindexed = { infoHash: 'b'.repeat(40), name: 'Movie.2024.SUBS.Castellano.1080p', seeders: 20 }
  globalThis.fetch = async url => Response.json({ results: new URL(url).searchParams.has('language') ? [known] : [unindexed, known] })
  assert.deepEqual((await searchTorrents(options)).map(item => item.id), [known.infoHash, unindexed.infoHash])
  globalThis.fetch = async url => {
    if (!new URL(url).searchParams.has('language')) throw new Error('unfiltered unavailable')
    return Response.json({ results: [known] })
  }
  assert.deepEqual((await searchTorrents(options)).map(item => item.id), [known.infoHash])
  globalThis.fetch = async () => { throw new Error('upstream unavailable') }
  await assert.rejects(searchTorrents(options))
})

test('forced subtitles alone do not declare a full translation in the selected language', () => {
  const item = { title: 'Movie.2024.MULTI' }
  const files = [{ path: 'Movie.mkv' }, { path: 'Movie.eng.forced.srt' }]
  const result = evaluateSource(item, { lang: 'English', files })
  assert.equal(result.state, 'unknown')
  assert.equal(result.subtitles[0].forced, true)
  assert.equal(evaluateSource({ title: 'Movie.2024.VOSE.Forced' }, { lang: 'vose' }).state, 'unknown')
  assert.equal(evaluateSource({ title: 'Movie.2024.English.SUBS.Forced' }, { lang: 'English' }).state, 'unknown')
  assert.equal(evaluateSource({ title: 'Movie.2024.English' }, { lang: 'English', files }).state, 'candidate')
})

test('static RarBg browsing never retries a relative API when no backend is configured', async () => {
  const calls = []
  globalThis.fetch = url => { calls.push(url); return Promise.reject(new TypeError('Offline')) }
  await assert.rejects(searchTorrents({ source: 'rarbg', proxy: '', lang: 'Spanish', languages, minSeeds: 5, query: 'example' }))
  assert.equal(calls.length, 1)
  assert.equal(new URL(calls[0]).hostname, 'therarbg.to')
})


test('direct catalogs request and retain up to 250 results for both language evaluation paths', async () => {
  const results = Array.from({ length: 270 }, (_, i) => ({
    infoHash: i.toString(16).padStart(40, '0'), name: 'Movie English 1080p', seeders: 100
  }))
  const calls = mockJSON({ results })
  for (const includeUnknown of [false, true]) {
    const items = await searchTorrents({ source: 'rarbg', query: 'Movie', lang: 'all', languages, minSeeds: 5, includeUnknown })
    assert.equal(items.length, 250)
    assert.equal(items[249].id, results[249].infoHash)
  }
  assert.ok(calls.every(url => url.searchParams.get('limit') === '250'))
})

test('grouped audio options prefer verified first tracks, then names, and use secondary tracks only as a last resort', () => {
  // Real Project Hail Mary releases and probes (2026-12-19).
  const t = (id, title, seeds, probe) => ({ id, title, seeds, ...(probe ? { probe: { audio: probe.map(lang => ({ lang, title: null })), subs: [] } } : {}) })
  const items = [
    t('webrip', 'Project Hail Mary (2026) [1080p] [WEBRip] [5.1]', 3474),
    t('dual', 'Project.Hail.Mary.(2026)[DUAL ESP-ENG][HDR10 HEVC][Bluray 1080p]-Mang0z4', 606),
    t('yts', 'Project Hail Mary 2026 720p web YTS', 381, [null]),
    t('remux', 'Project.Hail.Mary.2026.1080p.BluRay.Remux.MULTi.TrueHD.Atmos.H264-BTM', 220, ['eng', 'eng', 'spa', 'fre', 'ger', 'ita']),
    t('dub', 'Project.Hail.Mary.2026.DUB.IMAX.BDRip.x264.seleZen', 158, ['rus'])
  ]
  const rows = rankSources(items, { lang: 'all', quality: '', minSeeds: 5 }).rows
  const options = audioOptions(rows)
  assert.deepEqual(options.map(o => [o.key, o.verified]), [['Spanish', true], ['English', true], ['French', true], ['German', true], ['Italian', true], ['Russian', true]])
  assert.equal(bestSource(rows, 'Spanish', '', 5).item.id, 'dual') // declared beats a secondary verified track
  assert.equal(bestSource(rows, 'English', '', 5).item.id, 'remux') // verified first track beats names
  assert.equal(bestSource(rows, 'Russian', '', 5).item.id, 'dub')
  assert.equal(bestSource(rows, 'Spanish', '720p', 5), null) // an untagged track proves nothing
  const remuxOnly = rankSources(items.filter(i => i.id !== 'dual'), { lang: 'all', quality: '', minSeeds: 5 }).rows
  const last = bestSource(remuxOnly, 'Spanish', '', 5)
  assert.equal(last.item.id, 'remux')
  assert.equal(evaluateSource(last.item, { lang: 'Spanish' }).reasons[0], 'El idioma elegido es una pista de audio secundaria.')
  assert.equal(evaluateSource(items[4], { lang: 'Spanish' }).state, 'incompatible') // every probed track is tagged and none is Spanish
  assert.equal(evaluateSource(items[2], { lang: 'Spanish' }).state, 'unknown')
})

test('sources sort by audio language, then seeds enough for their size, quality and seeds; cinema recordings go last', () => {
  const GB = 1073741824
  const t = (id, title, gb, seeds, audio, subs) => ({ id, title: 'Movie 2024 ' + title, size: gb * GB, seeds,
    ...(audio ? { probe: { audio: audio.map(lang => ({ lang })), subs: (subs || []).map(lang => ({ lang })) } } : {}) })
  const items = [
    t('other', '4K', 5, 9000, ['fre']), t('unknown', '4K', 5, 8000), t('subs', '4K', 5, 2000, ['eng'], ['rus']),
    t('second', '4K', 5, 3000, ['eng', 'rus']), t('named', '4K Rus', 5, 1000), t('cam', '1080p HDTS', 2, 7000, ['rus']),
    t('sd', '480p', 1, 50, ['rus']), t('hd', '1080p', 6, 100, ['rus']), t('hd2', '1080p', 6, 200, ['rus']),
    t('heavy', '4K', 60, 119, ['rus']), t('uhd', '4K', 60, 120, ['rus'])
  ]
  const rows = rankSources(items, { lang: 'all', quality: '', minSeeds: 5 }).rows
  const order = (key, switchable) => sortSources(rows, key, 5, switchable).map(r => r.item.id)
  const verified = ['uhd', 'hd2', 'hd', 'sd', 'cam', 'heavy']
  assert.deepEqual(order('Russian'), [...verified, 'named', 'subs', 'second', 'unknown', 'other']) // the reference is the chosen language
  assert.deepEqual(order('Russian', true), ['second', 'uhd', 'hd2', 'hd', 'sd', 'cam', 'heavy', 'named', 'subs', 'unknown', 'other'])
  assert.deepEqual(order('all').slice(0, 3), ['other', 'unknown', 'second']) // no language rule: quality, then seeds
  const only = ids => rows.filter(r => ids.includes(r.item.id))
  assert.equal(bestSource(only(['subs', 'second', 'unknown']), 'Russian', '', 5).item.id, 'subs')
  assert.equal(bestSource(only(['unknown', 'other']), 'Russian', '', 5), null) // never plays an unknown language by itself
  const pack = rankSources([{ id: 'pack', title: 'Show S01 2160p Rus', size: 90 * GB, seeds: 30 }, { id: 'ep', title: 'Show S01E02 1080p Rus', size: GB, seeds: 90 }],
    { lang: 'all', quality: '', minSeeds: 5, season: 1, episode: 2 }).rows
  assert.equal(sortSources(pack, 'Russian', 5)[0].item.id, 'pack') // a pack's size is not the episode's
  assert.equal(bestSource(pack, 'Russian', '', 5).item.id, 'ep') // a pack plays by itself only once its files confirm the episode
})

test('cinema recordings and likely original audio are read from the name', async () => {
  const { likelyOriginal } = await import('./src/releases.js')
  const quality = name => parseReleaseName(name).quality
  for (const name of ['A.2026.1080p.CAM.EN', 'A (2026) 1080p HDCAMRip', 'A.2026.1080p.HDTS.x264', 'A.2026.1080p.TELESYNC.HEVC', 'A.2026.D.TELECINE', 'A (2026) TSRip'])
    assert.equal(quality(name), 'Cine', name)
  assert.equal(quality('Cam (2018) 1080p WEBRip'), '1080p')
  assert.equal(quality('A 1979 2160p DCPRip AV1'), '4K') // a digital print
  assert.equal(quality('A.2026.1080p.BluRay.DTS-HD'), '1080p')
  const probed = (title, ...langs) => likelyOriginal({ title, probe: { audio: langs.map(lang => ({ lang })) } })
  assert.equal(probed('The Karate Kid 1984 1080p bluray YTS', null), true)
  assert.equal(probed('A 2026 1080p [Ukr Dub]', null), false)
  assert.equal(probed('A.2026.D.TELECINE', null), false)
  assert.equal(probed('A.2026.P.WEB-DLRip', null), false)
  assert.equal(probed('A 2026 1080p', null, null), false)
  assert.equal(probed('A 2026 1080p', 'eng'), false)
  assert.equal(likelyOriginal({ title: 'A 2026 1080p' }), false) // not probed
})

test('Spanish groups Spain and unknown variant; Latino and VOSE stay separate options', () => {
  const items = [
    { id: 'es', title: 'Movie 2024 1080p Castellano', seeds: 10 },
    { id: 'generic', title: 'Movie 2024 1080p Spanish', seeds: 900 },
    { id: 'lat', title: 'Movie 2024 1080p', seeds: 50, probe: { audio: [{ lang: 'spa', title: 'Latin American' }], subs: [] } },
    { id: 'vose', title: 'Movie 2024 1080p', seeds: 5, probe: { audio: [{ lang: 'eng', title: null }], subs: [{ lang: 'spa', title: 'Forced', forced: false }, { lang: 'spa', title: null, forced: false }] } },
    { id: 'track', title: 'Movie 2024 720p Castellano', seeds: 3, probe: { audio: [{ lang: 'spa', title: null }], subs: [] } }
  ]
  const rows = rankSources(items, { lang: 'all', quality: '', minSeeds: 5 }).rows
  assert.deepEqual(audioOptions(rows).map(o => o.key), ['Spanish', 'Latino', 'vose', 'English'])
  assert.equal(bestSource(rows, 'Spanish', '1080p', 5).item.id, 'es') // explicit Spain before more seeds
  assert.equal(bestSource(rows, 'Spanish', '', 0).item.id, 'track') // a verified first track wins; its name gives the variant
  assert.equal(bestSource(rows, 'Latino', '', 5).item.id, 'lat')
  assert.equal(bestSource(rows, 'vose', '', 5).item.id, 'vose')
  assert.equal(evaluateSource(items[2], { lang: 'Spanish' }).state, 'incompatible')
})

test('sources whose default audio the device cannot decode are not playable', async () => {
  const { audioPlayable, mainAudio } = await import('./src/releases.js')
  const iphone = type => /dtsc|mlpa/.test(type) ? '' : 'probably'
  const remux = { title: 'Movie.2026.REMUX.DTS-HD.MA.AC3', probe: { audio: [{ lang: 'eng', codec: 'dts' }, { lang: 'spa', codec: 'ac3' }] } }
  assert.equal(audioPlayable(remux, iphone), false) // the first track plays by default
  assert.equal(audioPlayable({ title: 'Movie DTS', probe: { audio: [{ lang: 'eng', codec: 'AC3' }] } }, iphone), true) // the probe beats the name
  assert.equal(audioPlayable({ title: 'Movie.1080p.BluRay.DTS-HD.MA' }, iphone), false) // no probe: the name declares it
  assert.equal(audioPlayable({ title: 'Movie.TrueHD.Atmos' }, iphone), false)
  assert.equal(audioPlayable({ title: 'Movie.1080p.x264.AAC' }, iphone), true)
  assert.equal(audioPlayable({ title: 'Movie', probe: { audio: [{ lang: null, codec: null }] } }, iphone), true) // unknown codec: not judged
  assert.equal(audioPlayable({ title: 'Movie', probe: { audio: [{ codec: 'pcm_s16le' }] } }, iphone), true)
  assert.equal(audioPlayable(remux, () => 'maybe'), true)
  assert.equal(mainAudio({ title: 'Credits.Scene.1080p' }), '')
})

test('HLS asks for the probed audio track of the chosen language', async () => {
  const { audioTrack } = await import('./src/releases.js')
  const remux = { title: 'Movie.2026.REMUX.MULTi', probe: { audio: [{ lang: 'eng', title: 'TrueHD' }, { lang: 'eng', title: 'DD 5.1' }, { lang: 'spa', title: 'Latino' }, { lang: 'spa', title: 'Castellano' }] } }
  assert.equal(audioTrack(remux, 'Spanish'), 3) // Spain, not the Latin American track
  assert.equal(audioTrack(remux, 'Latino'), 2)
  assert.equal(audioTrack(remux, 'English'), 0)
  assert.equal(audioTrack(remux, 'Russian'), 0) // missing language: the first track
  assert.equal(audioTrack(remux, 'all'), 0)
  assert.equal(audioTrack({ title: 'Movie [Esp]' }, 'Spanish'), 0) // not probed
})

test('a probed track is found among the ones the device lists', async () => {
  const { deviceTrack } = await import('./src/releases.js')
  const canPlay = type => /dtsc|mlpa/.test(type) ? '' : 'probably'
  const list = (...codes) => codes.map(language => ({ language }))
  // Toy Story (1995) on the Q70A: TrueHD left out, Spanish reported as `es`.
  const probed = [{ lang: 'eng', codec: 'truehd' }, { lang: 'eng', codec: 'ac3' }, { lang: 'fre', codec: 'ac3' }, { lang: 'spa', codec: 'ac3' }]
  assert.equal(deviceTrack(list('eng', 'fre', 'es'), probed, 3, canPlay), 2)
  assert.equal(deviceTrack(list('eng', 'eng', 'fre', 'es'), probed, 3, canPlay), 3)
  assert.equal(deviceTrack(list('eng', 'es'), probed, 3, canPlay), 1) // counts differ: by language, whatever the code
  assert.equal(deviceTrack(list('eng', 'fr'), probed, 3, canPlay), -1)
})

test('a remembered audio track returns by device position when its language matches, else by language', async () => {
  const { savedTrack } = await import('./src/releases.js')
  const list = (...codes) => codes.map(language => ({ language })), canPlay = () => 'probably'
  assert.equal(savedTrack(list('es', 'es', 'eng'), { device: 1, lang: 'spa' }, canPlay), 1) // Castellano and Latino
  assert.equal(savedTrack(list('eng', 'es'), { device: 0, lang: 'spa' }, canPlay), 1) // another device lists them differently
  assert.equal(savedTrack(list('eng', 'es'), { index: 3, lang: 'spa' }, canPlay), 1)
  assert.equal(savedTrack(list('eng', 'fr'), { device: 1, lang: 'spa' }, canPlay), -1)
})

test('a player that switches tracks only counts the ones it decodes', async () => {
  const { audioTrack, audioPlayable } = await import('./src/releases.js')
  const canPlay = type => /dtsc|mlpa/.test(type) ? '' : 'probably'
  const source = (...audio) => ({ id: 'x', title: 'Movie 2026 4K', seeds: 90, probe: { audio: audio.map(t => ({ lang: t.split('/')[0], codec: t.split('/')[1] })), subs: [] } })
  const odyssey = source('spa/dts', 'spa/ac3', 'eng/eac3'), english = source('spa/dts', 'eng/ac3')
  assert.equal(audioPlayable(odyssey, canPlay), false)
  assert.equal(audioPlayable(odyssey, canPlay, true), true)
  assert.equal(audioPlayable(source('spa/dts', 'eng/truehd'), canPlay, true), false)
  assert.equal(audioPlayable({ title: 'Movie DTS' }, canPlay, true), false) // not probed: the name decides
  assert.equal(audioTrack(odyssey, 'Spanish', canPlay), 1)
  assert.equal(audioTrack(odyssey, 'Spanish'), 0) // the HLS converts DTS
  assert.equal(audioTrack(odyssey, 'all', canPlay), 1)
  assert.equal(audioTrack(english, 'English', canPlay), 1)
  const rows = rankSources([english], { lang: 'all', quality: '', minSeeds: 5, canPlay }).rows
  assert.deepEqual(audioOptions(rows).map(o => o.key), ['English']) // its Spanish cannot be heard
  assert.equal(bestSource(rows, 'Spanish', '', 5, true), null)
})

test('sources whose declared video the device cannot decode are not playable', async () => {
  const { videoPlayable } = await import('./src/releases.js')
  const linuxChrome = type => /hvc1/.test(type) ? '' : 'probably'
  assert.equal(videoPlayable({ title: 'The Odyssey (2026) (2160p UHD BluRay x265 10bit DV HDR10+ DTS-HD MA 5.1 r00t) [QxR]' }, linuxChrome), false)
  assert.equal(videoPlayable({ title: 'Movie.2026.1080p.WEB.H265' }, linuxChrome), false)
  assert.equal(videoPlayable({ title: 'Movie.2026.1080p.BluRay.x264.AAC' }, linuxChrome), true)
  assert.equal(videoPlayable({ title: 'Movie.2026.1080p.AV1.Opus' }, linuxChrome), true)
  assert.equal(videoPlayable({ title: 'Movie (2026) 1080p' }, linuxChrome), true) // no declared codec: not judged
  const types = []
  videoPlayable({ title: 'Movie.2160p.x265.10bit' }, t => { types.push(t); return 'probably' })
  videoPlayable({ title: 'Movie.1080p.x265' }, t => { types.push(t); return 'probably' })
  assert.deepEqual(types, ['video/mp4; codecs="hvc1.2.4.L150.90"', 'video/mp4; codecs="hvc1.1.6.L120.90"'])
})

test('companion subtitles: Spanish is read from the file name because TorrServer reports und', function () {
  for (var [name, expected] of [['3_Spanish.srt', 2], ['Movie.2019.1080p.spa.srt', 2], ['Movie.2019.Castellano.srt', 2], ['Movie.2019.Latino.srt', 1],
    ['Movie.2019.spa.forced.srt', 0], ['Movie.2019.eng.srt', 0], ['Movie.2019.srt', 0]]) assert.equal(spanishSubtitle({ name: name, lang: 'und' }), expected, name)
  assert.equal(spanishSubtitle({ name: 'track.srt', lang: 'es' }), 2)
})
