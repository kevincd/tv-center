import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { openDatabase } from './sqlite.mjs'
import { runJob, tmdbRow } from './catalog-sync.mjs'

function fixture(name) { return readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8') }
var movie = JSON.parse(fixture('tmdb-movie-detail.json')), series = JSON.parse(fixture('tmdb-tv-detail.json'))
var now = Date.parse('2026-12-18T10:00:00Z')

// Synthetic detail for TMDB id n: IMDb tt00000n, except ids listed in `noImdb`.
function detail(type, id, noImdb = []) {
  var base = { id: id, popularity: 1000 - id, genres: [{ id: 18, name: 'Drama' }], external_ids: { imdb_id: noImdb.includes(id) ? null : 'tt' + String(id).padStart(7, '0') } }
  return type === 'movie' ? { ...base, title: 'Movie ' + id, original_title: 'Movie ' + id, release_date: '2001-02-03' } : { ...base, name: 'Show ' + id, original_name: 'Show ' + id, first_air_date: '2002-03-04' }
}

function setup(t, routes = {}) {
  var directory = mkdtempSync(join(tmpdir(), 'catalog-sync-'))
  var database = openDatabase(join(directory, 'db.sqlite'))
  t.after(function () { database.close(); rmSync(directory, { recursive: true }) })
  var calls = []
  async function fetcher(url, options) {
    url = String(url)
    calls.push(url)
    for (var pattern in routes) {
      var match = url.match(new RegExp(pattern))
      if (match) {
        var body = await routes[pattern](match, options)
        if (body instanceof Response) return body
        return new Response(Buffer.isBuffer(body) ? body : JSON.stringify(body))
      }
    }
    return new Response('{}', { status: 404 })
  }
  return {
    sqlite: database.sqlite, calls: calls, fetch: fetcher,
    run(job, extra = {}) { return runJob(database.sqlite, job, { fetch: fetcher, env: { TMDB_API_KEY: 'k' }, now: function () { return now }, sleep: async function () {}, ...extra }) },
    media(id) { return database.sqlite.prepare('SELECT * FROM media WHERE id = ?').get(id) },
    count() { return database.sqlite.prepare('SELECT count(*) AS n FROM media').get().n }
  }
}

function insert(sqlite, id, extra = {}) {
  var row = { id: id, title: id, original_title: id, type: 'movie', year: 2000, rating: 5, votes: 10, ...extra }
  sqlite.prepare('INSERT INTO media (' + Object.keys(row).join(', ') + ') VALUES (' + Object.keys(row).map(function () { return '?' }).join(', ') + ')').run(...Object.values(row))
}

function exportFile(lines) { return gzipSync(lines.map(function (l) { return JSON.stringify(l) }).join('\n') + '\n') }

test('TMDB details map to media rows with Spanish texts, English title and image paths only', function () {
  var row = tmdbRow('movie', movie)
  assert.deepEqual(row, {
    id: 'tt21357150', tmdb_id: 1003596, type: 'movie', title: 'Avengers: Doomsday', original_title: 'Avengers: Doomsday', year: 2026,
    title_es: 'Vengadores: Doomsday', overview: movie.translations.translations[1].data.overview,
    poster: '/jzPwsojjFStf5lR5Nm07w2hH56G.jpg', backdrop: '/tXNt66khUBZcusc22INKCeGRr4l.jpg', genres: '[878,28,12]',
    popularity: 1326.3147, release_date: '2026-12-16'
  })
  var show = tmdbRow('series', series)
  assert.equal(show.id, 'tt47723123')
  assert.equal(show.title, 'Eshref Tek')
  assert.equal(show.original_title, 'Eşref Tek')
  assert.equal(show.title_es, null)
  assert.equal(show.overview, series.overview) // no Spanish overview → English
  assert.equal(show.year, 2026)
})

test('TMDB invalid entries are rejected or cleaned', function () {
  assert.equal(tmdbRow('movie', { ...movie, adult: true }), null)
  assert.equal(tmdbRow('movie', { ...movie, softcore: true }), null)
  assert.equal(tmdbRow('movie', { ...movie, external_ids: { imdb_id: 'nm123' } }), null)
  assert.equal(tmdbRow('movie', { ...movie, title: 'Bad\u0007title' }), null)
  var row = tmdbRow('movie', { ...movie, poster_path: 'https://evil.example/x.jpg', backdrop_path: '/../x.jpg', release_date: 'soon', popularity: -1,
    genres: [{ id: 'x' }, null, { id: 5 }], translations: { translations: [{ iso_639_1: 'es', data: { title: 'Línea\nuno', overview: 'x'.repeat(5000) } }] } })
  assert.equal(row.poster, null)
  assert.equal(row.backdrop, null)
  assert.equal(row.release_date, null)
  assert.equal(row.year, null)
  assert.equal(row.popularity, null)
  assert.equal(row.genres, '[5]')
  assert.equal(row.title_es, 'Línea uno')
  assert.equal(row.overview, movie.overview)
})

test('tmdb-initial loads the export by popularity, skips video/adult, and resumes after an interruption', async function (t) {
  var movies = [{ id: 31975, popularity: 99, video: true, adult: false }, { id: 77, popularity: 50, adult: true }]
  for (var id = 1; id <= 30; id++) movies.push({ id: id, popularity: 100 - id, video: false, adult: false })
  var fail = true, details = 0
  var db = setup(t, {
    'movie_ids_12_17_2026': function () { return exportFile(movies) },
    'tv_series_ids_12_17_2026': function () { return exportFile([{ id: 500, popularity: 3 }]) },
    '/3/movie/(\\d+)\\?': function (m) {
      if (++details === 25 && fail) return new Response('{}', { status: 500 })
      return detail('movie', +m[1], [3])
    },
    '/3/tv/(\\d+)\\?': function (m) { return detail('series', +m[1]) }
  })
  var first = await db.run('tmdb-initial')
  assert.equal(first.ok, false)
  assert.match(first.error, /TMDB HTTP 500/)
  assert.equal(db.count(), 19) // first batch of 20 committed; id 3 has no IMDb id
  assert.equal(JSON.parse(db.sqlite.prepare("SELECT cursor FROM sync_state WHERE job = 'tmdb-initial'").get().cursor).index, 20)
  fail = false
  db.calls.length = 0
  var second = await db.run('tmdb-initial')
  assert.equal(second.ok, true)
  assert.equal(second.done, true)
  assert.equal(db.calls.filter(function (url) { return /files\.tmdb/.test(url) }).length, 0) // stored queue reused
  assert.equal(db.calls.filter(function (url) { return /\/3\/(movie|tv)\//.test(url) }).length, 11) // movies 20-30: series came first by rank
  assert.equal(db.count(), 30) // 30 movies without id 3, plus 1 series
  assert.equal(db.media('tt0000077'), undefined)
  assert.equal(db.media('tt0031975'), undefined)
  assert.equal(db.media('tt0000001').rating, 0)
  assert.ok(db.sqlite.prepare("SELECT last_success FROM sync_state WHERE job = 'tmdb-initial'").get().last_success)
  db.calls.length = 0
  assert.equal((await db.run('tmdb-initial')).ok, true) // idempotent: finished queue within reloadDays → no requests
  assert.equal(db.calls.length, 0)
})

test('tmdb-initial --limit advances in slices and records success only when finished', async function (t) {
  var db = setup(t, {
    'movie_ids': function () { return exportFile([1, 2, 3].map(function (id) { return { id: id, popularity: id, video: false, adult: false } })) },
    'tv_series_ids': function () { return exportFile([{ id: 9, popularity: 1 }]) },
    '/3/movie/(\\d+)\\?': function (m) { return detail('movie', +m[1]) },
    '/3/tv/(\\d+)\\?': function (m) { return detail('series', +m[1]) }
  })
  var result = await db.run('tmdb-initial', { limit: 2 })
  assert.deepEqual([result.done, result.remaining], [false, 2])
  assert.equal(db.sqlite.prepare("SELECT last_success FROM sync_state WHERE job = 'tmdb-initial'").get().last_success, null)
  assert.equal((await db.run('tmdb-initial', { limit: 2 })).done, true)
  assert.equal(db.count(), 4)
  var empty = setup(t, { 'movie_ids': function () { return exportFile([]) } })
  assert.equal((await empty.run('tmdb-initial')).error, 'Empty TMDB export')
})

test('tmdb-changes refreshes only stored titles, rolls the oldest rows, ranks featured and keeps ranks when trending fails', async function (t) {
  var trendingMovie = JSON.parse(fixture('tmdb-trending-movie.json')), trendingTv = JSON.parse(fixture('tmdb-trending-tv.json'))
  var trendingFails = false
  var db = setup(t, {
    '/3/movie/changes': function () { return { results: [{ id: 1, adult: false }, { id: 2, adult: false }, { id: 999 }], page: 1, total_pages: 1 } },
    '/3/tv/changes': function () { return { results: [], total_pages: 1 } },
    '/3/trending/movie/week': function () { return trendingFails ? new Response('{}', { status: 500 }) : trendingMovie },
    '/3/trending/tv/week': function () { return trendingTv },
    '/3/movie/1003596\\?': function () { return movie },
    '/3/tv/337372\\?': function () { return series },
    '/3/tv/259909\\?': function () { return detail('series', 259909) },
    '/3/movie/(\\d+)\\?': function (m) { return +m[1] === 3 ? new Response('{}', { status: 404 }) : detail('movie', +m[1]) }
  })
  insert(db.sqlite, 'tt0000001', { tmdb_id: 1, updated_at: '2026-12-17T00:00:00.000Z' })
  insert(db.sqlite, 'tt0000002', { tmdb_id: 2, updated_at: '2026-12-17T00:00:00.000Z' })
  insert(db.sqlite, 'tt0000003', { tmdb_id: 3, updated_at: '2026-06-01T00:00:00.000Z' }) // oldest, gone from TMDB
  insert(db.sqlite, 'tt0000004', { tmdb_id: 4, updated_at: '2026-07-01T00:00:00.000Z' })
  insert(db.sqlite, 'tt9999999') // legacy IMDb row: never refreshed by TMDB
  var result = await db.run('tmdb-changes')
  assert.equal(result.ok, true, result.error)
  assert.equal(result.changed, 2)
  assert.ok(!db.calls.some(function (url) { return /\/movie\/999\?/.test(url) }))
  assert.equal(db.media('tt0000001').title, 'Movie 1')
  assert.equal(db.media('tt0000001').rating, 5) // IMDb rating kept
  assert.equal(db.media('tt0000003'), undefined)
  assert.equal(db.media('tt0000004').updated_at, new Date(now).toISOString())
  assert.equal(db.media('tt9999999').title, 'tt9999999')
  assert.match(db.calls.find(function (url) { return /movie\/changes/.test(url) }), /start_date=2026-12-17&end_date=2026-12-18/)
  assert.equal(db.media('tt21357150').featured_rank, 1) // missing trending title loaded on the spot
  assert.equal(db.media('tt47723123').featured_rank, 1)
  assert.equal(db.media('tt0259909').featured_rank, 2)
  trendingFails = true
  var failed = await db.run('tmdb-changes')
  assert.equal(failed.ok, false)
  assert.equal(db.media('tt21357150').featured_rank, 1)
  assert.match(db.sqlite.prepare("SELECT last_error FROM sync_state WHERE job = 'tmdb-changes'").get().last_error, /TMDB HTTP 500/)
})

test('imdb-ratings streams the gzip file and updates only stored titles in one pass', async function (t) {
  var db = setup(t, { 'title\\.ratings': function () { return gzipSync(fixture('imdb-ratings.tsv') + 'bad\tx\t1\n') } })
  insert(db.sqlite, 'tt0000001', { rating: 0, votes: 0 })
  insert(db.sqlite, 'tt0000099', { rating: 7, votes: 9 })
  var result = await db.run('imdb-ratings')
  assert.deepEqual([result.ok, result.updated], [true, 1])
  assert.deepEqual({ ...db.sqlite.prepare('SELECT rating, votes FROM media WHERE id = ?').get('tt0000001') }, { rating: 5.7, votes: 2247 })
  assert.equal(db.media('tt0000099').rating, 7)
  assert.equal(db.count(), 2)
  var empty = setup(t, { 'title\\.ratings': function () { return gzipSync('tconst\taverageRating\tnumVotes\n') } })
  assert.match((await empty.run('imdb-ratings')).error, /refusing/)
})

test('one failing job does not stop the others and is recorded', async function (t) {
  var db = setup(t, { 'title\\.ratings': function () { return gzipSync(fixture('imdb-ratings.tsv')) } })
  insert(db.sqlite, 'tt0000001')
  var failed = await runJob(db.sqlite, 'tmdb-changes', { fetch: async function () { throw new Error('offline') }, env: {}, sleep: async function () {} })
  assert.deepEqual([failed.ok, failed.error], [false, 'TMDB_API_KEY missing'])
  assert.equal((await db.run('imdb-ratings')).ok, true)
  var states = Object.fromEntries(db.sqlite.prepare('SELECT job, last_success, last_error FROM sync_state').all().map(function (row) { return [row.job, row] }))
  assert.match(states['tmdb-changes'].last_error, /TMDB_API_KEY missing/)
  assert.equal(states['tmdb-changes'].last_success, null)
  assert.ok(states['imdb-ratings'].last_success)
  assert.equal(states['imdb-ratings'].last_error, null)
})

test('prune removes expired and least popular rows but never titles saved in lists, nor progress', async function (t) {
  var db = setup(t)
  var profile = crypto.randomUUID(), hash = 'b'.repeat(40)
  db.sqlite.prepare('INSERT INTO profiles (id, household_key, name) VALUES (?, ?, ?)').run(profile, 'shared', 'Ana')
  db.sqlite.prepare('INSERT INTO list_items (profile_id, list, item_id, item_json) VALUES (?, ?, ?, ?)').run(profile, 'favorites', hash, JSON.stringify({ id: hash, imdb: 'tt0000001' }))
  db.sqlite.prepare('INSERT INTO list_items (profile_id, list, item_id, item_json) VALUES (?, ?, ?, ?)').run(profile, 'wishlist', 'c'.repeat(40), JSON.stringify({ id: 'c'.repeat(40) }))
  db.sqlite.prepare('INSERT INTO progress (profile_id, item_id, file_id, path, position, duration, finished) VALUES (?, ?, 1, ?, 1, 2, 0)').run(profile, hash, 'a.mkv')
  insert(db.sqlite, 'tt0000001', { tmdb_id: 1, updated_at: '2026-01-01T00:00:00.000Z' }) // expired but saved
  insert(db.sqlite, 'tt0000002', { tmdb_id: 2, updated_at: '2026-01-01T00:00:00.000Z' }) // expired
  insert(db.sqlite, 'tt0000003', { tmdb_id: 3, updated_at: '2026-12-01T00:00:00.000Z' })
  insert(db.sqlite, 'tt0000004') // legacy IMDb row
  insert(db.sqlite, 'tt0000005', { tmdb_id: 5, updated_at: '2026-01-01T00:00:00.000Z' })
  db.sqlite.prepare('INSERT INTO title_favorites (profile_id, imdb, item_json) VALUES (?, ?, ?)').run(profile, 'tt0000005', '{"id":"tt0000005"}')
  var result = await db.run('prune')
  assert.deepEqual([result.ok, result.expired, result.trimmed], [true, 1, 0])
  assert.ok(db.media('tt0000001'))
  assert.ok(db.media('tt0000005'))
  assert.equal(db.media('tt0000002'), undefined)
  for (var i = 10; i < 400; i++) insert(db.sqlite, 'tt' + String(i).padStart(7, '0'), { popularity: i, overview: 'x'.repeat(1000) })
  var trimmed = await db.run('prune', {}) // default cap: nothing to trim
  assert.equal(trimmed.trimmed, 0)
  var { providers } = await import('./catalog-sync.mjs')
  var cap = providers.catalog.maxBytes
  providers.catalog.maxBytes = 100000
  t.after(function () { providers.catalog.maxBytes = cap })
  var capped = await db.run('prune')
  assert.ok(capped.trimmed > 0)
  assert.ok(db.media('tt0000001'))
  assert.equal(db.media('tt0000010'), undefined) // least popular first
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM progress').get().n, 1)
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM list_items').get().n, 2)
  assert.ok(db.media('tt0000005'))
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM title_favorites').get().n, 1)
})

test('the export keeps only the top N while streaming, and ratings commit in batches of 5,000', async function (t) {
  var { providers } = await import('./catalog-sync.mjs')
  var subset = providers['tmdb-export'].subset
  providers['tmdb-export'].subset = { movie: 2, series: 1 }
  t.after(function () { providers['tmdb-export'].subset = subset })
  var popularity = [5, 9, 1, 7, 3, 8, 2, 6, 4, 10, 0.5] // 11 entries > 4×2: trims mid-stream
  var db = setup(t, {
    'movie_ids': function () { return exportFile(popularity.map(function (p, i) { return { id: i + 1, popularity: p, video: false, adult: false } })) },
    'tv_series_ids': function () { return exportFile([{ id: 1, popularity: 1 }, { id: 2, popularity: 2 }]) },
    '/3/movie/(\\d+)\\?': function (m) { return detail('movie', +m[1]) },
    '/3/tv/(\\d+)\\?': function (m) { return detail('series', +m[1]) },
    'title\\.ratings': function () {
      var lines = ['tconst\taverageRating\tnumVotes']
      for (var i = 1; i <= 5002; i++) lines.push('tt' + String(i).padStart(7, '0') + '\t6\t' + i)
      return gzipSync(lines.join('\n') + '\n')
    }
  })
  assert.equal((await db.run('tmdb-initial', { limit: 1 })).done, false)
  var queue = function () { return db.sqlite.prepare("SELECT cursor FROM sync_state WHERE job = 'tmdb-initial-queue'").get() }
  assert.deepEqual(JSON.parse(queue().cursor).items, ['m10', 's2', 'm2'])
  assert.equal((await db.run('tmdb-initial')).done, true)
  assert.equal(queue(), undefined) // the finished queue is dropped; the cursor keeps its total
  assert.deepEqual(JSON.parse(db.sqlite.prepare("SELECT cursor FROM sync_state WHERE job = 'tmdb-initial'").get().cursor), { date: '2026-12-17', index: 3, total: 3 })
  var calls = db.calls.length
  assert.deepEqual(await db.run('tmdb-initial'), { job: 'tmdb-initial', ok: true, done: true, loaded: 0, remaining: 0 })
  assert.equal(db.calls.length, calls) // no export download before reloadDays
  for (var i = 3; i <= 5002; i++) if (i !== 10) insert(db.sqlite, 'tt' + String(i).padStart(7, '0')) // 2 and 10 came from TMDB
  var ratings = await db.run('imdb-ratings')
  assert.deepEqual([ratings.ok, ratings.updated], [true, 5001])
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM media WHERE rating = 6').get().n, 5001)
})

test('russian-titles adds only Wikidata titles outside the catalog whose torrents the app would find, resumable and monthly', async function (t) {
  var rarbgFails = false, ids = ['tt0000001', 'tt0000002', 'tt0000003', 'tt0000004', 'tt0000005', 'bad']
  var db = setup(t, {
    'query\\.wikidata': function (_, options) {
      assert.match(options.headers['user-agent'], /tv-center-sync-bot/)
      return { results: { bindings: ids.map(function (id) { return { imdb: { type: 'literal', value: id } } }) } }
    },
    '/3/find/(tt\\d+)\\?': function (m) {
      var n = +m[1].slice(2)
      if (n === 2 || n === 5) return { movie_results: [{ id: n, title: 'Movie ' + n }], tv_results: [] }
      if (n === 3) return { movie_results: [], tv_results: [{ id: n, name: 'Show ' + n }] }
      return { movie_results: [], tv_results: [] }
    },
    'therarbg': function (m) {
      if (rarbgFails) return new Response('', { status: 503 })
      var q = new URL(m.input).searchParams, n = +q.get('q').split(' ')[1]
      // Show 3 only has torrents of another title; Movie 2 and 5 have their own.
      return { results: [{ imdb: n === 3 ? 'tt0000009' : 'tt000000' + n, name: q.get('q') + ' 1080p', infoHash: 'a'.repeat(40), seeders: 5 }] }
    },
    '/3/movie/(\\d+)\\?': function (m) { return detail('movie', +m[1]) },
    '/3/tv/(\\d+)\\?': function (m) { return detail('series', +m[1]) }
  })
  insert(db.sqlite, 'tt0000001')
  var first = await db.run('russian-titles', { limit: 2 })
  assert.deepEqual([first.ok, first.done, first.added, first.remaining], [true, false, 1, 2])
  assert.ok(db.calls.some(function (url) { return /therarbg.*q=Movie\+2&category=movies&sort=seeders&limit=250/.test(url) }))
  assert.ok(db.calls.some(function (url) { return /therarbg.*q=Show\+3&category=tv/.test(url) }))
  assert.equal(db.calls.filter(function (url) { return /find\/tt0000001/.test(url) }).length, 0) // already in the catalog
  rarbgFails = true
  var failed = await db.run('russian-titles')
  assert.deepEqual([failed.ok, failed.error], [false, 'RarBg HTTP 503'])
  rarbgFails = false
  var second = await db.run('russian-titles')
  assert.deepEqual([second.ok, second.done, second.added, second.remaining], [true, true, 1, 0])
  assert.deepEqual(db.sqlite.prepare("SELECT id FROM media WHERE id != 'tt0000001' ORDER BY id").all().map(function (r) { return r.id }), ['tt0000002', 'tt0000005'])
  assert.equal(db.media('tt0000005').title, 'Movie 5')
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM sync_state WHERE job = 'russian-titles-queue'").get().n, 0)
  var calls = db.calls.length
  assert.deepEqual((await db.run('russian-titles')).added, 0)
  assert.equal(db.calls.length, calls) // finished and fresh: no requests
  var later = await db.run('russian-titles', { now: function () { return now + 31 * 86400000 } })
  assert.deepEqual([later.ok, later.done, later.added], [true, true, 0])
  assert.equal(db.calls.slice(calls).filter(function (url) { return /find\/tt000000[25]/.test(url) }).length, 0) // added ones are not rechecked
})

test('the daemon runs due jobs, slices tmdb-initial until done, retries only failures and skips the backup hour', async function (t) {
  var { tick, dueJobs } = await import('./sync.mjs')
  var db = setup(t, {
    'movie_ids': function () { return exportFile([1, 2, 3].map(function (id) { return { id: id, popularity: id, video: false, adult: false } })) },
    'tv_series_ids': function () { return exportFile([{ id: 9, popularity: 1 }]) },
    '/3/movie/(\\d+)\\?': function (m) { return detail('movie', +m[1]) },
    '/3/tv/(\\d+)\\?': function (m) { return detail('series', +m[1]) },
    'title\\.ratings': function () { return gzipSync(fixture('imdb-ratings.tsv')) }
  })
  function deps(at) { return { fetch: db.fetch, env: { TMDB_API_KEY: 'k' }, now: function () { return at }, sleep: async function () {}, slice: 2 } }
  var all = ['tmdb-initial', 'tmdb-changes', 'russian-titles', 'imdb-ratings', 'prune']
  var backup = new Date(2026, 11, 18, 4, 30).getTime(), noon = new Date(2026, 11, 18, 12, 0).getTime()
  assert.deepEqual(await tick(db.sqlite, deps(backup)), [])
  assert.equal(db.calls.length, 0)
  var first = await tick(db.sqlite, deps(noon))
  assert.deepEqual(first.map(function (r) { return r.job }), ['tmdb-initial', 'tmdb-initial', ...all.slice(1)])
  assert.deepEqual([first[0].done, first[1].done, db.count()], [false, true, 4])
  assert.equal(first.find(function (r) { return r.job === 'tmdb-changes' }).ok, false) // trending/changes answer 404 here
  assert.deepEqual(dueJobs(db.sqlite, noon + 3600000), ['tmdb-changes', 'russian-titles']) // no Wikidata route here
  assert.deepEqual(dueJobs(db.sqlite, noon + 25 * 3600000), all) // after a long power-off everything is due at start
})
