import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { translator } from './subtitle-translate.mjs'
import { startServer } from './server.mjs'

function vtt(count) {
  return 'WEBVTT\n\n' + Array.from({ length: count }, function (_, index) {
    var minute = String(index).padStart(3, '0')
    return minute + ':00:01.000 --> ' + minute + ':00:03.000\n<i>Line ' + (index + 1) + '</i>\nmore'
  }).join('\n\n') + '\n'
}
function numbers(options) { return JSON.parse(options.body).messages[1].content.split('Traduce:\n')[1].split('\n').map(function (line) { return +line.split('|')[0] }) }
function reply(options, line, neurons = 10) {
  return new Response(JSON.stringify({ usage: { neurons: neurons }, choices: [{ message: { content: numbers(options).map(line || function (n) { return n + '|Línea ' + n + ' / más /' }).join('\n') } }] }))
}
function setup(fetcher) {
  var state = { used: 0, files: new Map(), calls: [] }
  state.ask = translator({ account: 'acc', token: 'secret', fetcher: async function (url, options) { state.calls.push(JSON.parse(options.body)); return fetcher(url, options, state.calls.length) },
    async read(id) { return state.files.get(id) }, async write(id, text) { state.files.set(id, text) },
    async used() { return state.used }, async spend(neurons) { state.used += neurons } })
  state.get = function (count = 2, at = 0, id = 'a/b') { return state.ask(id, at, async function () { return { text: vtt(count), synopsis: 'Obra', language: 'ruso' } }) }
  // Polls like the player until the job stops.
  state.finish = async function (count, at, id) {
    for (var tries = 0; tries < 200; tries++) {
      var data = await state.get(count, at, id)
      if (!data.pending || data.error) return data
      await new Promise(function (resolve) { setTimeout(resolve, 1) })
    }
    assert.fail('the job never stopped')
  }
  return state
}

test('answers in English at once, translates from the viewed position and caches the finished track', async function () {
  var state = setup(async function (url, options) {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/acc/ai/v1/chat/completions')
    assert.equal(options.headers.Authorization, 'Bearer secret')
    return reply(options)
  })
  var first = await state.get(310, 200 * 3600)
  assert.equal(first.text, vtt(310))
  assert.deepEqual([first.pending, first.total], [3, 3])
  var data = await state.finish(310, 200 * 3600)
  assert.match(data.text, /^WEBVTT\n\n000:00:01\.000 --> 000:00:03\.000\nLínea 1\nmás\n\n/)
  assert.doesNotMatch(data.text, /Line /)
  var users = state.calls.map(function (call) { return call.messages[1].content })
  assert.deepEqual(users.map(function (user) { return user.match(/Traduce:\n(\d+)/)[1] }), ['151', '301', '1'])
  assert.match(users[0], /^Obra: Obra\nContexto previo \(no traducir\):\nLine 141 \/ more\n/)
  assert.match(users[2], /\(inicio\)/)
  assert.match(state.calls[0].messages[0].content, /subtítulos de ruso a castellano/)
  assert.match(state.calls[0].messages[0].content, /Nunca pases palabras a otro número/)
  assert.deepEqual(state.calls[0].chat_template_kwargs, { enable_thinking: false })
  assert.equal(state.used, 30)
  await state.get(310)
  assert.equal(state.calls.length, 3)
})

test('incomplete replies retry once, then use the second model; a retired model is skipped', async function () {
  var state = setup(async function (_, options, call) { return call < 3 ? reply(options, function (n) { return n === 2 ? '' : n + '|Hola' }) : reply(options) })
  assert.match((await state.finish()).text, /Línea 2/)
  assert.deepEqual(state.calls.map(function (call) { return call.model.split('/')[1] }), ['google', 'google', 'mistralai'])
  state = setup(async function (_, options, call) { return call === 1 ? new Response('', { status: 410 }) : reply(options) })
  assert.match((await state.finish()).text, /Línea 2/)
  assert.deepEqual(state.calls.map(function (call) { return call.model.split('/')[1] }), ['google', 'mistralai'])
})

test('a retry asks only for the missing cue and its neighbours', async function () {
  var asked = [], state = setup(async function (_, options, call) { asked.push(numbers(options)); return reply(options, call === 1 && function (n) { return n === 6 ? '' : n + '|Hola' }) })
  var text = (await state.finish(150)).text
  assert.deepEqual(asked.slice(1), [[5, 6, 7]])
  assert.match(text, /Línea 6/)
  assert.equal(text.match(/Hola/g).length, 147)
})

test('overlong lines are retried but a complete translation is never thrown away', async function () {
  var state = setup(async function (_, options) { return reply(options, function (n) { return n + '|' + 'x'.repeat(43) }) })
  assert.match((await state.finish(10)).text, /x{43}/)
  assert.equal(state.calls.length, 3)
})

test('model output cannot inject markup or cue timings', async function () {
  var state = setup(async function (_, options) { return reply(options, function (n) { return n + '|<script>a</script> 00:01 --> 00:02' }) })
  assert.doesNotMatch((await state.finish(1)).text.split('\n').slice(3).join('\n'), /<|-->/)
})

test('files that SubDL serves mangled are refused before spending', async function () {
  var state = setup(async function (_, options) { return reply(options) })
  await assert.rejects(state.ask('a/b', 0, async function () { return { text: vtt(10).replace('Line 3', '\ufffd\ufffd'), synopsis: '' } }), { status: 502 })
  assert.equal(state.calls.length, 0)
  assert.match((await state.finish()).text, /Línea 1/)
})

