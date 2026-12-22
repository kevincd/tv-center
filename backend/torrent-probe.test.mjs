import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from './sqlite.mjs'
import { run, pickVideo, main, declared } from './torrent-probe.mjs'

var now = Date.parse('2026-12-18T10:00:00Z')
function hash(n) { return String(n).padStart(40, 'a') }

function setup(t) {
  now = Date.parse('2026-12-18T10:00:00Z')
  var directory = mkdtempSync(join(tmpdir(), 'torrent-probe-'))
  var databases = []
  t.after(function () { databases.forEach(function (d) { d.close() }); rmSync(directory, { recursive: true }) })
  return {
    open(name = 'db.sqlite') { var d = openDatabase(join(directory, name)); databases.push(d); return d.sqlite },
    path(name) { return join(directory, name) }
  }
}

function deps(handler) {
  return { now: function () { return now }, sleep: async function () {}, env: { TORRSERVER_URL: 'http://ts' },
    fetch: async function (url, options) { return handler(String(url), options) } }
}
function json(body) { return new Response(JSON.stringify(body)) }

test('scan pages every category and language and keeps a known IMDb id', async function (t) {
  var sqlite = setup(t).open(), calls = []
  var result = await run(sqlite, 'scan', {}, deps(function (url) {
    var params = new URL(url).searchParams
    calls.push(params.get('category') + '|' + (params.get('language') || '') + '|' + params.get('page'))
    if (params.get('category') !== 'movies' || params.get('language')) return json({ pages: 1, results: [] })
    var page = +params.get('page')
    return json({ pages: 2, results: [
      { infoHash: hash(page).toUpperCase(), name: 'Movie ' + page, imdb: page === 1 ? 'tt0000001' : 'bad', seeders: 10 * page, size: 5 },
      { infoHash: 'nope', name: 'Invalid' }
    ] })
  }))
  assert.equal(result.found, 2)
  assert.deepEqual(calls.slice(0, 3), ['movies||1', 'movies||2', 'movies|Spanish|1'])
  assert.equal(calls.length, 2 + 3 + 4) // movies: 2 pages + 3 languages; tv: 4 queries
  assert.deepEqual(sqlite.prepare('SELECT hash, imdb, category, seeds FROM torrents ORDER BY hash').all().map(function (r) { return { ...r } }), [
    { hash: hash(1), imdb: 'tt0000001', category: 'movie', seeds: 10 }, { hash: hash(2), imdb: null, category: 'movie', seeds: 20 }])
  now += 1000
  await run(sqlite, 'scan', { pages: 1 }, deps(function () { return json({ pages: 1, results: [{ infoHash: hash(1), name: 'Movie 1', seeders: 99 }] }) }))
  assert.deepEqual({ ...sqlite.prepare('SELECT imdb, seeds FROM torrents WHERE hash = ?').get(hash(1)) }, { imdb: 'tt0000001', seeds: 99 })
})

test('catalog batches keep only results with the exact IMDb id and advance the cursor', async function (t) {
  var db = setup(t), sqlite = db.open()
  sqlite.exec("INSERT INTO media (id, title, original_title, type, rating, votes) VALUES ('tt0000001', 'Uno', 'Uno', 'movie', 7, 100), ('tt0000002', 'Dos', 'Dos', 'series', 7, 50)")
  var queries = [], fetch = deps(function (url) {
    var params = new URL(url).searchParams
    queries.push(params.get('q') + '|' + params.get('category'))
    return json({ results: [{ infoHash: hash(params.get('q').length), name: 'x', imdb: params.get('q') === 'Uno' ? 'tt0000001' : 'tt9999999' }] })
  })
  assert.deepEqual(await run(sqlite, 'catalog', { limit: 1 }, fetch), { command: 'catalog', titles: 1, found: 1, done: false })
  assert.deepEqual(await run(sqlite, 'catalog', { limit: 1 }, fetch), { command: 'catalog', titles: 1, found: 0, done: false })
  assert.deepEqual(await run(sqlite, 'catalog', { limit: 1 }, fetch), { command: 'catalog', titles: 0, found: 0, done: true })
  assert.deepEqual(queries, ['Uno|movies', 'Dos|tv'])
})

