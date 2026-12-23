import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import worker from './worker.mjs'
import { openDatabase } from './sqlite.mjs'
import { cachedFetch } from './upstream.mjs'
import { subtitles } from './subtitles.mjs'
import { readFile, writeFile, mkdir, rename, readdir, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

export function startServer(options = {}) {
  var database = openDatabase(options.path || process.env.DB_PATH || '/data/tv-center.sqlite')
  var subtitleDir = join(dirname(options.path || process.env.DB_PATH || '/data/tv-center.sqlite'), 'subtitles')
  var subtitleWrites = Promise.resolve()
  function subtitlePath(id) { return join(subtitleDir, createHash('sha256').update(id).digest('hex') + '.vtt') }
  var env = {
    DB: database.DB,
    ALLOWED_ORIGINS: options.origins ?? process.env.ALLOWED_ORIGINS ?? 'http://localhost:8000,http://127.0.0.1:8000,null,file://',
    READ_ONLY: options.readOnly ?? process.env.READ_ONLY,
    OMDB_API_KEY: options.omdbKey ?? process.env.OMDB_API_KEY,
    FETCH: cachedFetch(options.fetcher),
    SUBTITLES: subtitles({ key: options.subdlKey ?? process.env.SUBDL_API_KEY, fetcher: options.fetcher,
      async read(id) {
        try { return await readFile(subtitlePath(id), 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }
      },
      write(id, text) {
        // Serialize eviction so concurrent selections keep the same disk limit.
        var writing = subtitleWrites.then(async function () {
          await mkdir(subtitleDir, { recursive: true })
          var temporary = subtitlePath(id) + '.' + randomUUID()
          try { await writeFile(temporary, text); await rename(temporary, subtitlePath(id)) }
          finally { await unlink(temporary).catch(function () {}) }
          var files = (await readdir(subtitleDir)).filter(function (name) { return /^[a-f\d]{64}\.vtt$/.test(name) })
          if (files.length > 128) {
            var dated = await Promise.all(files.map(async function (name) { return { name: name, time: (await stat(join(subtitleDir, name))).mtimeMs } }))
            dated.sort(function (a, b) { return a.time - b.time })
            await Promise.all(dated.slice(0, files.length - 128).map(function (file) { return unlink(join(subtitleDir, file.name)) }))
          }
        })
        subtitleWrites = writing.catch(function () {})
        return writing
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
