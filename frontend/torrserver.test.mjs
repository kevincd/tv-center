import assert from 'node:assert/strict'
import test from 'node:test'
import { pickVideo, torrRequest, torrServerUrl, torrentStream, videoFiles } from './src/torrserver.js'

const hash = '0123456789abcdef0123456789abcdef01234567'
const base = 'http://pi.test:8080/torrent'
const magnet = 'magnet:?xt=urn:btih:' + hash + '&dn=Serie&tr=udp%3A%2F%2Ftracker.test'
const originalFetch = globalThis.fetch

test.afterEach(() => { globalThis.fetch = originalFetch })

test('packaged apps require an absolute server URL and never fetch local widget files', async () => {
  globalThis.fetch = () => assert.fail('unconfigured server fetched')
  await assert.rejects(torrRequest('', 'list'), /Configura la dirección/)
  assert.equal(torrServerUrl(base, 'file:///app/index.html'), base)
  assert.throws(() => torrServerUrl('/torrent', 'file:///app/index.html'))
})

test('adds the exact magnet persistently, lists server downloads and reads returned file IDs', async () => {
  const requests = []
  const torrent = { hash, title: 'Serie', stat: 3, file_stats: [
    { id: 1, path: 'cover.jpg' }, { id: 4, path: 'Serie/E02.MKV', length: 42 },
    { id: 7, path: 'Serie/E01.mp4', length: 84 }, { id: 0, path: 'invalid.mp4' }
  ] }
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    return { ok: true, json: async () => requests.length === 2 ? [torrent] : torrent }
  }
  const added = await torrRequest(base, 'add', { magnet, title: 'Serie' })
  assert.deepEqual(JSON.parse(requests[0].options.body), { action: 'add', link: magnet, title: 'Serie', save_to_db: true })
  assert.equal(requests[0].url, base + '/torrents')
  assert.equal(requests[0].options.method, 'POST')
  assert.deepEqual(await torrRequest(base, 'list'), [torrent])
  const info = await torrRequest(base, 'stat', added)
  assert.equal(requests[2].url, base + '/stream?link=' + hash + '&stat')
  assert.equal(requests[2].options.method, 'GET')
  assert.equal(requests[2].options.body, undefined)
  assert.deepEqual(videoFiles(info).map(file => file.id), [4, 7])
  assert.equal(torrentStream(base, info.hash, videoFiles(info)[0].id), base + '/stream?link=' + hash + '&index=4&play')
})

test('removes a download by hash and accepts the empty response', async () => {
  let request
  globalThis.fetch = async (url, options) => { request = { url, options }; return { ok: true, json: async () => { throw new SyntaxError('empty') } } }
  assert.equal(await torrRequest(base, 'rem', { hash }), undefined)
  assert.equal(request.url, base + '/torrents')
  assert.deepEqual(JSON.parse(request.options.body), { action: 'rem', hash })
  await assert.rejects(torrRequest(base, 'rem', { hash: '../x' }), /fuente no válida/)
})

test('server configuration resolves the local proxy and rejects mixed content and credentials', () => {
  assert.equal(torrServerUrl('/torrent/', 'http://pi.test:8080/'), base)
  assert.equal(torrServerUrl('https://stream.test/', 'https://site.test/tv-center/'), 'https://stream.test')
  for (const value of ['http://pi.test', 'magnet:?xt=x', 'javascript:alert(1)', 'https://user:secret@stream.test', 'https://stream.test/?key=x', 'https://stream.test/#x']) {
    assert.throws(() => torrServerUrl(value, 'https://site.test/'))
  }
})

test('empty server list and pending metadata are valid, malformed responses are not', async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => null })
  assert.deepEqual(await torrRequest(base, 'list'), [])
  assert.deepEqual(videoFiles({ hash }), [])
  for (const data of [{}, [{ hash: 'bad' }], { hash, file_stats: {} }]) {
    globalThis.fetch = async () => ({ ok: true, json: async () => data })
    await assert.rejects(torrRequest(base, Array.isArray(data) ? 'list' : 'add', { magnet }))
  }
})

test('reports HTTP, network and JSON errors and validates magnet and file boundaries', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 503 })
  await assert.rejects(torrRequest(base, 'list'), /HTTP 503/)
  globalThis.fetch = async () => { throw new TypeError('network') }
  await assert.rejects(torrRequest(base, 'list'), /dirección en Descargas/)
  globalThis.fetch = async () => ({ ok: true, json: async () => { throw new SyntaxError('HTML') } })
  await assert.rejects(torrRequest(base, 'list'), /dirección en Descargas/)
  await assert.rejects(torrRequest(base, 'add', { magnet: 'https://file.test' }), /magnet válido/)
  await assert.rejects(torrRequest(base, 'stat', { hash: '../settings' }), /fuente no válida/)
  for (const id of [0, -1, 1.5, '2']) assert.throws(() => torrentStream(base, hash, id))
})