test('failures keep the finished chunks, are reported once and the next request resumes', async function () {
  var broken = true, state = setup(async function (_, options) { return broken && numbers(options)[0] === 151 ? new Response('', { status: 500 }) : reply(options) })
  var data = await state.finish(200)
  assert.match(data.error, /No se pudo completar/)
  assert.match(data.text, /Línea 1\n/)
  assert.match(data.text, /<i>Line 200<\/i>/)
  assert.equal(state.files.size, 0)
  broken = false
  var before = state.calls.length
  assert.doesNotMatch((await state.finish(200)).text, /Line /)
  assert.equal(state.calls.length, before + 1)
  state = setup(async function () { return new Response('', { status: 403 }) })
  assert.match((await state.finish()).error, /claves de Cloudflare/)
  assert.equal(state.calls.length, 1)
})

test('the daily cap stops before calling, counts unreported usage and at most two jobs run', async function () {
  var state = setup(async function (_, options) { return reply(options) })
  state.used = 8000
  var data = await state.finish()
  assert.match(data.error, /^Límite diario de traducción alcanzado/)
  assert.equal(data.text, vtt(2))
  assert.equal(state.calls.length, 0)
  state = setup(async function () { throw new TypeError('network') })
  await state.finish()
  assert.equal(state.used, 450)
  var release, gate = new Promise(function (resolve) { release = resolve })
  state = setup(async function (_, options) { await gate; return reply(options) })
  for (var id of ['a/1', 'a/2']) assert.equal((await state.get(2, 0, id)).error, undefined)
  var waiting = await state.get(2, 0, 'a/3')
  assert.deepEqual([waiting.queued, waiting.error, waiting.pending], [true, undefined, 1])
  release()
  for (id of ['a/1', 'a/2', 'a/3']) assert.match((await state.finish(2, 0, id)).text, /Línea 1/)
})

test('real HTTP offers English files as translated below Spanish, Russian only without both, stores usage and survives a restart', async function (t) {
  var directory = mkdtempSync(join(tmpdir(), 'tv-translate-')), app, base, asked = 0, available = ['en', 'ru'], down = false
  async function fetcher(url, options) {
    url = String(url)
    if (down) throw new TypeError('network')
    if (url.startsWith('https://api.cloudflare.com/')) { asked++; return reply(options, null, 12.4) }
    if (url.startsWith('https://dl.subdl.com/')) return new Response(vtt(2))
    var lang = new URL(url).searchParams.get('languages')
    return new Response(JSON.stringify({ status: true, results: [{ imdb_id: new URL(url).searchParams.get('imdb_id'), type: 'movie' }],
      subtitles: available.includes(lang) ? [{ unpack_files: [{ format: 'srt', language: lang, url: '/subtitle/abc/' + lang, name: 'Movie.srt' }] }] : [] }))
  }
  async function start(extra) {
    app = startServer({ path: join(directory, 'db.sqlite'), port: 0, host: '127.0.0.1', subdlKey: 'key', cfAccount: 'acc', cfToken: 'secret', fetcher: fetcher, ...extra })
    await once(app.server, 'listening')
    base = 'http://127.0.0.1:' + app.server.address().port + '/api/subtitles?file=Movie.mkv&imdb='
  }
  async function get(query) { var response = await fetch(base + query); return { status: response.status, body: await response.json() } }
  t.after(async function () { await app.close(); rmSync(directory, { recursive: true }) })
  await start()
  assert.deepEqual((await get('tt1234567&lang=es')).body, { tracks: [{ id: 'abc/en', name: 'Movie.srt', lang: 'es', translated: true, from: 'en' }] })
  assert.equal(asked, 0)
  for (var query of ['&lang=en&track=abc/en&translated=1', '&lang=es&translated=1', '&lang=es&track=abc/en&translated=2', '&lang=es&track=abc/en&translated=en', '&lang=es&track=abc/en&translated=1&at=-1', '&lang=es&track=abc/en&at=5']) assert.equal((await get('tt1234567' + query)).status, 400)
  var track = 'tt1234567&lang=es&track=abc/en&translated=1&at=5', data
  do { data = (await get(track)).body } while (data.pending)
  assert.match(data.text, /Línea 1\nmás/)
  assert.equal(app.database.sqlite.prepare("SELECT used FROM quota WHERE provider = 'cloudflare'").get().used, 13)
  available = ['es', 'en', 'ru']
  assert.deepEqual((await get('tt7654321&lang=es')).body.tracks.map(function (track) { return track.id }), ['abc/es', 'abc/en'])
  available = ['ru']
  assert.deepEqual((await get('tt7654322&lang=es')).body, { tracks: [{ id: 'abc/ru', name: 'Movie.srt', lang: 'es', translated: true, from: 'ru' }] })
  assert.match((await get('tt7654322&lang=es&track=abc/ru&translated=ru')).body.text, /Line 1/)
  await app.close()
  await start()
  var before = asked
  down = true // a stored translation needs neither SubDL nor Cloudflare
  assert.match((await get(track)).body.text, /Línea 1\nmás/)
  assert.equal(asked, before)
  down = false
  available = ['en']
  await app.close()
  await start({ cfToken: '' })
  assert.deepEqual((await get('tt1234567&lang=es')).body, { tracks: [] })
  assert.equal((await get(track)).status, 503)
})
