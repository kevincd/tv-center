import assert from 'node:assert/strict'
import test from 'node:test'
import { gstReady, hlsStream, inspectMetadata, pickVideo, torrRequest, torrServerUrl, torrentStream, videoFiles } from './src/torrserver.js'
import { saveLogin } from './src/media.js'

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

test('pickVideo requires one movie or one exact episode match', () => {
  const files = [{ id: 1, path: 'Show/Show.S02E04.mkv', length: 9 }, { id: 2, path: 'Show/Show.S02E05.mkv', length: 5 }, { id: 3, path: 'Show/sample.mkv', length: 1 }]
  assert.equal(pickVideo(files), null)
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

test('inspection requests only stat with the magnet, shares pending work and caches successes', async () => {
  const requests = []
  let finish
  globalThis.fetch = (url, options) => {
    requests.push({ url, options })
    return new Promise(resolve => { finish = resolve })
  }
  const server = base + '/inspect-shared'
  const a = inspectMetadata(server, { id: hash, magnet })
  const b = inspectMetadata(server, { id: hash, magnet })
  finish(Response.json({ hash, file_stats: [{ id: 8, path: '../Movie.mkv', length: 10 }] }))
  const result = await a
  assert.deepEqual(result, { hash, files: [{ id: 8, path: '../Movie.mkv', length: 10 }] })
  assert.equal(await b, result)
  assert.equal(await inspectMetadata(server, { id: hash, magnet }), result)
  assert.equal(requests.length, 1)
  const url = new URL(requests[0].url)
  assert.deepEqual([...url.searchParams.keys()], ['link', 'stat'])
  assert.equal(url.searchParams.get('link'), magnet)
  assert.equal(requests[0].options.method, 'GET')
  assert.equal(requests[0].options.body, undefined)
})

test('inspection rejects invalid inputs before traffic and rejects malformed metadata without caching errors', async () => {
  globalThis.fetch = () => assert.fail('invalid input reached network')
  for (const item of [{ id: 'bad', magnet }, { id: hash, magnet: magnet.replace(hash, 'a'.repeat(40)) }, { id: hash, magnet: 'https://x.test' }]) {
    await assert.rejects(inspectMetadata(base, item))
  }
  const data = [ {}, { hash: 'a'.repeat(40), file_stats: [] }, { hash }, { hash, file_stats: [] } ]
  const valid = { id: 2, path: 'Movie.mkv', length: 10 }
  for (const file of [{ ...valid, id: 0 }, { ...valid, id: '2' }, { ...valid, path: '' }, { ...valid, path: 'a\u0000.mkv' }, { ...valid, length: -1 }, { ...valid, length: Infinity }]) data.push({ hash, file_stats: [file] })
  data.push({ hash, file_stats: [valid, valid] })
  let calls = 0
  globalThis.fetch = async () => { calls++; return Response.json(data.shift()) }
  const total = data.length
  for (let i = 0; i < total; i++) await assert.rejects(inspectMetadata(base + '/retry', { id: hash, magnet }))
  assert.equal(calls, total)
})

test('closing inspection cancels only that waiter and ignores its late success', async () => {
  let finish, calls = 0
  globalThis.fetch = () => { calls++; return new Promise(resolve => { finish = resolve }) }
  const controller = new AbortController()
  const a = inspectMetadata(base + '/cancel', { id: hash, magnet }, controller.signal)
  const b = inspectMetadata(base + '/cancel', { id: hash, magnet })
  controller.abort()
  await assert.rejects(a, /cancelada/)
  finish(Response.json({ hash, file_stats: [{ id: 1, path: 'Movie.mkv', length: 1 }] }))
  assert.equal((await b).files[0].id, 1)
  assert.equal(calls, 1)
  await assert.rejects(inspectMetadata(base, { id: hash, magnet }, controller.signal), /cancelada/)
})

test('inspection times out, retries failures, and expires successful metadata after ten minutes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  globalThis.fetch = () => new Promise(() => {})
  const request = inspectMetadata(base + '/expire', { id: hash, magnet })
  t.mock.timers.tick(90000)
  await assert.rejects(request, /tarda demasiado/)
  let calls = 0
  globalThis.fetch = async () => { calls++; return Response.json({ hash, file_stats: [{ id: 1, path: 'Movie.mkv', length: 1 }] }) }
  await inspectMetadata(base + '/expire', { id: hash, magnet })
  t.mock.timers.tick(599999)
  await inspectMetadata(base + '/expire', { id: hash, magnet })
  assert.equal(calls, 1)
  t.mock.timers.tick(1)
  await inspectMetadata(base + '/expire', { id: hash, magnet })
  assert.equal(calls, 2)
})

test('ambiguous episodes and malformed file identifiers never autoplay', () => {
  const file = { id: 1, path: 'Show.S02E05.mkv', length: 1 }
  assert.equal(pickVideo([file, { ...file, id: 2 }], { season: 2, episode: 5 }), null)
  assert.equal(pickVideo([{ ...file, id: 0 }]), null)
  assert.equal(pickVideo([{ id: 1, path: 'extras.txt' }]), null)
})

test('inspection accepts a matching base32 BTIH and isolates server caches', async () => {
  const zero = '0'.repeat(40), link = 'magnet:?xt=urn:btih:' + 'A'.repeat(32)
  let calls = 0
  globalThis.fetch = async () => { calls++; return Response.json({ hash: zero, file_stats: [{ id: 1, path: 'Movie.mkv', length: 1 }] }) }
  await inspectMetadata(base + '/base32', { id: zero, magnet: link })
  await inspectMetadata(base + '/other-server', { id: zero, magnet: link })
  assert.equal(calls, 2)
})

test('an unselected series or multi-episode file needs a manual choice', () => {
  for (const path of ['Show.S02E05E06.mkv', 'Show.S02E05-06.mkv', 'Show.S02E05-E06.mkv']) {
    assert.equal(pickVideo([{ id: 1, path }], { season: 2, episode: 5 }), null)
  }
  assert.equal(pickVideo([{ id: 1, path: 'Show.S02E05.mkv' }]), null)
})


test('episode playback distinguishes release tags from ranges and rejects ambiguous identifiers', () => {
  const episode = { season: 2, episode: 5 }
  for (const path of ['Show.S02E05.1080p.mkv', 'Show.S02E05.720p.mkv', 'Show.S02E05.2024.mkv', 'Show.2x05.1080p.mkv']) {
    assert.equal(pickVideo([{ id: 1, path }], episode).id, 1, path)
  }
  for (const path of ['Show.S02E05extra.mkv', 'Show.S02E05and06.mkv', 'Show.S02E05 & 06.mkv', 'Show.S02E05+06.mkv', 'Show.2x05-06.mkv', 'Show.S02E05-06.mkv', 'Show.S02E05-E06.mkv', 'Show.S02E05.S02E06.mkv']) {
    assert.equal(pickVideo([{ id: 1, path }], episode), null, path)
  }
  assert.equal(pickVideo([{ id: 1, path: 'Show.S02E05.mkv' }, { id: 1, path: 'Other.mkv' }], episode), null)
  assert.equal(pickVideo([{ id: Number.MAX_SAFE_INTEGER + 1, path: 'Movie.mkv' }]), null)
})

test('metadata inspection requires an explicitly configured server before network traffic', async () => {
  globalThis.fetch = () => assert.fail('unconfigured inspection reached network')
  await assert.rejects(inspectMetadata('', { id: hash, magnet }), /Configura la dirección/)
})

test('a saved login goes only to the configured API origin and can be cleared', async () => {
  const headers = [], stored = {}
  globalThis.window = { tvCenterConfig: { apiBase: 'https://tv.example', torrServerBase: 'https://tv.example/torrent' } }
  globalThis.localStorage = { getItem: key => stored[key] || null, setItem: (key, value) => { stored[key] = value }, removeItem: key => { delete stored[key] } }
  globalThis.fetch = async (url, options) => { headers.push(options.headers); return { ok: true, json: async () => [] } }
  try {
    saveLogin('tv', 'contraseña')
    assert.deepEqual(Object.keys(stored), ['tv-center-auth:https://tv.example'])
    await torrRequest('https://tv.example/torrent', 'list')
    await torrRequest('https://tv.example.evil/torrent', 'list')
    await torrRequest(base, 'list')
    saveLogin('', '')
    await torrRequest('https://tv.example/torrent', 'list')
  } finally { delete globalThis.window; delete globalThis.localStorage }
  const json = { 'Content-Type': 'application/json' }
  assert.deepEqual(headers, [{ ...json, Authorization: 'Basic ' + Buffer.from('tv:contraseña').toString('base64') }, json, json, json])
})

test('HLS URLs validate the file and ask for a non-default audio track only', () => {
  assert.equal(hlsStream(base, hash, 2, 0), base + '/gst/' + hash + '/master.m3u8?index=2')
  assert.equal(hlsStream(base, hash, 2, 3), base + '/gst/' + hash + '/master.m3u8?index=2&audio=3')
  assert.throws(() => hlsStream(base, 'bad', 2, 0))
  assert.throws(() => hlsStream(base, hash, 0, 0))
})

test('GStreamer support is asked once per server and any failure means direct playback', async () => {
  const urls = []
  globalThis.fetch = async url => {
    urls.push(url)
    if (url.startsWith('http://gst.test')) return { ok: true, json: async () => ({ gstreamer: { works: true } }) }
    if (url.startsWith('http://old.test')) return { ok: false, status: 404 }
    throw new TypeError('offline')
  }
  assert.equal(await gstReady('http://gst.test/torrent'), true)
  assert.equal(await gstReady('http://gst.test/torrent'), true)
  assert.equal(await gstReady('http://old.test/torrent'), false)
  assert.equal(await gstReady('http://down.test/torrent'), false)
  assert.equal(await gstReady(''), false)
  assert.deepEqual(urls, ['http://gst.test/torrent/gst/echo', 'http://old.test/torrent/gst/echo', 'http://down.test/torrent/gst/echo'])
})
