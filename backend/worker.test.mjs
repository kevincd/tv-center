import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import worker from './worker.mjs'

var migration = ['0001_profiles.sql', '0002_sources.sql', '0003_progress.sql', '0004_media.sql', '0005_catalog_sync.sql', '0006_torrents.sql', '0007_title_favorites.sql', '0008_progress_imdb.sql', '0009_progress_settings.sql'].map(function (f) { return readFileSync(new URL('./migrations/' + f, import.meta.url), 'utf8') }).join('\n')
var origin = 'https://kevincd.github.io'
var hash = 'a'.repeat(40)
var item = { id: hash, title: 'Example 2025 Castellano', magnet: 'magnet:?xt=urn:btih:' + hash, seeds: 12, description: '1 GB · 12 seeds' }

// Execute the production SQL against real SQLite; only adapt D1's result envelope.
function d1(sqlite) {
  var executions = new WeakMap()
  return {
    prepare(sql) {
      var statement = sqlite.prepare(sql)
      var args = []
      var prepared = {
        bind(...values) { args = values; return this },
        async all() { return { results: statement.all(...args) } },
        async first() { return statement.get(...args) || null },
        async run() { return statement.run(...args) }
      }
      executions.set(prepared, function () { return statement.run(...args) })
      return prepared
    },
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE')
      try {
        var result = statements.map(function (statement) { return executions.get(statement)() })
        sqlite.exec('COMMIT')
        return result
      } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    }
  }
}

