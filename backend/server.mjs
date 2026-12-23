import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import worker from './worker.mjs'
import { openDatabase } from './sqlite.mjs'
import { cachedFetch } from './upstream.mjs'
import { subtitles } from './subtitles.mjs'
import { translator } from './subtitle-translate.mjs'
import { mediaRepository } from './media-repository.mjs'
import { readFile, writeFile, mkdir, rename, readdir, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

// VTT files named by the hash of their id; past `limit`, the oldest writes are evicted.
function diskCache(directory, limit) {
  var writes = Promise.resolve()
  function path(id) { return join(directory, createHash('sha256').update(id).digest('hex') + '.vtt') }
  return {
    async read(id) {
      try { return await readFile(path(id), 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }
    },
    write(id, text) {
      // Serialize eviction so concurrent selections keep the same disk limit.
      var writing = writes.then(async function () {
        await mkdir(directory, { recursive: true })
        var temporary = path(id) + '.' + randomUUID()
        try { await writeFile(temporary, text); await rename(temporary, path(id)) }
        finally { await unlink(temporary).catch(function () {}) }
        var files = (await readdir(directory)).filter(function (name) { return /^[a-f\d]{64}\.vtt$/.test(name) })
        if (files.length > limit) {
          var dated = await Promise.all(files.map(async function (name) { return { name: name, time: (await stat(join(directory, name))).mtimeMs } }))
          dated.sort(function (a, b) { return a.time - b.time })
          await Promise.all(dated.slice(0, files.length - limit).map(function (file) { return unlink(join(directory, file.name)) }))
        }
      })
      writes = writing.catch(function () {})
      return writing
    }
  }
}

export function startServer(options = {}) {
  var database = openDatabase(options.path || process.env.DB_PATH || '/data/tv-center.sqlite')
  var dataDir = dirname(options.path || process.env.DB_PATH || '/data/tv-center.sqlite')
  var media = mediaRepository(database.DB), translations = diskCache(join(dataDir, 'translations'), 2000)
  var cfAccount = options.cfAccount ?? process.env.CF_ACCOUNT_ID, cfToken = options.cfToken ?? process.env.CF_API_TOKEN
  function today() { return new Date().toISOString().slice(0, 10) }
  var env = {
    DB: database.DB,
    ALLOWED_ORIGINS: options.origins ?? process.env.ALLOWED_ORIGINS ?? 'http://localhost:8000,http://127.0.0.1:8000,null,file://',
    READ_ONLY: options.readOnly ?? process.env.READ_ONLY,
    OMDB_API_KEY: options.omdbKey ?? process.env.OMDB_API_KEY,
    FETCH: cachedFetch(options.fetcher),
    SUBTITLES: subtitles({ key: options.subdlKey ?? process.env.SUBDL_API_KEY, fetcher: options.fetcher,
      ...diskCache(join(dataDir, 'subtitles'), 128),
      translate: cfAccount && cfToken && translator({ account: cfAccount, token: cfToken, fetcher: options.fetcher, ...translations,
        used() { return media.usedQuota('cloudflare', today()) },
        spend(neurons) { return media.addQuota('cloudflare', today(), neurons) }
      }),
      async synopsis(imdb) {
        var item = await media.get(imdb)
        return item ? (item.title + ' (' + item.year + '). ' + (item.overview || '')).replace(/\s+/g, ' ').trim().slice(0, 600) : '(sin datos)'
      }
    })
  }
  var server = createServer(async function (incoming, outgoing) {
    var controller = new AbortController()
    incoming.on('aborted', function () { controller.abort() })
    try {
      var request = new Request(new URL(incoming.url, 'http://localhost'), {
        method: incoming.method,
        headers: incoming.headers,
        body: ['GET', 'HEAD'].includes(incoming.method) ? undefined : Readable.toWeb(incoming),
        duplex: 'half', signal: controller.signal
      })
      var response = await worker.fetch(request, env)
      outgoing.writeHead(response.status, Object.fromEntries(response.headers))
      outgoing.end(Buffer.from(await response.arrayBuffer()))
    } catch (_) {
      if (!outgoing.headersSent) outgoing.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' })
      outgoing.end(JSON.stringify({ error: 'No se pudieron guardar o cargar los datos. Inténtalo de nuevo.' }))
    }
  })
  server.requestTimeout = 30000
  server.headersTimeout = 10000
  server.listen(options.port ?? Number(process.env.PORT || 8787), options.host || '0.0.0.0')
  return { server: server, database: database, env: env, close() {
    return new Promise(function (resolve, reject) {
      server.close(function (error) {
        database.close()
        if (error) reject(error)
        else resolve()
      })
      server.closeIdleConnections()
    })
  } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  var app = startServer(), stopping = false
  app.server.on('listening', function () { console.log('API listening on port ' + app.server.address().port) })
  app.server.on('error', function (error) { console.error(error.message); process.exitCode = 1; app.database.close() })
  function stop() {
    if (stopping) return
    stopping = true
    var deadline = setTimeout(function () { app.server.closeAllConnections() }, 10000)
    app.close().then(function () { clearTimeout(deadline) }, function (error) { clearTimeout(deadline); console.error(error.message); process.exitCode = 1 })
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
}
