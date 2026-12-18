import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { startServer } from './server.mjs'
import { cachedFetch } from './upstream.mjs'

test('HTTP persists profile/progress across restart and preserves validation, CORS and freeze', async function (t) {
  var directory = mkdtempSync(join(tmpdir(), 'tv-api-')), path = join(directory, 'db.sqlite')
  var app, url
  async function start() {
    app = startServer({ path: path, port: 0, host: '127.0.0.1', origins: 'https://trusted.example' })
    await once(app.server, 'listening')
    url = 'http://127.0.0.1:' + app.server.address().port + '/api'
  }
  t.after(async function () { await app.close(); rmSync(directory, { recursive: true }) })
  await start()
  async function send(route, method = 'GET', body) {
    return fetch(url + route, { method: method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  }
  var id = (await (await send('/profiles', 'POST', { name: 'Familia' })).json()).profile.id
  var route = '/profiles/' + id + '/progress/' + 'a'.repeat(40) + '/1'
  assert.equal((await send(route, 'PUT', { path: 'Movie.mkv', position: 100, duration: 1000 })).status, 200)
  assert.equal((await fetch(url + '/profiles', { headers: { Origin: 'https://evil.example' } })).status, 403)
  assert.equal((await fetch(url + '/profiles', { method: 'OPTIONS', headers: { Origin: 'https://trusted.example' } })).status, 204)
  assert.equal((await fetch(url + '/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400)
  var bytes = new TextEncoder().encode(JSON.stringify({ name: 'x'.repeat(9000) }))
  var stream = new ReadableStream({ start(controller) { controller.enqueue(bytes.slice(0, 100)); controller.enqueue(bytes.slice(100)); controller.close() } })
  assert.equal((await fetch(url + '/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: stream, duplex: 'half' })).status, 413)
  app.env.READ_ONLY = '1'
  for (var method of ['POST', 'PUT', 'DELETE']) assert.equal((await send(route, method)).status, 503)
  assert.equal((await send('/profiles')).status, 200)
  await app.close()
  await start()
  assert.equal((await (await send('/profiles')).json()).profiles[0].id, id)
  assert.equal((await (await send('/profiles/' + id + '/progress')).json()).progress[0].position, 100)
  assert.equal(app.database.sqlite.prepare('SELECT COUNT(*) AS n FROM local_migrations').get().n, 5)
  assert.deepEqual(app.database.sqlite.prepare('PRAGMA foreign_key_check').all(), [])
})

test('public metadata cache shares loads and retries failures', async function () {
  var calls = 0, fail = false
  var load = cachedFetch(async function () { calls++; if (fail) throw new Error('offline'); return Response.json({ calls: calls }) })
  var options = { cf: { cacheTtl: 60 } }
  var [a, b] = await Promise.all([load('https://fixed.example/a', options), load('https://fixed.example/a', options)])
  assert.deepEqual(await a.json(), await b.json())
  assert.equal(calls, 1)
  fail = true
  await assert.rejects(load('https://fixed.example/b', options))
  fail = false
  assert.equal((await load('https://fixed.example/b', options)).status, 200)
  assert.equal(calls, 3)
})

test('cache evicts failed/oversized responses and has a bounded entry count', async function () {
  var calls = 0, oversized = true
  var load = cachedFetch(async function () { calls++; return new Response(oversized ? 'x'.repeat(2097153) : 'ok') })
  var options = { cf: { cacheTtl: 60 } }
  await assert.rejects(load('https://fixed.example/large', options), /too large/)
  oversized = false
  assert.equal(await (await load('https://fixed.example/large', options)).text(), 'ok')
  for (var i = 0; i < 32; i++) await load('https://fixed.example/' + i, options)
  var before = calls
  await load('https://fixed.example/large', options)
  assert.equal(calls, before + 1)
})

test('SQLite refuses untracked existing schema and applies migrations only once', async function () {
  var { DatabaseSync } = await import('node:sqlite')
  var { migrate, openDatabase } = await import('./sqlite.mjs')
  var raw = new DatabaseSync(':memory:')
  raw.exec('CREATE TABLE private_data (value TEXT); INSERT INTO private_data VALUES (\'keep\')')
  assert.throws(function () { migrate(raw) }, /no local migration ledger/)
  assert.equal(raw.prepare('SELECT value FROM private_data').get().value, 'keep')
  raw.close()
  var db = openDatabase(':memory:')
  migrate(db.sqlite)
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM local_migrations').get().n, 5)
  db.close()
})