test('catalog skips unreleased titles and keeps one cursor per release-date window', async function (t) {
  var sqlite = setup(t).open(), queries = []
  sqlite.exec("INSERT INTO media (id, title, original_title, type, rating, votes, release_date) VALUES " +
    "('tt0000001', 'Futura', 'Futura', 'movie', 7, 900, '2027-01-01'), ('tt0000002', 'Nueva', 'Nueva', 'movie', 7, 800, '2026-12-01'), " +
    "('tt0000003', 'Vieja', 'Vieja', 'movie', 7, 700, '1999-05-05'), ('tt0000004', 'Legado', 'Legado', 'movie', 7, 600, NULL)")
  var fetch = deps(function (url) { queries.push(new URL(url).searchParams.get('q')); return json({ results: [] }) })
  await run(sqlite, 'catalog', { since: '2026-01-01' }, fetch)
  assert.deepEqual(queries, ['Nueva'])
  await run(sqlite, 'catalog', { until: '2000-01-01', limit: 1 }, fetch)
  await run(sqlite, 'catalog', {}, fetch)
  assert.deepEqual(queries, ['Nueva', 'Vieja', 'Nueva', 'Vieja', 'Legado'])
  assert.deepEqual(await run(sqlite, 'catalog', { since: '2026-01-01' }, fetch), { command: 'catalog', titles: 0, found: 0, done: true })
})

test('pickVideo takes the largest video of a movie and the first episode of a pack', function () {
  assert.equal(pickVideo([{ path: 'm/Extras/Deleted Scenes.mkv', length: 9 }, { path: 'm/Movie.mkv', length: 90 }, { path: 'm/x.srt', length: 999 }]).path, 'm/Movie.mkv')
  assert.equal(pickVideo([{ path: 's/S01E10.mkv', length: 9 }, { path: 's/S02E01.mkv', length: 9 }, { path: 's/S01E02.mkv', length: 9 }]).path, 's/S01E02.mkv')
  assert.equal(pickVideo([{ path: 'readme.txt', length: 1 }]), null)
})

