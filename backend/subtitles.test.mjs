import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { subtitles, subtitleVtt } from './subtitles.mjs'
import { startServer } from './server.mjs'

var srt = '1\r\n00:00:01,000 --> 00:00:03,000\r\n<i>Español</i>\r\n'
var movie = '/api/subtitles?imdb=tt1234567&file=Movie.mkv&lang=es'
function request(path = movie, method = 'GET') { return new Request('http://localhost' + path, { method: method }) }
function result(files, type = 'movie', imdb = 'tt1234567') {
  return new Response(JSON.stringify({ status: true, results: [{ imdb_id: imdb, type: type }], subtitles: [{ unpack_files: files }] }))
}
function file(overrides = {}) { return { format: 'srt', language: 'ES', url: '/subtitle/abc/file1', name: 'Movie.srt', ...overrides } }

test('SRT and VTT become plain WebVTT with validated cues and safe formatting', function () {
  assert.equal(subtitleVtt(srt), 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<i>Español</i>\n')
  assert.equal(subtitleVtt(subtitleVtt(srt)), subtitleVtt(srt))
  assert.match(subtitleVtt(srt.replace('<i>Español</i>', '<script>alert(1)</script><b class="x">Hola</b>')), /alert\(1\)<b>Hola<\/b>/)
  for (var value of ['not subtitles', '1\n00:00:99,000 --> 00:00:01,000\nBad', '1\n00:00:01,000 --> 00:00:02,000\n', srt.replace('03,000', '00,000')]) assert.throws(function () { subtitleVtt(value) }, { status: 502 })
})

test('one malformed cue never rejects the file', function () {
  var next = '\n3\n00:00:07,000 --> 00:00:08,000\nFin\n'
  for (var [bad, kept] of [['2\n00:00:04,000 --> 00:00:05,000\n', ''], ['2\n00:00:04,000 --> 00:00:04,000\nBad\n', ''],
    ['2\n0:00:04,5 --> 0:00:05,50\nCorto\n', '00:00:04.500 --> 00:00:05.500\nCorto\n\n'],
    ['2\n00:00:04,000 --> 00:00:05,000\n\nUno\n\nDos\n', '00:00:04.000 --> 00:00:05.000\nUno\nDos\n\n']]) {
    assert.equal(subtitleVtt(srt + '\n' + bad + next), subtitleVtt(srt) + '\n' + kept + '00:00:07.000 --> 00:00:08.000\nFin\n')
  }
})

test('the release of the video goes first, packs name theirs and extras are left out', async function () {
  var service = subtitles({ key: 'key', fetcher: async function () {
    return new Response(JSON.stringify({ status: true, results: [{ imdb_id: 'tt1234567', type: 'movie' }], subtitles: [
      { unpack_files: [file({ name: 'Movie.Commentary.BluRay.srt', url: '/subtitle/a/1' }), file({ name: 'Movie.WEB-DL.srt', url: '/subtitle/a/2' })] },
      { full_season: true, release_name: 'Movie.BDRip.GRP', unpack_files: [file({ name: '01 - Title.srt', url: '/subtitle/a/3' })] }] }))
  } })
  assert.deepEqual((await service(request(movie.replace('Movie.mkv', 'Movie.1080p.BluRay.GRP.mkv')))).tracks.map(function (track) { return track.name }),
    ['Movie.BDRip.GRP · 01 - Title.srt', 'Movie.WEB-DL.srt'])
})

test('search is lazy, caches requests and only offers the selected language and exact episode raw files', async function () {
  var calls = []
  var service = subtitles({ key: 'secret', fetcher: async function (url, options) {
    calls.push(String(url))
    assert.equal(options.headers['X-API-Key'], 'secret')
    return result([file({ season: 2, episode: 3 }), file({ season: 2, episode: 4, url: '/subtitle/abc/other' }),
      file({ language: 'EN' }), file({ format: 'ass' }), file({ url: 'https://evil.test/subtitle/a/b' }),
      file({ url: 'http://dl.subdl.com/subtitle/a/b' }), file({ url: '/subtitle/a/b?api_key=bad' }), file({ season: 2, episode: 3, url: '/subtitle/a/b?other=1' })], 'tv')
  } })
  var path = movie.replace('Movie.mkv', 'Show.S02E03.mkv')
  assert.equal(calls.length, 0)
  var data = await service(request(path))
  assert.deepEqual(data, { tracks: [{ id: 'abc/file1', name: 'Movie.srt', lang: 'es' }] })
  assert.match(calls[0], /season=2&episode=3/)
  assert.doesNotMatch(JSON.stringify(data), /secret|https:/)
  await service(request(path))
  assert.equal(calls.length, 1)
  await assert.rejects(service(request(path + '&track=abc/not-returned')), { status: 404 })
  assert.equal(calls.length, 1)
})

test('season pack files without their own season use the pack season', async function () {
  for (var [season, count] of [[2, 1], [1, 0], [null, 0]]) {
    var service = subtitles({ key: 'key', fetcher: async function () {
      return new Response(JSON.stringify({ status: true, results: [{ imdb_id: 'tt1234567', type: 'tv' }], subtitles: [{ season: season, full_season: true,
        unpack_files: [file({ season: 0, episode: 3 }), file({ season: 0, episode: 4, url: '/subtitle/abc/other' })] }] }))
    } })
    assert.equal((await service(request(movie.replace('Movie.mkv', 'Show.S02E03.mkv')))).tracks.length, count)
  }
})

test('validation, missing configuration, wrong-title fallbacks and provider failures stay explicit', async function () {
  await assert.rejects(subtitles()(request()), { status: 503 })
  for (var path of [movie.replace('tt1234567', 'bad'), movie + '&lang=en', movie.replace('lang=es', 'lang=xx'), movie + '&track=../file', movie.replace('Movie.mkv', 'Show.S01E01E02.mkv')]) {
    await assert.rejects(subtitles({ key: 'key' })(request(path)), { status: 400 })
  }
  for (var status of [401, 403, 429, 500]) {
    var service = subtitles({ key: 'key', fetcher: async function () { return new Response('', { status: status }) } })
    await assert.rejects(service(request()), { status: status === 429 ? 429 : status === 500 ? 502 : 503 })
  }
  await assert.rejects(subtitles({ key: 'key', fetcher: async function () { return result([], 'movie', 'tt7654321') } })(request()), { status: 502 })
  await assert.rejects(subtitles({ key: 'key', fetcher: async function () { return result([], 'tv') } })(request()), { status: 400 })
  await assert.rejects(subtitles({ key: 'key', fetcher: async function () { return new Response('x'.repeat(2097153)) } })(request()), { status: 502 })
  await assert.rejects(subtitles()(request(movie, 'POST')), { status: 405 })
})

test('real HTTP downloads only on selection and reuses the bounded disk cache after restart', async function (t) {
  var directory = mkdtempSync(join(tmpdir(), 'tv-subs-')), app, base, downloads = 0
  var fetcher = async function (url) {
    if (String(url).startsWith('https://api.subdl.com/')) return result([file({ url: '/subtitle/abc/file1?api_key=account' })])
    assert.equal(String(url), 'https://dl.subdl.com/subtitle/abc/file1')
    downloads++
    return new Response(srt)
  }
  async function start() {
    app = startServer({ path: join(directory, 'db.sqlite'), port: 0, host: '127.0.0.1', subdlKey: 'secret', fetcher: fetcher })
    await once(app.server, 'listening')
    base = 'http://127.0.0.1:' + app.server.address().port
  }
  t.after(async function () { await app.close(); rmSync(directory, { recursive: true }) })
  await start()
  mkdirSync(join(directory, 'subtitles'))
  for (var index = 0; index < 128; index++) writeFileSync(join(directory, 'subtitles', index.toString(16).padStart(64, '0') + '.vtt'), subtitleVtt(srt))
  assert.equal((await fetch(base + movie, { headers: { Origin: 'https://evil.test' } })).status, 403)
  assert.equal((await fetch(base + movie)).status, 200)
  assert.equal(downloads, 0)
  var selected = movie + '&track=abc%2Ffile1'
  var responses = await Promise.all([fetch(base + selected), fetch(base + selected)])
  for (var response of responses) assert.equal((await response.json()).text, subtitleVtt(srt))
  assert.equal(downloads, 1)
  assert.equal(readdirSync(join(directory, 'subtitles')).length, 128)
  await app.close()
  await start()
  assert.equal((await (await fetch(base + selected)).json()).text, subtitleVtt(srt))
  assert.equal(downloads, 1)
})