test('lists external subtitles using the exact video ID and ignores upstream track URLs', async () => {
  let request
  globalThis.fetch = async (url, options) => {
    request = { url, options }
    return { ok: true, json: async () => [
      { index: 8, name: 'movie.es.srt', title: 'Español', lang: 'es', url: 'https://untrusted.test/private' },
      { index: 2, name: 'movie.en.ass', lang: 'en' },
      { index: 8, name: 'duplicate.srt' }, { index: 0, name: 'invalid.srt' },
      { index: '3', name: 'invalid.srt' }, { index: 4, name: '' }, null
    ] }
  }
  assert.deepEqual(await torrRequest(base, 'subs', { hash, file: 7 }), [
    { index: 8, name: 'Español', lang: 'es' }, { index: 2, name: 'movie.en.ass', lang: 'en' }
  ])
  assert.equal(request.url, base + '/subs/' + hash + '/7')
  assert.equal(request.options.method, 'GET')
  assert.equal(request.options.body, undefined)
})

test('subtitle selection requests UTF-8 WebVTT using the torrent track index', async () => {
  let requested
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHola\n'
  globalThis.fetch = async url => { requested = url; return { ok: true, text: async () => vtt } }
  assert.equal(await torrRequest(base, 'subtitle', { hash, file: 7, track: 8 }), vtt)
  assert.equal(requested, base + '/subs/' + hash + '/7?track=8&format=vtt&encoding=utf8')
})

test('empty subtitles, unsupported servers and malformed responses have distinct outcomes', async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => [] })
  assert.deepEqual(await torrRequest(base, 'subs', { hash, file: 1 }), [])
  globalThis.fetch = async () => ({ ok: false, status: 404 })
  await assert.rejects(torrRequest(base, 'subs', { hash, file: 1 }), /subtítulos.*HTTP 404/)
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ error: 'wrong format' }) })
  await assert.rejects(torrRequest(base, 'subs', { hash, file: 1 }), /lista de subtítulos no es válida/)
  for (const text of ['<html>not WebVTT</html>', 'WEBVTTmalformed', 'WEBVTT\n' + 'x'.repeat(2 * 1024 * 1024)]) {
    globalThis.fetch = async () => ({ ok: true, text: async () => text })
    await assert.rejects(torrRequest(base, 'subtitle', { hash, file: 1, track: 2 }), /formato compatible/)
  }
})

test('subtitle paths reject invalid hashes, video IDs and track indexes before requesting', async () => {
  globalThis.fetch = async () => { assert.fail('invalid subtitle request reached the network') }
  await assert.rejects(torrRequest(base, 'subs', { hash: '../settings', file: 1 }))
  for (const file of [0, -1, 1.5, '7']) await assert.rejects(torrRequest(base, 'subs', { hash, file }))
  for (const track of [0, -1, 1.5, '8']) await assert.rejects(torrRequest(base, 'subtitle', { hash, file: 1, track }))
})

test('subtitle timeouts cover a stalled response body even without AbortController', async t => {
  const originalAbort = globalThis.AbortController
  t.mock.timers.enable({ apis: ['setTimeout'] })
  globalThis.AbortController = undefined
  try {
    globalThis.fetch = async () => ({ ok: true, text: () => new Promise(() => {}) })
    const pending = torrRequest(base, 'subtitle', { hash, file: 1, track: 2 })
    await Promise.resolve()
    await Promise.resolve()
    t.mock.timers.tick(70000)
    await assert.rejects(pending, /tarda demasiado/)
  } finally { globalThis.AbortController = originalAbort }
})

test('pasted magnets use the display name and reject invalid hashes before contacting TorrServer', async () => {
  const bodies = []
  globalThis.fetch = async (url, options) => {
    bodies.push(JSON.parse(options.body))
    return Response.json({ hash })
  }
  await assert.rejects(torrRequest(base, 'add', { magnet: 'magnet:?xt=urn:btih:bad' }), /magnet válido/)
  const link = magnet.replace('Serie', 'Mi%20serie')
  await torrRequest(base, 'add', { magnet: link })
  assert.deepEqual(bodies, [{ action: 'add', link, title: 'Mi serie', save_to_db: true }])
})

test('pickVideo plays the requested episode or the largest file, and gives up when the episode is missing', () => {
  const files = [{ id: 1, path: 'Show/Show.S02E04.mkv', length: 9 }, { id: 2, path: 'Show/Show.S02E05.mkv', length: 5 }, { id: 3, path: 'Show/sample.mkv', length: 1 }]
  assert.equal(pickVideo(files).id, 1)
  assert.equal(pickVideo(files, { season: 2, episode: 5 }).id, 2)
  assert.equal(pickVideo([{ id: 4, path: 'Friends 2x05.avi' }], { season: 2, episode: 5 }).id, 4)
  assert.equal(pickVideo(files, { season: 2, episode: 6 }), null)
  assert.equal(pickVideo([]), null)
})


test('direct playback requires one video or an identified episode instead of guessing', () => {
  var files = [{ id: 2, path: 'Movie.mp4', length: 100 }, { id: 7, path: 'Other.mp4', length: 200 }]
  assert.equal(pickVideo(files, null, true), null)
  assert.equal(pickVideo([files[0]], null, true).id, 2)
  assert.equal(pickVideo([], null, true), null)
  assert.equal(pickVideo([{ id: 8, path: 'Show.S02E05.mp4' }, files[0]], { season: 2, episode: 5 }, true).id, 8)
  assert.equal(pickVideo([files[0]], { season: 2, episode: 5 }, true), null)
})