test('probe runs in parallel, stores tracks, retries failures later and removes only new torrents', async function (t) {
  var sqlite = setup(t).open(), removed = [], inFlight = 0, peak = 0, busy = 0
  var insert = sqlite.prepare("INSERT INTO torrents VALUES (?, NULL, ?, 1, 'movie', ?, '2026-01-01', '2026-01-01')")
  ;[1, 2, 3, 4].forEach(function (n) { insert.run(hash(n), 'T' + n, n + 5) })
  var handler = async function (url, options) {
    if (url === 'http://ts/torrents') {
      var body = JSON.parse(options.body)
      if (body.action === 'list') return json([{ hash: hash(4).toUpperCase() }]) // already in TorrServer: keep it
      removed.push(body.hash)
      return new Response('')
    }
    var stat = decodeURIComponent(url).match(/btih:(\w{40}).*&stat$/), ffp = url.match(/\/ffp\/(\w{40})\/(\d+)$/)
    inFlight++; peak = Math.max(peak, inFlight)
    await new Promise(function (resolve) { setTimeout(resolve, 5) })
    inFlight--
    if (stat && stat[1] === hash(3)) throw Object.assign(new Error('timed out'), { name: 'TimeoutError' })
    if (stat && stat[1] === hash(2)) return json({ hash: hash(2), file_stats: [{ id: 1, path: 'notes.txt', length: 3 }] })
    if (stat) return json({ hash: stat[1], file_stats: [{ id: 1, path: 'Extras/a.mkv', length: 1 }, { id: 2, path: 'Movie.mkv', length: 50 }] })
    assert.equal(ffp[2], '2')
    if (ffp[1] === hash(4)) return json({ streams: [] })
    if (ffp[1] === hash(1) && ++busy < 3) return new Response('', { status: 400 }) // recovered by the in-place retries
    return json({ streams: [{ codec_type: 'video', tags: { language: 'spa' } }, { codec_type: 'audio', codec_name: 'aac', tags: { language: 'SPA', title: 'Spanish (European)' } },
      { codec_type: 'audio', tags: { language: 'und' } }, { codec_type: 'subtitle', tags: { language: 'eng' }, disposition: { forced: 1 } }] })
  }
  var result = await run(sqlite, 'probe', { concurrency: 2 }, deps(handler))
  assert.deepEqual(result, { command: 'probe', probed: 4, ok: 1, no_video: 1, no_peers: 1, error: 1 })
  assert.equal(peak, 2)
  assert.deepEqual(removed.sort(), [hash(1), hash(2), hash(3)])
  var ok = sqlite.prepare('SELECT * FROM torrent_probe WHERE hash = ?').get(hash(1))
  assert.equal(ok.file, 'Movie.mkv')
  assert.equal(busy, 3)
  assert.deepEqual(JSON.parse(ok.audio), [{ lang: 'spa', title: 'Spanish (European)', codec: 'aac' }, { lang: null, title: null, codec: null }])
  assert.deepEqual(JSON.parse(ok.subs), [{ lang: 'eng', title: null, forced: true }])
  var failed = sqlite.prepare('SELECT status, attempts, next_try FROM torrent_probe WHERE hash = ?').get(hash(3))
  assert.deepEqual({ ...failed }, { status: 'no_peers', attempts: 1, next_try: '2026-12-19T10:00:00.000Z' })
  assert.deepEqual(await run(sqlite, 'probe', {}, deps(handler)), { command: 'probe', probed: 0 }) // retry not due yet
  now += 2 * 86400000
  await run(sqlite, 'probe', {}, deps(handler))
  assert.deepEqual({ ...sqlite.prepare('SELECT attempts, next_try FROM torrent_probe WHERE hash = ?').get(hash(3)) }, { attempts: 2, next_try: '2026-12-22T10:00:00.000Z' })
})

test('probe samples the most seeded torrent per title and declared language; a failure hands the slot to the next one', async function (t) {
  var sqlite = setup(t).open(), probed = []
  var insert = sqlite.prepare("INSERT INTO torrents VALUES (?, ?, ?, ?, 'movie', ?, '2026-01-01', '2026-01-01')")
  insert.run(hash(1), 'tt0000001', 'Film 1080p REMUX', 30, 10)
  insert.run(hash(2), 'tt0000001', 'Film 1080p x265', 5, 50)
  insert.run(hash(6), 'tt0000001', 'Film 1080p dead', 90, 4) // under the seed minimum: never probed
  insert.run(hash(3), 'tt0000001', 'Film 720p', 1, 7)
  insert.run(hash(4), 'tt0000001', 'Film 4K HDR', 1, 9)
  insert.run(hash(5), 'tt0000002', 'Other 1080p', 1, 8)
  insert.run(hash(10), 'tt0000001', 'Film [720p][Esp]', 0, 6) // the only Spanish one: its own slot
  // Probed under the old largest-first rule: a finished probe that is not the most seeded does not fill the slot.
  sqlite.exec("INSERT INTO torrent_probe (hash, status, probed_at, attempts) VALUES ('" + hash(4) + "', 'ok', '2026-01-01', 1)")
  var handler = function (url, options) {
    if (url === 'http://ts/torrents') return JSON.parse(options.body).action === 'list' ? json([]) : new Response('')
    var stat = decodeURIComponent(url).match(/btih:(\w{40}).*&stat$/)
    if (stat) {
      probed.push(stat[1])
      if (stat[1] === hash(2)) throw Object.assign(new Error('timed out'), { name: 'TimeoutError' })
      return json({ hash: stat[1], file_stats: [{ id: 1, path: 'a.mkv', length: 1 }] })
    }
    return json({ streams: [{ codec_type: 'audio', tags: { language: 'eng' } }] })
  }
  await run(sqlite, 'probe', { concurrency: 1 }, deps(handler))
  assert.deepEqual(probed, [hash(2), hash(5), hash(10)])
  probed = []
  await run(sqlite, 'probe', { concurrency: 1 }, deps(handler))
  assert.deepEqual(probed, [hash(1)]) // the failed one waits, the next seeded takes its place
  probed = []
  await run(sqlite, 'probe', { concurrency: 1, perGroup: 3 }, deps(handler))
  assert.deepEqual(probed, [hash(3)]) // third slot (1 and 4 are done); the failed one is not due yet, the dead one is skipped
})