function fixture(t) {
  var directory = mkdtempSync(join(tmpdir(), 'tv-center-'))
  var file = join(directory, 'profiles.sqlite')
  var sqlite = new DatabaseSync(file)
  sqlite.exec('PRAGMA foreign_keys = ON')
  sqlite.exec(migration)
  var env = { DB: d1(sqlite), ALLOWED_ORIGINS: origin }
  t.after(function () { sqlite.close(); rmSync(directory, { recursive: true }) })
  return {
    env: env,
    async request(path, method = 'GET', body, ip = '203.0.113.1', headers = {}) {
      var request = new Request('https://api.example/api' + path, {
        method: method,
        headers: { Origin: origin, 'CF-Connecting-IP': ip, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
      var response = await worker.fetch(request, env)
      return { status: response.status, headers: response.headers, data: response.status === 204 ? null : await response.json() }
    },
    restart() {
      sqlite.close()
      sqlite = new DatabaseSync(file)
      sqlite.exec('PRAGMA foreign_keys = ON')
      env.DB = d1(sqlite)
    },
    legacyProfile(household, name) {
      var id = crypto.randomUUID()
      sqlite.prepare('INSERT INTO profiles (id, household_key, name) VALUES (?, ?, ?)').run(id, household, name)
      sqlite.prepare('INSERT INTO list_items (profile_id, list, item_id, item_json) VALUES (?, ?, ?, ?)').run(id, 'favorites', hash, JSON.stringify(item))
      return id
    }
  }
}

test('title favorites save canonical movies/series without a torrent, survive restart and keep legacy APIs', async function (t) {
  var f = fixture(t), calls = 0
  f.env.OMDB_API_KEY = 'test-key'
  t.mock.method(globalThis, 'fetch', function () { calls++; throw new Error('No upstream allowed') })
  var profile = (await f.request('/profiles', 'POST', { name: 'Title viewer' })).data.profile.id
  for (var [id, type] of [['tt1234567', 'movie'], ['tt7654321', 'series']]) {
    await f.env.DB.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes, title_es, genres) VALUES (?, ?, ?, ?, 2020, 8, 100, ?, ?)').bind(id, 'Original', 'Original', type, 'Título español', '[18]').run()
    var path = '/profiles/' + profile + '/titles/' + id
    var saved = await f.request(path, 'PUT')
    assert.equal(saved.status, 200)
    assert.equal(saved.data.item.id, id)
    assert.equal(saved.data.item.type, type)
    assert.equal(saved.data.item.titleEs, 'Título español')
    assert.deepEqual(saved.data.item.genres, ['Drama'])
    assert.ok(saved.data.item.poster.startsWith('https://'))
    assert.equal(saved.data.item.magnet, undefined)
    assert.ok(saved.data.item.savedAt)
    assert.equal((await f.request(path, 'PUT')).data.item.savedAt, saved.data.item.savedAt)
  }
  f.restart()
  assert.equal((await f.request('/profiles/' + profile + '/titles')).data.items.length, 2)
  assert.deepEqual((await f.request('/profiles/' + profile + '/lists')).data.lists, { favorites: [], downloaded: [], wishlist: [] })
  assert.deepEqual((await f.request('/profiles/' + profile + '/progress')).data.progress, [])
  assert.equal(calls, 0)
})

test('title routes validate identity, reject client metadata, honor READ_ONLY and are idempotent', async function (t) {
  var f = fixture(t), profile = (await f.request('/profiles', 'POST', { name: 'Validation' })).data.profile.id
  var path = '/profiles/' + profile + '/titles'
  assert.equal((await f.request(path + '/tt9999999', 'PUT')).status, 404)
  for (var id of ['bad', hash, 'tt1234', 'TT1234567', 'tt1234567890123']) assert.equal((await f.request(path + '/' + id, 'PUT')).status, 400)
  assert.equal((await f.request(path + '/tt1234567', 'PUT', { title: 'Untrusted' })).status, 400)
  assert.equal((await f.request(path, 'POST', {})).status, 405)
  assert.equal((await f.request(path + '/tt1234567')).status, 405)
  assert.equal((await f.request('/profiles/' + crypto.randomUUID() + '/titles')).status, 404)
  assert.equal((await f.request(path + '/tt1234567', 'DELETE')).status, 200)
  f.env.READ_ONLY = '1'
  assert.equal((await f.request(path)).status, 200)
  assert.equal((await f.request(path + '/tt1234567', 'PUT')).status, 503)
  assert.equal((await f.request(path + '/tt1234567', 'DELETE')).status, 503)
})

test('title removal is atomic on both D1 and SQLite adapters and affects only matching favorites', async function (t) {
  for (var real of [false, true]) {
    var f = fixture(t)
    if (real) {
      var { openDatabase } = await import('./sqlite.mjs')
      var database = openDatabase(':memory:')
      t.after(database.close)
      f.env.DB = database.DB
    }
    var profile = (await f.request('/profiles', 'POST', { name: 'One' })).data.profile.id
    var other = (await f.request('/profiles', 'POST', { name: 'Two' })).data.profile.id
    var id = 'tt1234567', path = '/profiles/' + profile
    await f.env.DB.prepare("INSERT INTO media (id, title, original_title, type, rating, votes) VALUES (?, 'Title', 'Title', 'movie', 8, 1)").bind(id).run()
    assert.equal((await f.request(path + '/titles/' + id, 'PUT')).status, 200)
    var saved = { ...item, imdb: id }
    for (var list of ['favorites', 'downloaded', 'wishlist']) await f.request(path + '/lists/' + list + '/' + hash, 'PUT', saved)
    await f.request('/profiles/' + other + '/lists/favorites/' + hash, 'PUT', saved)
    await f.request(path + '/progress/' + hash + '/1', 'PUT', { path: 'movie.mp4', position: 100, duration: 600 })
    await f.env.DB.prepare("CREATE TRIGGER stop_delete BEFORE DELETE ON title_favorites BEGIN SELECT RAISE(ABORT, 'test failure'); END").run()
    assert.equal((await f.request(path + '/titles/' + id, 'DELETE')).status, 503)
    assert.equal((await f.request(path + '/lists')).data.lists.favorites.length, 1)
    assert.equal((await f.request(path + '/titles')).data.items.length, 1)
    await f.env.DB.prepare('DROP TRIGGER stop_delete').run()
    assert.equal((await f.request(path + '/titles/' + id, 'DELETE')).status, 200)
    assert.equal((await f.request(path + '/titles/' + id, 'DELETE')).status, 200)
    var lists = (await f.request(path + '/lists')).data.lists
    assert.equal(lists.favorites.length, 0)
    assert.equal(lists.downloaded[0].magnet, item.magnet)
    assert.equal(lists.wishlist.length, 1)
    assert.equal((await f.request('/profiles/' + other + '/lists')).data.lists.favorites.length, 1)
    assert.equal((await f.request(path + '/progress')).data.progress.length, 1)
    await f.request(path + '/lists/favorites/' + hash, 'PUT', saved)
    assert.equal((await f.request(path + '/titles/' + id, 'DELETE')).status, 200, 'legacy-only favorites also remove')
    assert.equal((await f.request(path + '/lists')).data.lists.favorites.length, 0)
  }
})

test('create, save every list, restart, reopen and remove without affecting other lists', async function (t) {
  var f = fixture(t)
  var created = await f.request('/profiles', 'POST', { name: 'Usuario 1' })
  assert.equal(created.status, 200)
  var id = created.data.profile.id
  var path = '/profiles/' + id + '/lists'
  for (var list of ['favorites', 'downloaded', 'wishlist']) {
    assert.equal((await f.request(path + '/' + list + '/' + hash, 'PUT', item)).status, 200)
  }
  assert.equal((await f.request(path + '/favorites/' + hash, 'PUT', item)).status, 200)
  f.restart()
  assert.equal((await f.request('/profiles')).data.profiles[0].id, id)
  var saved = (await f.request(path)).data.lists
  assert.equal(saved.favorites.length, 1)
  assert.equal(saved.downloaded[0].magnet, item.magnet)
  assert.equal(saved.wishlist[0].title, item.title)
  assert.equal((await f.request(path + '/favorites/' + hash, 'DELETE')).status, 200)
  assert.equal((await f.request(path + '/favorites/' + hash, 'DELETE')).status, 200)
  saved = (await f.request(path)).data.lists
  assert.equal(saved.favorites.length, 0)
  assert.equal(saved.downloaded.length, 1)
  assert.equal(saved.wishlist.length, 1)
})

test('all IPs see the same profiles and can update their lists; lists stay separate per profile', async function (t) {
  var f = fixture(t)
  var a = (await f.request('/profiles', 'POST', { name: 'Uno' })).data.profile.id
  var duplicate = (await f.request('/profiles', 'POST', { name: ' uno ' }, '203.0.113.2')).data.profile.id
  assert.equal(duplicate, a)
  var b = (await f.request('/profiles', 'POST', { name: 'Dos' })).data.profile.id
  assert.equal((await f.request('/profiles')).data.profiles.length, 2)
  var path = '/profiles/' + a + '/lists'
  assert.deepEqual((await f.request('/profiles', 'GET', undefined, '203.0.113.2')).data.profiles, (await f.request('/profiles')).data.profiles)
  for (var list of ['favorites', 'downloaded', 'wishlist']) {
    assert.equal((await f.request(path + '/' + list + '/' + hash, 'PUT', item, '203.0.113.2')).status, 200)
    assert.equal((await f.request(path)).data.lists[list].length, 1)
    assert.equal((await f.request('/profiles/' + b + '/lists')).data.lists[list].length, 0)
    assert.equal((await f.request(path + '/' + list + '/' + hash, 'DELETE', undefined, '203.0.113.3')).status, 200)
    assert.equal((await f.request(path)).data.lists[list].length, 0)
  }
  assert.equal((await f.request('/profiles/' + crypto.randomUUID() + '/lists')).status, 404)
})

test('legacy IP-scoped profiles, duplicate aliases and saved items survive unchanged', async function (t) {
  var f = fixture(t)
  var a = f.legacyProfile('old-household-one', 'Casa')
  var b = f.legacyProfile('old-household-two', 'Casa')
  f.restart()
  var profiles = (await f.request('/profiles', 'GET', undefined, '203.0.113.99')).data.profiles
  assert.deepEqual(new Set(profiles.map(function (p) { return p.id })), new Set([a, b]))
  assert.ok(profiles.every(function (p) { return p.name === 'Casa' }))
  for (var id of [a, b]) {
    assert.equal((await f.request('/profiles/' + id + '/lists')).data.lists.favorites[0].magnet, item.magnet)
  }
  var repeated = await f.request('/profiles', 'POST', { name: 'casa' })
  assert.ok([a, b].includes(repeated.data.profile.id))
  assert.equal((await f.request('/profiles')).data.profiles.length, 2)
  var concurrent = await Promise.all([
    f.request('/profiles', 'POST', { name: 'Nuevo' }),
    f.request('/profiles', 'POST', { name: 'Nuevo' }, '203.0.113.2')
  ])
  assert.equal(concurrent[0].data.profile.id, concurrent[1].data.profile.id)
})

test('concurrent independent item writes do not replace the list', async function (t) {
  var f = fixture(t)
  var id = (await f.request('/profiles', 'POST', { name: 'Concurrent' })).data.profile.id
  var path = '/profiles/' + id + '/lists'
  var otherHash = 'b'.repeat(40)
  var other = { ...item, id: otherHash, magnet: 'magnet:?xt=urn:btih:' + otherHash }
  var results = await Promise.all([f.request(path + '/wishlist/' + hash, 'PUT', item), f.request(path + '/wishlist/' + otherHash, 'PUT', other)])
  assert.ok(results.every(function (result) { return result.status === 200 }))
  assert.equal((await f.request(path)).data.lists.wishlist.length, 2)
})

test('reject invalid bodies, mismatched magnets and oversized requests without losing saved items', async function (t) {
  var f = fixture(t)
  for (var name of ['', ' ', 'x'.repeat(41), 12, '\u0000']) {
    assert.equal((await f.request('/profiles', 'POST', { name: name })).status, 400)
  }
  var id = (await f.request('/profiles', 'POST', { name: "O'Brien" })).data.profile.id
  var path = '/profiles/' + id + '/lists/favorites/' + hash
  await f.request(path, 'PUT', item)
  for (var bad of [{ ...item, magnet: 'javascript:alert(1)' }, { ...item, magnet: 'magnet:?xt=urn:btih:' + 'b'.repeat(40) }, { ...item, title: '' }, { ...item, seeds: -1 }, { ...item, imdb: {} }, null]) {
    assert.equal((await f.request(path, 'PUT', bad)).status, 400)
  }
  assert.equal((await f.request('/profiles', 'POST', { name: 'x'.repeat(9000) })).status, 413)
  assert.equal((await f.request('/profiles', 'POST', { name: 'No' }, undefined, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await f.request('/profiles/' + id + '/lists')).data.lists.favorites[0].title, item.title)
  var malformed = await worker.fetch(new Request('https://api.example/api/profiles', { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.1', 'Content-Type': 'application/json' }, body: '{' }), f.env)
  assert.equal(malformed.status, 400)
})

test('CORS and storage failures are handled; IP headers and secrets are no longer required', async function (t) {
  var f = fixture(t)
  var preflight = await f.request('/profiles', 'OPTIONS')
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin)
  assert.equal((await f.request('/profiles')).headers.get('Cache-Control'), 'no-store')
  assert.equal((await f.request('/profiles', 'GET', undefined, undefined, { Origin: 'https://untrusted.example' })).status, 403)
  var missingIP = await worker.fetch(new Request('https://api.example/api/profiles'), f.env)
  assert.equal(missingIP.status, 200)
  f.env.DB = { prepare() { throw new Error('private database details') } }
  var failed = await f.request('/profiles')
  assert.equal(failed.status, 503)
  assert.ok(!JSON.stringify(failed.data).includes('private database'))
})

test('deployment CORS permits web, Pi and packaged TV origins but rejects other sites', async function (t) {
  var f = fixture(t)
  f.env.ALLOWED_ORIGINS = JSON.parse(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8')).vars.ALLOWED_ORIGINS
  for (var origin of ['https://kevincd.github.io', 'http://192.168.1.140:8080', 'null', 'file://']) {
    var headers = { Origin: origin }
    var preflight = await f.request('/profiles', 'OPTIONS', undefined, undefined, headers)
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin)
    var response = await f.request('/profiles', 'GET', undefined, undefined, headers)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin)
  }
  assert.equal((await f.request('/profiles', 'GET', undefined, undefined, { Origin: 'https://other.example' })).status, 403)
})

test('sources: create, list after restart, reject duplicates and invalid configs, delete', async function (t) {
  var f = fixture(t)
  var source = { name: 'Mi fuente', url: 'https://api.example/search?q={q}', results: 'data.items', hash: 'info_hash', title: 'name', seeds: 'stats.seeders', size: 'bytes' }
  var created = await f.request('/sources', 'POST', source)
  assert.equal(created.status, 200)
  assert.deepEqual(created.data.source, { id: created.data.source.id, ...source })
  assert.equal((await f.request('/sources', 'POST', { ...source, name: ' mi FUENTE ' })).status, 409)
  for (var bad of [{ ...source, url: 'http://api.example/?q={q}' }, { ...source, url: 'https://api.example/' }, { ...source, url: 'javascript:{q}' },
    { ...source, hash: '' }, { ...source, title: 'a b' }, { ...source, results: 1 }, { ...source, size: {} }, { ...source, name: '' }]) {
    assert.equal((await f.request('/sources', 'POST', bad)).status, 400)
  }
  assert.equal((await f.request('/sources', 'POST', { ...source, name: 'Raíz', results: '', size: undefined })).data.source.size, '')
  f.restart()
  var list = (await f.request('/sources')).data.sources
  assert.deepEqual(list.map(function (s) { return s.name }), ['Mi fuente', 'Raíz'])
  assert.equal((await f.request('/sources/' + list[0].id, 'DELETE')).status, 200)
  assert.deepEqual((await f.request('/sources')).data.sources.map(function (s) { return s.name }), ['Raíz'])
  assert.equal((await f.request('/sources/' + list[1].id, 'PUT', source)).status, 405)
})

test('rarbg proxy forwards only whitelisted params to the fixed host and hides upstream failures', async function (t) {
  var f = fixture(t), realFetch = globalThis.fetch, calls = []
  t.after(function () { globalThis.fetch = realFetch })
  globalThis.fetch = async function (url) { calls.push(new URL(url)); return new Response(JSON.stringify({ results: [{ name: 'Movie' }] }), { status: 200 }) }
  var ok = await f.request('/rarbg?q=odisea&language=Spanish&min_seeders=5&host=evil.example&url=https://evil.example')
  assert.equal(ok.status, 200)
  assert.equal(ok.data.results[0].name, 'Movie')
  assert.equal(calls[0].origin + calls[0].pathname, 'https://therarbg.to/api/v1/search/')
  assert.deepEqual([...calls[0].searchParams.keys()], ['q', 'language', 'min_seeders'])
  globalThis.fetch = async function () { return new Response('blocked', { status: 403 }) }
  assert.equal((await f.request('/rarbg?q=x')).status, 502)
  globalThis.fetch = async function () { throw new TypeError('network') }
  assert.equal((await f.request('/rarbg?q=x')).status, 502)
  assert.equal((await f.request('/rarbg', 'POST', {})).status, 405)
})

test('languages are served without the database and are read-only', async function (t) {
  var f = fixture(t)
  f.env.DB = null
  var res = await f.request('/languages')
  assert.equal(res.status, 200)
  assert.deepEqual(Object.keys(res.data.languages), ['Spanish', 'English', 'Russian'])
  assert.equal(res.data.languages.Spanish.label, 'Español')
  assert.equal((await f.request('/languages', 'POST', {})).status, 405)
})

test('list items keep optional library details and report when they were saved', async function (t) {
  var f = fixture(t)
  var id = (await f.request('/profiles', 'POST', { name: 'Biblioteca' })).data.profile.id
  var path = '/profiles/' + id + '/lists/favorites/' + hash
  var rich = { ...item, poster: 'https://images.example/p.jpg', name: 'Example', year: 2025, size: 1073741824, source: 'rarbg', lang: 'Spanish', extra: 'dropped' }
  assert.equal((await f.request(path, 'PUT', rich)).status, 200)
  var saved = (await f.request('/profiles/' + id + '/lists')).data.lists.favorites[0]
  var { savedAt, ...stored } = saved, { extra, ...expected } = rich
  assert.deepEqual(stored, { ...expected, imdb: null })
  assert.match(savedAt, /^\d{4}-\d\d-\d\dT/)
  for (var bad of [{ poster: 'http://images.example/p.jpg' }, { year: 1800 }, { size: -1 }, { name: '' }, { source: 'x'.repeat(41) }]) {
    assert.equal((await f.request(path, 'PUT', { ...item, ...bad })).status, 400)
  }
})

test('progress is saved per profile, torrent and file, updated in place and marked finished at 90%', async function (t) {
  var f = fixture(t)
  var a = (await f.request('/profiles', 'POST', { name: 'Uno' })).data.profile.id
  var b = (await f.request('/profiles', 'POST', { name: 'Dos' })).data.profile.id
  var path = '/profiles/' + a + '/progress'
  assert.equal((await f.request(path + '/' + hash.toUpperCase() + '/2', 'PUT', { path: 'S01E02.mkv', position: 300, duration: 1800 })).status, 200)
  assert.equal((await f.request(path + '/' + hash + '/1', 'PUT', { path: 'S01E01.mkv', position: 1700, duration: 1800 })).status, 200)
  assert.equal((await f.request(path + '/' + hash + '/2', 'PUT', { path: 'S01E02.mkv', position: 600, duration: 1800 })).status, 200)
  f.restart()
  var list = (await f.request(path)).data.progress
  assert.deepEqual(list.map(function (p) { return [p.id, p.file, p.position, p.finished] }), [[hash, 2, 600, false], [hash, 1, 1700, true]])
  assert.equal(list[0].imdb, null)
  assert.equal((await f.request(path + '/' + hash + '/2', 'PUT', { path: 'S01E02.mkv', position: 600, duration: 1800, imdb: 'tt0073179' })).status, 200)
  assert.equal((await f.request(path + '/' + hash + '/2', 'PUT', { path: 'S01E02.mkv', position: 700, duration: 1800 })).status, 200)
  assert.equal((await f.request(path)).data.progress[0].imdb, 'tt0073179') // a player that does not know the title keeps it
  var settings = { subtitle: 'subdl:Emv13QlMO6/wPChWMWM6T', subtitleLang: 'es', offset: -3.5, audio: { index: 1, lang: 'spa' } }
  assert.equal((await f.request(path + '/' + hash + '/2', 'PUT', { path: 'S01E02.mkv', position: 700, duration: 1800, settings: { ...settings, other: 1 } })).status, 200)
  assert.equal((await f.request(path + '/' + hash + '/2', 'PUT', { path: 'S01E02.mkv', position: 710, duration: 1800 })).status, 200)
  assert.deepEqual((await f.request(path)).data.progress[0].settings, settings) // an older client keeps them
  for (var wrong of ['x', [], { subtitle: '../x' }, { subtitle: 4 }, { subtitleLang: 'es&x' }, { offset: '1' }, { audio: 1 }, { audio: { index: -1 } }, { audio: { lang: 5 } }]) {
    assert.equal((await f.request(path + '/' + hash + '/2', 'PUT', { path: 'x', position: 1, duration: 10, settings: wrong })).status, 400)
  }
  assert.equal((await f.request('/profiles/' + b + '/progress')).data.progress.length, 0)
  for (var bad of [{ path: 'x', position: 10, duration: 0 }, { path: 'x', position: 20, duration: 10 }, { path: '', position: 1, duration: 10 }, { path: 'x', position: -1, duration: 10 }, { path: 'x', position: '1', duration: 10 }, { path: 'x', position: 1, duration: 10, imdb: 'nm1234567' }]) {
    assert.equal((await f.request(path + '/' + hash + '/1', 'PUT', bad)).status, 400)
  }
  assert.equal((await f.request(path + '/' + hash + '/0', 'PUT', { path: 'x', position: 1, duration: 10 })).status, 400)
  assert.equal((await f.request(path + '/' + hash.toUpperCase() + '/1', 'DELETE')).status, 200)
  assert.equal((await f.request(path + '/' + hash + '/1', 'DELETE')).status, 200) // idempotent
  assert.deepEqual((await f.request(path)).data.progress.map(function (p) { return p.file }), [2])
  assert.equal((await f.request(path, 'DELETE')).status, 405)
  assert.equal((await f.request('/profiles/' + crypto.randomUUID() + '/progress')).status, 404)
})

test('media filters combine at the HTTP boundary and reject invalid input', async function (t) {
  t.mock.method(globalThis, 'fetch', async function () { return Response.json({ meta: null }) })
  var f = fixture(t)
  await f.env.DB.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('tt0133093', 'The Matrix', 'The Matrix', 'movie', 1999, 8.7, 100000).run()
  await f.env.DB.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('tt0903747', 'Breaking Bad', 'Breaking Bad', 'series', 2008, 9.5, 200000).run()
  assert.deepEqual((await f.request('/media')).data.items.map(function (it) { return it.id }), ['tt0903747', 'tt0133093'])
  assert.equal((await f.request('/media?name=matrix&type=movie&year=1999&rating=8.5')).data.items[0].id, 'tt0133093')
  for (var query of ['type=series&year=1999', 'rating=10', 'name=%27%20OR%201%3D1', 'name=%25']) {
    assert.deepEqual((await f.request('/media?' + query)).data.items, [])
  }
  for (var query of ['type=tv', 'rating=', 'rating=11', 'rating=NaN', 'year=0', 'year=1999.0', 'name=', 'name=%00', 'type=movie&type=series', 'limit=500']) {
    assert.equal((await f.request('/media?' + query)).status, 400, query)
  }
  assert.equal((await f.request('/media', 'POST', {})).status, 405)
  var one = (await f.request('/media/tt0903747')).data.item
  assert.deepEqual([one.id, one.title, one.type, one.year], ['tt0903747', 'Breaking Bad', 'series', 2008])
  assert.equal((await f.request('/media/tt9999999')).status, 404)
  assert.equal((await f.request('/media/tt0903747?x=1')).status, 400)
  f.restart()
  assert.equal((await f.request('/media?type=series')).data.items[0].title, 'Breaking Bad')
})

test('media artwork and torrents use trusted identity, fixed hosts, no language and valid magnets', async function (t) {
  var f = fixture(t), calls = []
  await f.env.DB.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('tt0133093', 'The Matrix', 'The Matrix', 'movie', 1999, 8.7, 100000).run()
  await f.env.DB.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('tt0903747', 'Breaking Bad', 'Breaking Bad', 'series', 2008, 9.5, 200000).run()
  var failTorrents = false
  t.mock.method(globalThis, 'fetch', async function (url, options) {
    url = new URL(url)
    calls.push(url)
    assert.ok(options.signal)
    assert.equal(url.hostname, 'therarbg.to')
    assert.equal(url.searchParams.get('q'), 'The Matrix')
    assert.equal(url.searchParams.get('category'), 'movies')
    assert.equal(url.searchParams.has('language'), false)
    if (failTorrents) return new Response('Error', { status: 429 })
    return Response.json({ results: [
      { infoHash: hash.toUpperCase(), imdb: 'tt0133093', name: 'The Matrix 1999', seeders: 10, size: 100 },
      { infoHash: hash, imdb: 'tt0133093', name: 'Duplicate', seeders: 5 },
      { infoHash: 'b'.repeat(40), imdb: 'tt0234215', name: 'Wrong sequel' },
      { infoHash: 'x', imdb: 'tt0133093', name: 'Invalid hash' },
      { infoHash: 'c'.repeat(40), name: 'No verified identity' }
    ] })
  })
  var list = (await f.request('/media')).data.items
  assert.ok(list.every(function (it) { return it.poster.startsWith('https://') }))
  assert.equal(calls.length, 0, 'catalog artwork must not require upstream requests')
  var releases = (await f.request('/media/tt0133093/torrents')).data.items
  assert.equal(releases.length, 1)
  assert.equal(releases[0].id, hash)
  assert.equal(new URL(releases[0].magnet).searchParams.get('xt'), 'urn:btih:' + hash)
  assert.equal(releases[0].lang, 'all')
  assert.equal(releases[0].probe, undefined) // not probed yet
  var probe = f.env.DB.prepare("INSERT INTO torrents VALUES (?, 'tt0133093', 'x', 1, 'movie', 1, '2026-01-01', '2026-01-01')")
  await probe.bind(hash).run()
  await probe.bind('c'.repeat(40)).run()
  await f.env.DB.prepare("INSERT INTO torrent_probe (hash, status, audio, subs, probed_at, attempts) VALUES (?, 'ok', ?, ?, '2026-01-01', 1)")
    .bind(hash, JSON.stringify([{ lang: 'spa', title: 'Castellano', codec: 'ac3' }, { lang: null, title: null, codec: 'aac' }]), JSON.stringify([{ lang: 'eng', title: null, forced: true }])).run()
  assert.deepEqual((await f.request('/media/tt0133093/torrents')).data.items[0].probe,
    { audio: [{ lang: 'spa', title: 'Castellano', codec: 'ac3' }, { lang: null, title: null, codec: 'aac' }], subs: [{ lang: 'eng', title: null, forced: true }] })
  // A probed torrent of the title that the live search misses is still offered, after the live ones (seeds order).
  await probe.bind('d'.repeat(40)).run()
  await f.env.DB.prepare("INSERT INTO torrent_probe (hash, status, audio, subs, probed_at, attempts) VALUES (?, 'ok', '[]', '[]', '2026-01-01', 1)").bind('d'.repeat(40)).run()
  assert.deepEqual((await f.request('/media/tt0133093/torrents')).data.items.map(function (it) { return [it.id, it.seeds, !!it.probe] }),
    [[hash, 10, true], ['d'.repeat(40), 1, true]])
  await f.env.DB.prepare("UPDATE torrent_probe SET status = 'error'").run()
  assert.deepEqual((await f.request('/media/tt0133093/torrents')).data.items.map(function (it) { return [it.id, it.probe] }), [[hash, undefined]]) // only finished probes count
  var profile = (await f.request('/profiles', 'POST', { name: 'Media viewer' })).data.profile.id
  assert.equal((await f.request('/profiles/' + profile + '/lists/favorites/' + hash, 'PUT', releases[0])).status, 200)
  assert.equal((await f.request('/media?type=movie')).data.items[0].poster, 'https://images.metahub.space/poster/small/tt0133093/img')
  assert.equal((await f.request('/media?type=movie')).data.items[0].title, 'The Matrix')
  assert.equal((await f.request('/media/tt0133093/torrents')).data.items.length, 1)
  failTorrents = true
  assert.equal((await f.request('/media/tt0133093/torrents')).status, 502)
  assert.equal((await f.request('/media/tt9999999/torrents')).status, 404)
  assert.equal((await f.request('/media/nope/torrents')).status, 404)
  assert.equal((await f.request('/media/tt0133093/torrents?url=https://evil.example')).status, 400)
})


test('Russian titles add Rutor releases of exactly that title, and either source survives the other failing', async function (t) {
  var f = fixture(t), rutorFails = false, rarbgFails = false, asked = []
  for (var row of [['tt1409069', 'Uni', 'Универ', 'series', 2008], ['tt0118767', 'Brother', 'Брат', 'movie', 1997]]) {
    await f.env.DB.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes) VALUES (?, ?, ?, ?, ?, 7, 10)').bind(...row).run()
  }
  function line(digit, name, seeds) {
    return '<tr class="gai"><td>02&nbsp;Мар&nbsp;16</td><td><a href="magnet:?xt=urn:btih:' + digit.repeat(40) + '&dn=rutor.info"></a>\n<a href="/torrent/1/x">' + name +
      ' </a></td>\n<td align="right">1.50&nbsp;GB</td><td><span class="green"><img alt="S" />&nbsp;' + seeds + '</span></td></tr>'
  }
  t.mock.method(globalThis, 'fetch', async function (value) {
    var url = new URL(value)
    asked.push(url.hostname)
    if (url.hostname === 'therarbg.to') return rarbgFails ? new Response('', { status: 500 }) : Response.json({ results: [{ infoHash: hash, imdb: 'tt1409069', name: 'Univer S01', seeders: 1 }] })
    assert.equal(url.hostname, 'rutor.info')
    if (rutorFails) return new Response('', { status: 500 })
    return new Response('<div id="index"><table>' + (decodeURIComponent(url.pathname).endsWith('/Универ') ?
      line('1', 'Универ [01-175] (2008-2010) SATRip', 9) + line('2', 'Универ. Молодые [S01] (2025) WEB-DL 720p', 8) + line('3', 'Универ [03x101-120] (2009) SATRip', 7) +
      line('4', 'Универ (2009) MP3', 6) + line('5', 'Универ [01-20] (2009) DVD9', 5) + line('6', 'Универ (1990) DVDRip', 4) :
      line('7', 'Брат / Brother (1997) BDRip 1080p &amp; Co', 3) + line('8', 'Брат (2010) WEB-DL', 2)) + '</table></div>')
  })
  async function torrents(id) { var res = await f.request('/media/' + id + '/torrents'); return res.status === 200 ? res.data.items : res.status }
  var items = await torrents('tt1409069')
  assert.deepEqual(items.map(function (it) { return [it.id[0], it.source, it.title, it.seeds] }), [
    ['1', 'rutor', 'Универ [01-175] (2008-2010) SATRip RUS', 9],
    ['3', 'rutor', 'Универ [S03 101-120] (2009) SATRip RUS', 7],
    ['a', 'rarbg', 'Univer S01', 1]
  ])
  assert.equal(items[0].size, 1610612736)
  assert.equal(new URL(items[0].magnet).searchParams.get('xt'), 'urn:btih:' + '1'.repeat(40))
  assert.deepEqual(items.map(function (it) { return new URL(it.magnet).searchParams.getAll('tr').includes('udp://opentor.net:6969') }), [true, true, false])
  assert.deepEqual((await torrents('tt0118767')).map(function (it) { return it.title }), ['Брат / Brother (1997) BDRip 1080p & Co RUS'])
  rutorFails = true
  assert.deepEqual((await torrents('tt1409069')).map(function (it) { return it.source }), ['rarbg'])
  rutorFails = false; rarbgFails = true
  assert.equal((await torrents('tt1409069')).length, 2)
  rutorFails = true
  assert.equal(await torrents('tt1409069'), 502)
})

test('IMDb catalog returns the 250 most-voted matches and keeps filters', async function (t) {
  t.mock.method(globalThis, 'fetch', async function () { return Response.json({ meta: null }) })
  var f = fixture(t)
  for (var i = 0; i < 260; i++) {
    await f.env.DB.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('tt' + (1000000 + i), 'Movie ' + i, 'Movie ' + i, 'movie', 2000, 8, i).run()
  }
  var response = await f.request('/media?type=movie&year=2000')
  assert.equal(response.status, 200)
  assert.equal(response.data.items.length, 250)
  assert.equal(response.data.items[0].votes, 259)
  assert.equal(response.data.items[249].votes, 10)
  assert.deepEqual((await f.request('/media?type=series')).data.items, [])
})


test('media releases request and retain up to 250 validated sources in seed order', async function (t) {
  var f = fixture(t)
  await f.env.DB.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('tt0133093', 'The Matrix', 'The Matrix', 'movie', 1999, 8.7, 100000).run()
  t.mock.method(globalThis, 'fetch', async function (value) {
    var url = new URL(value)
    if (url.hostname !== 'therarbg.to') return Response.json({ meta: null })
    assert.equal(url.searchParams.get('limit'), '250')
    return Response.json({ results: Array.from({ length: 260 }, function (_, i) {
      return { imdb: 'tt0133093', name: 'The Matrix', infoHash: i.toString(16).padStart(40, '0'), seeders: i }
    }) })
  })
  var response = await f.request('/media/tt0133093/torrents')
  assert.equal(response.status, 200)
  assert.equal(response.data.items.length, 250)
  assert.equal(response.data.items[0].seeds, 259)
  assert.equal(response.data.items[249].seeds, 10)
})

function tmdbMedia(f, id, extra) {
  var row = { id: id, title: 'Movie ' + id, original_title: 'Movie ' + id, type: 'movie', year: 2020, rating: 7, votes: 10, ...extra }
  return f.env.DB.prepare('INSERT INTO media (' + Object.keys(row).join(', ') + ') VALUES (' + Object.keys(row).map(function () { return '?' }).join(', ') + ')').bind(...Object.values(row)).run()
}

test('media pages by popularity, serves stored TMDB data and featured ranks; no page keeps the legacy list', async function (t) {
  var f = fixture(t), cinemeta = []
  t.mock.method(globalThis, 'fetch', async function (url) {
    cinemeta.push(String(url))
    return Response.json({ meta: { id: 'tt0000001', type: 'movie', poster: 'https://images.metahub.space/poster/small/tt0000001/img' } })
  })
  await tmdbMedia(f, 'tt0000001', { votes: 999999 }) // legacy IMDb-only row: no popularity, no poster
  for (var i = 2; i <= 62; i++) await tmdbMedia(f, 'tt' + String(i).padStart(7, '0'), { tmdb_id: i, popularity: i, votes: i, poster: '/p' + i + '.jpg' })
  await tmdbMedia(f, 'tt0000100', { type: 'series', tmdb_id: 100, popularity: 1, votes: 1, title_es: 'Vengadores', overview: 'Resumen', genres: '[878,28,10759,1]',
    poster: '/a.jpg', backdrop: '/b.jpg', featured_rank: 1 })
  await f.env.DB.prepare('UPDATE media SET featured_rank = ? WHERE id = ?').bind(1, 'tt0000002').run()
  await f.env.DB.prepare('UPDATE media SET featured_rank = ? WHERE id = ?').bind(2, 'tt0000003').run()

  var legacy = (await f.request('/media')).data
  assert.deepEqual(Object.keys(legacy), ['items'])
  assert.equal(legacy.items.length, 63)
  assert.equal(legacy.items[0].id, 'tt0000001') // most voted first, as before
  assert.equal(legacy.items[0].poster, 'https://images.metahub.space/poster/small/tt0000001/img')
  assert.deepEqual(cinemeta, []) // missing posters load directly in the browser
  assert.deepEqual(legacy.items[1], { id: 'tt0000062', title: 'Movie tt0000062', originalTitle: 'Movie tt0000062', type: 'movie', year: 2020, rating: 7, votes: 62,
    poster: 'https://image.tmdb.org/t/p/w342/p62.jpg' })

  var first = (await f.request('/media?page=1')).data, second = (await f.request('/media?page=2')).data
  assert.deepEqual([first.items.length, first.next, first.items[0].id], [60, 2, 'tt0000062'])
  assert.deepEqual(second.items.map(function (it) { return it.id }), ['tt0000002', 'tt0000100', 'tt0000001']) // NULL popularity last
  assert.equal(second.next, null)
  assert.equal(second.items[2].poster, 'https://images.metahub.space/poster/small/tt0000001/img')
  assert.deepEqual(cinemeta, [])
  assert.deepEqual((await f.request('/media?page=3')).data, { items: [], next: null })
  var show = (await f.request('/media?name=vengadores&page=1')).data.items
  assert.deepEqual(show, [{ id: 'tt0000100', title: 'Movie tt0000100', originalTitle: 'Movie tt0000100', type: 'series', year: 2020, rating: 7, votes: 1,
    titleEs: 'Vengadores', overview: 'Resumen', genres: ['Ciencia ficción', 'Acción', 'Acción y aventura'],
    backdrop: 'https://image.tmdb.org/t/p/w780/b.jpg', poster: 'https://image.tmdb.org/t/p/w342/a.jpg' }])
  assert.equal((await f.request('/media?name=vengadores')).data.items[0].id, 'tt0000100') // Spanish title also without page

  var featured = (await f.request('/media/featured')).data
  assert.deepEqual(featured.items.map(function (it) { return it.id }), ['tt0000002', 'tt0000100', 'tt0000003'])
  assert.equal(featured.next, null)
  assert.deepEqual((await f.request('/media/featured?type=series&page=1')).data.items.map(function (it) { return it.id }), ['tt0000100'])
  assert.deepEqual((await f.request('/media/featured?page=2')).data, { items: [], next: null })
  for (var query of ['/media?page=0', '/media?page=x', '/media?page=10000', '/media?page=1&page=2', '/media/featured?type=x',
    '/media/featured?page=0', '/media/featured?name=x', '/media/featured?rating=5']) assert.equal((await f.request(query)).status, 400, query)
  assert.equal((await f.request('/media/featured', 'POST', {})).status, 405)
})

test('title details use stored OMDb data, refresh it when stale within the daily cap and never fail because of OMDb', async function (t) {
  var f = fixture(t), omdb = [], reply = function () { return new Response(readFileSync(new URL('./fixtures/omdb-movie.json', import.meta.url))) }
  t.mock.method(globalThis, 'fetch', async function (url) {
    url = new URL(url)
    if (url.hostname === 'www.omdbapi.com') { omdb.push(url); return reply() }
    return Response.json({ meta: null })
  })
  var day = 86400000, today = new Date().toISOString().slice(0, 10), ago = function (days) { return new Date(Date.now() - days * day).toISOString() }
  async function get() { var response = await f.request('/media/tt0133093'); assert.equal(response.status, 200); return response.data.item }
  async function set(sql, ...values) { await f.env.DB.prepare(sql).bind(...values).run() }
  await tmdbMedia(f, 'tt0133093', { tmdb_id: 603, release_date: '1999-03-31', extra: '{"wikidata":{"id":"Q83495"}}' })
  var full = { rated: 'R', awards: 'Won 4 Oscars. 42 wins & 52 nominations total', director: 'Lana Wachowski, Lilly Wachowski',
    actors: 'Keanu Reeves, Laurence Fishburne, Carrie-Anne Moss', metacritic: '73', rottenTomatoes: '83%' }

  assert.equal((await get()).omdb, undefined) // no key: stored data only, no call
  f.env.OMDB_API_KEY = 'secret'
  assert.deepEqual((await get()).omdb, full)
  assert.deepEqual([omdb.length, omdb[0].searchParams.get('i'), omdb[0].searchParams.get('apikey')], [1, 'tt0133093', 'secret'])
  assert.deepEqual((await get()).omdb, full) // fresh: no call
  assert.equal(omdb.length, 1)
  await set('UPDATE media SET omdb_at = ? WHERE id = ?', ago(29), 'tt0133093')
  await get()
  assert.equal(omdb.length, 1) // within 30 days
  await set('UPDATE media SET omdb_at = ?, release_date = ? WHERE id = ?', ago(8), ago(30).slice(0, 10), 'tt0133093')
  await get()
  assert.equal(omdb.length, 2) // recent release: 7-day TTL
  await set('UPDATE media SET omdb_at = ? WHERE id = ?', ago(40), 'tt0133093')
  await set('UPDATE quota SET used = 900 WHERE provider = ? AND day = ?', 'omdb', today)
  assert.deepEqual((await get()).omdb, full) // cap reached: stored data, no call
  assert.equal(omdb.length, 2)
  await set('DELETE FROM quota')
  reply = function () { return new Response('Error', { status: 500 }) }
  assert.deepEqual((await get()).omdb, full) // error: stored data and OMDb stops for the day
  assert.equal(omdb.length, 3)
  assert.equal((await f.env.DB.prepare('SELECT used FROM quota WHERE provider = ? AND day = ?').bind('omdb', today).first()).used, 900)
  await get()
  assert.equal(omdb.length, 3)
  assert.deepEqual(JSON.parse((await f.env.DB.prepare('SELECT extra FROM media WHERE id = ?').bind('tt0133093').first()).extra).wikidata, { id: 'Q83495' })

  await set('DELETE FROM quota')
  await tmdbMedia(f, 'tt0000404', {})
  reply = function () { return Response.json({ Response: 'False', Error: 'Error getting data.' }) }
  assert.equal((await f.request('/media/tt0000404')).status, 200)
  assert.equal((await f.env.DB.prepare('SELECT used FROM quota').first()).used, 900) // refusal: stops for the day
  await set('DELETE FROM quota')
  reply = function () { return Response.json({ Response: 'False', Error: 'Movie not found!' }) }
  assert.equal((await f.request('/media/tt0000404')).data.item.omdb, undefined)
  var stored = await f.env.DB.prepare('SELECT extra, omdb_at FROM media WHERE id = ?').bind('tt0000404').first()
  assert.deepEqual([stored.extra, !!stored.omdb_at], ['{"omdb":{}}', true]) // not found waits for the TTL
  assert.equal((await f.env.DB.prepare('SELECT used FROM quota').first()).used, 1)
})