test('probe removes the torrents a stopped run left in TorrServer, and only those', async function (t) {
  var sqlite = setup(t).open(), removed = []
  sqlite.exec("INSERT INTO sync_state (job, cursor) VALUES ('torrent-probe', '[\"" + hash(9) + "\"]')")
  await run(sqlite, 'probe', {}, deps(function (url, options) {
    var body = JSON.parse(options.body)
    if (body.action === 'list') return json([{ hash: hash(8) }])
    removed.push(body.hash)
    return new Response('')
  }))
  assert.deepEqual(removed, [hash(9)])
  assert.equal(sqlite.prepare("SELECT cursor FROM sync_state WHERE job = 'torrent-probe'").get().cursor, '[]')
})

test('merge copies torrents and probes without replacing a finished probe', async function (t) {
  var db = setup(t), pi = db.open('pi.sqlite'), laptop = db.open('laptop.sqlite')
  for (var sqlite of [pi, laptop]) sqlite.exec("INSERT INTO torrents VALUES ('" + hash(1) + "', NULL, 'A', 1, 'movie', 1, '2026-01-01', '2026-01-01')")
  pi.exec("INSERT INTO torrent_probe VALUES ('" + hash(1) + "', 'ok', 'a.mkv', '[]', '[]', '[]', '2026-01-01', 1, NULL)")
  laptop.exec("UPDATE torrents SET imdb = 'tt0000001', seeds = 50, seeds_at = '2026-02-01'")
  laptop.exec("INSERT INTO torrents VALUES ('" + hash(2) + "', NULL, 'B', 1, 'series', 9, '2026-02-01', '2026-02-01')")
  laptop.exec("INSERT INTO torrent_probe VALUES ('" + hash(1) + "', 'error', NULL, NULL, NULL, NULL, '2026-02-01', 1, '2026-02-02'), ('" + hash(2) + "', 'ok', 'b.mkv', '[]', '[{\"lang\":\"spa\"}]', '[]', '2026-02-01', 1, NULL)")
  assert.deepEqual(await run(pi, 'merge', { from: db.path('laptop.sqlite') }), { command: 'merge', torrents: 1, probes: 1 })
  assert.deepEqual({ ...pi.prepare('SELECT imdb, seeds FROM torrents WHERE hash = ?').get(hash(1)) }, { imdb: 'tt0000001', seeds: 50 })
  assert.equal(pi.prepare('SELECT status FROM torrent_probe WHERE hash = ?').get(hash(1)).status, 'ok')
  assert.equal(pi.prepare('SELECT audio FROM torrent_probe WHERE hash = ?').get(hash(2)).audio, '[{"lang":"spa"}]')
})

test('declared reads the language markers of a release name', function () {
  assert.equal(declared('Film [Bluray 720p][Esp]'), 'Spanish')
  assert.equal(declared('Film 1080p Castellano Latino'), 'Spanish')
  assert.equal(declared('Film 1080p Latino'), '')
  assert.equal(declared('Film.2026.1080p.WEB'), '')
  assert.equal(declared('Фильм 2026 1080p'), 'Russian')
})

test('main rejects unknown commands and bad options', async function () {
  await assert.rejects(main(['nope'], {}), /Usage/)
  await assert.rejects(main(['probe', '--concurrency', '0'], {}), /Usage/)
  await assert.rejects(main(['merge', '--from'], {}), /Usage/)
  await assert.rejects(main(['probe', '--per-group', 'x'], {}), /Usage/)
  await assert.rejects(main(['catalog', '--since', '2026'], {}), /Usage/)
})
