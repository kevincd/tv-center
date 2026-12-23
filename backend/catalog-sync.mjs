import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { rows } from './scripts/import-imdb.mjs'

// Catalog sync jobs (CLI entry: sync.mjs). Owns the sync SQL; the API reads media through media-repository.mjs.
export var providers = JSON.parse(readFileSync(new URL('./providers.json', import.meta.url), 'utf8'))
var day = 86400000, batchSize = 20
var tmdbType = { movie: 'movie', series: 'tv' }
// List entries are torrent items; their optional `imdb` marks a media row the family saved. Never pruned.
var unsaved = "id NOT IN (SELECT json_extract(item_json, '$.imdb') FROM list_items WHERE json_valid(item_json) AND json_extract(item_json, '$.imdb') IS NOT NULL) AND id NOT IN (SELECT imdb FROM title_favorites)"

function field(obj, path) {
  return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k] }, obj)
}

function mapped(map, obj) {
  return Object.fromEntries(Object.entries(map).map(function (entry) { return [entry[0], field(obj, entry[1])] }))
}

export function text(value, max) {
  if (typeof value !== 'string') return null
  value = value.replace(/\s+/g, ' ').trim()
  return value && value.length <= max && !/[\x00-\x1f\x7f]/.test(value) ? value : null
}

function image(path) {
  return typeof path === 'string' && /^\/[\w-]{1,100}\.(jpg|jpeg|png|webp|svg)$/i.test(path) ? path : null
}

function iso(ms) { return new Date(ms).toISOString() }

export function transaction(sqlite, work) {
  sqlite.exec('BEGIN IMMEDIATE')
  try { work(); sqlite.exec('COMMIT') } catch (error) { sqlite.exec('ROLLBACK'); throw error }
}

// Spanish text from TMDB translations: es-ES first, then any other Spanish locale.
function spanish(detail, key, max) {
  var list = detail.translations && Array.isArray(detail.translations.translations) ? detail.translations.translations : []
  var es = list.filter(function (t) { return t && t.iso_639_1 === 'es' && t.data })
  es.sort(function (a, b) { return (b.iso_3166_1 === 'ES') - (a.iso_3166_1 === 'ES') })
  for (var t of es) {
    var value = text(t.data[key], max)
    if (value) return value
  }
  return null
}

export function tmdbRow(type, detail) {
  var row = mapped(providers.tmdb.map[type], detail)
  var title = text(row.title, 500)
  if (row.adult || row.softcore || !/^tt\d{5,12}$/.test(row.id || '') || !Number.isSafeInteger(row.tmdb_id) || !title) return null
  var date = /^\d{4}-\d{2}-\d{2}$/.test(row.release_date || '') ? row.release_date : null
  var year = date && +date.slice(0, 4) >= 1800 && +date.slice(0, 4) <= 2100 ? +date.slice(0, 4) : null
  var genres = Array.isArray(row.genres) ? row.genres.map(function (g) { return g && g.id }).filter(Number.isSafeInteger).slice(0, 20) : []
  return {
    id: row.id, tmdb_id: row.tmdb_id, type: type, title: title, original_title: text(row.original_title, 500) || title,
    year: year, title_es: spanish(detail, type === 'movie' ? 'title' : 'name', 500),
    overview: spanish(detail, 'overview', 4000) || text(row.overview, 4000),
    poster: image(row.poster), backdrop: image(row.backdrop), genres: JSON.stringify(genres),
    popularity: Number.isFinite(row.popularity) && row.popularity >= 0 ? row.popularity : null, release_date: date
  }
}

function context(sqlite, deps) {
  var clock = deps.now || Date.now, sleep = deps.sleep || function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms) }) }
  var last = 0
  // Sequential requests at the provider's rate; honors 429 Retry-After up to three times.
  async function request(url, options = {}, perSecond = 10, timeout = 30000) {
    for (var attempt = 0; ; attempt++) {
      var wait = last + 1000 / perSecond - clock()
      if (wait > 0) await sleep(wait)
      last = clock()
      var response = await (deps.fetch || fetch)(url, { ...options, signal: AbortSignal.timeout(timeout) })
      if (response.status !== 429 || attempt >= 3) return response
      await sleep((+response.headers.get('retry-after') || 10) * 1000)
    }
  }
  async function tmdb(path, params = {}) {
    var key = (deps.env || process.env).TMDB_API_KEY
    if (!key) throw new Error('TMDB_API_KEY missing')
    var url = new URL(providers.tmdb.url + path)
    for (var name in params) url.searchParams.set(name, params[name])
    url.searchParams.set('api_key', key)
    var response = await request(url, {}, providers.tmdb.perSecond)
    if (response.status === 404) return null
    if (!response.ok) throw new Error('TMDB HTTP ' + response.status + ' ' + path.split('?')[0])
    return response.json()
  }
  return {
    sqlite: sqlite, now: clock, request: request, tmdb: tmdb,
    detail(type, id) { return tmdb(providers.tmdb.detail.replace('{type}', tmdbType[type]).replace('{id}', id)) },
    exists(type, id) { return !!sqlite.prepare('SELECT 1 FROM media WHERE tmdb_id = ? AND type = ?').get(id, type) },
    state(job) { return sqlite.prepare('SELECT * FROM sync_state WHERE job = ?').get(job) || {} },
    cursor(job, value) {
      sqlite.prepare('INSERT INTO sync_state (job, cursor) VALUES (?, ?) ON CONFLICT(job) DO UPDATE SET cursor = excluded.cursor').run(job, JSON.stringify(value))
    }
  }
}

// One TMDB detail into media; null (404, adult, no IMDb id) removes that TMDB title unless saved in a list.
function store(ctx, type, id, detail) {
  var row = detail && tmdbRow(type, detail)
  if (!row) {
    ctx.sqlite.prepare('DELETE FROM media WHERE type = ? AND tmdb_id = ? AND ' + unsaved).run(type, id)
    return
  }
  ctx.sqlite.prepare('INSERT INTO media (id, title, original_title, type, year, rating, votes, tmdb_id, title_es, overview, poster, backdrop, genres, popularity, release_date, updated_at) ' +
    'VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, original_title = excluded.original_title, ' +
    'type = excluded.type, year = excluded.year, tmdb_id = excluded.tmdb_id, title_es = excluded.title_es, overview = excluded.overview, poster = excluded.poster, ' +
    'backdrop = excluded.backdrop, genres = excluded.genres, popularity = excluded.popularity, release_date = excluded.release_date, updated_at = excluded.updated_at')
    .run(row.id, row.title, row.original_title, type, row.year, row.tmdb_id, row.title_es, row.overview, row.poster, row.backdrop, row.genres, row.popularity, row.release_date, iso(ctx.now()))
  // The TMDB title now points at another IMDb id: drop the stale row.
  ctx.sqlite.prepare('DELETE FROM media WHERE type = ? AND tmdb_id = ? AND id != ? AND ' + unsaved).run(type, id, row.id)
}

// Fetches details sequentially and commits every 20 titles; `after(done)` runs inside each commit.
async function load(ctx, keys, after, skipExisting) {
  for (var i = 0; i < keys.length; i += batchSize) {
    var batch = keys.slice(i, i + batchSize), details = []
    for (var key of batch) details.push(skipExisting && ctx.exists(key[0], key[1]) ? undefined : await ctx.detail(key[0], key[1]))
    transaction(ctx.sqlite, function () {
      batch.forEach(function (key, j) { if (details[j] !== undefined) store(ctx, key[0], key[1], details[j]) })
      if (after) after(i + batch.length)
    })
  }
}

async function exportIds(ctx, type, date) {
  var config = providers['tmdb-export'], parts = date.split('-')
  var response = await ctx.request(config.url[type].replace('{date}', parts[1] + '_' + parts[2] + '_' + parts[0]), {}, 1, 300000)
  if (!response.ok) throw new Error('TMDB export HTTP ' + response.status)
  var input = Readable.fromWeb(response.body), unzip = createGunzip(), ids = [], popularity = [], seen = 0, limit = config.subset[type]
  input.on('error', function (error) { unzip.destroy(error) })
  // Keeps only the top N: every 4×N entries the buffer is ranked and cut, so memory never holds the whole export.
  function top() {
    var order = ids.map(function (_, i) { return i }).sort(function (a, b) { return popularity[b] - popularity[a] || ids[a] - ids[b] }).slice(0, limit)
    ids = order.map(function (i) { return ids[i] })
    popularity = order.map(function (i) { return popularity[i] })
  }
  for await (var line of createInterface({ input: input.pipe(unzip), crlfDelay: Infinity })) {
    var row
    try { row = mapped(config.map, JSON.parse(line)) } catch (_) { continue }
    if (row.adult || row.video || !Number.isSafeInteger(row.tmdb_id) || !(Number.isFinite(row.popularity) && row.popularity >= 0)) continue
    ids.push(row.tmdb_id)
    popularity.push(row.popularity)
    seen++
    if (ids.length >= 4 * limit) top()
  }
  if (!seen) throw new Error('Empty TMDB export')
  top()
  return ids
}

// Loads the top N of the TMDB export, most popular first (movies and series interleaved by rank).
// Resumable: the ranked queue is stored once per export and the cursor advances with each commit.
async function tmdbInitial(ctx, limit) {
  var date = iso(ctx.now() - day).slice(0, 10) // yesterday's export is always published
  var cursor = JSON.parse(ctx.state('tmdb-initial').cursor || 'null')
  var queue = JSON.parse(ctx.state('tmdb-initial-queue').cursor || 'null')
  if (cursor && cursor.total === undefined && queue && queue.date === cursor.date) cursor.total = queue.items.length // cursor written before `total`
  var finished = cursor && cursor.index >= cursor.total
  // A finished queue (~720 KB) is dropped; the export is ranked again only after reloadDays.
  if (finished && ctx.now() - Date.parse(cursor.date) < providers['tmdb-export'].reloadDays * day) {
    ctx.sqlite.prepare("DELETE FROM sync_state WHERE job = 'tmdb-initial-queue'").run()
    return { done: true, loaded: 0, remaining: 0 }
  }
  if (!cursor || finished || !queue || queue.date !== cursor.date) {
    var ranked = []
    for (var type of ['movie', 'series']) {
      var ids = await exportIds(ctx, type, date)
      ids.forEach(function (id, i) { ranked.push([type[0] + id, i / ids.length]) })
    }
    ranked.sort(function (a, b) { return a[1] - b[1] })
    queue = { date: date, items: ranked.map(function (entry) { return entry[0] }) }
    cursor = { date: date, index: 0, total: queue.items.length }
    transaction(ctx.sqlite, function () { ctx.cursor('tmdb-initial-queue', queue); ctx.cursor('tmdb-initial', cursor) })
  }
  var start = cursor.index, keys = queue.items.slice(start, limit ? start + limit : undefined).map(function (key) {
    return [key[0] === 'm' ? 'movie' : 'series', +key.slice(1)]
  })
  await load(ctx, keys, function (done) { ctx.cursor('tmdb-initial', { date: cursor.date, index: start + done, total: cursor.total }) }, true)
  var index = start + keys.length
  if (index >= queue.items.length) ctx.sqlite.prepare("DELETE FROM sync_state WHERE job = 'tmdb-initial-queue'").run()
  return { done: index >= queue.items.length, loaded: keys.length, remaining: queue.items.length - index }
}

// Daily: TMDB changes for titles we store, the oldest rows (6-month cache limit), then featured ranks.
async function tmdbChanges(ctx) {
  var started = ctx.now(), last = Date.parse(ctx.state('tmdb-changes').last_success || '')
  var from = iso(Math.max(Number.isFinite(last) ? last : started - day, started - 14 * day)).slice(0, 10), to = iso(started).slice(0, 10)
  var changed = 0
  for (var type of ['movie', 'series']) {
    var ids = new Set()
    for (var page = 1, pages = 1; page <= pages; page++) {
      var data = await ctx.tmdb(providers.tmdb.changes.replace('{type}', tmdbType[type]), { start_date: from, end_date: to, page: page })
      if (!data || !Array.isArray(data.results)) throw new Error('Invalid TMDB changes')
      pages = Number.isSafeInteger(data.total_pages) ? Math.min(data.total_pages, 500) : 1
      for (var r of data.results) if (r && !r.adult && Number.isSafeInteger(r.id)) ids.add(r.id)
    }
    var keys = [...ids].filter(function (id) { return ctx.exists(type, id) }).map(function (id) { return [type, id] })
    await load(ctx, keys)
    changed += keys.length
  }
  var oldest = ctx.sqlite.prepare('SELECT type, tmdb_id FROM media WHERE tmdb_id IS NOT NULL AND (updated_at IS NULL OR updated_at < ?) ORDER BY updated_at LIMIT ?')
    .all(iso(started), providers.tmdb.rollingRefresh).map(function (row) { return [row.type, row.tmdb_id] })
  await load(ctx, oldest)
  // Ranks change only after every trending page loaded: a failure keeps the previous ranks.
  for (var type of ['movie', 'series']) {
    var ranked = new Set()
    for (var page = 1; page <= providers.tmdb.trendingPages; page++) {
      var data = await ctx.tmdb(providers.tmdb.trending.replace('{type}', tmdbType[type]), { page: page })
      if (!data || !Array.isArray(data.results)) throw new Error('Invalid TMDB trending')
      for (var r of data.results) if (r && Number.isSafeInteger(r.id)) ranked.add(r.id)
    }
    await load(ctx, [...ranked].map(function (id) { return [type, id] }), null, true)
    transaction(ctx.sqlite, function () {
      ctx.sqlite.prepare('UPDATE media SET featured_rank = NULL WHERE type = ? AND featured_rank IS NOT NULL').run(type)
      var rank = ctx.sqlite.prepare('UPDATE media SET featured_rank = ? WHERE type = ? AND tmdb_id = ?')
      ;[...ranked].forEach(function (id, i) { rank.run(i + 1, type, id) })
    })
  }
  return { changed: changed, refreshed: oldest.length }
}

async function imdbRatings(ctx) {
  var config = providers.imdb, response = await ctx.request(config.url, {}, 1, 300000)
  if (!response.ok) throw new Error('IMDb ratings HTTP ' + response.status)
  var known = new Set(ctx.sqlite.prepare('SELECT id FROM media').all().map(function (row) { return row.id }))
  var update = ctx.sqlite.prepare('UPDATE media SET rating = ?, votes = ? WHERE id = ? AND (rating IS NOT ? OR votes IS NOT ?)')
  var updates = [], valid = 0, updated = 0
  // Commits every 5,000 rows; ratings are idempotent, so an interrupted run is simply repeated.
  function flush() {
    transaction(ctx.sqlite, function () { for (var values of updates) updated += update.run(...values).changes })
    updates = []
  }
  await rows(Readable.fromWeb(response.body), function (line) {
    var row = mapped(config.map, line), rating = +row.rating, votes = +row.votes
    if (!/^tt\d{5,12}$/.test(row.id || '') || !(rating >= 0 && rating <= 10) || !Number.isSafeInteger(votes) || votes < 0) return
    valid++
    if (known.has(row.id)) updates.push([rating, votes, row.id, rating, votes])
    if (updates.length >= 5000) flush()
  })
  if (!valid) throw new Error('No valid IMDb ratings; refusing the update')
  flush()
  return { updated: updated }
}

// Deletes TMDB rows past the 6-month cache limit, then the least popular rows while over the size cap.
function prune(ctx) {
  var config = providers.catalog, sqlite = ctx.sqlite
  var expired = sqlite.prepare('DELETE FROM media WHERE tmdb_id IS NOT NULL AND updated_at < ? AND ' + unsaved).run(iso(ctx.now() - config.maxAgeDays * day)).changes
  function used() {
    return sqlite.prepare('PRAGMA page_size').get().page_size * (sqlite.prepare('PRAGMA page_count').get().page_count - sqlite.prepare('PRAGMA freelist_count').get().freelist_count)
  }
  var size = used(), trimmed = 0
  if (size > config.maxBytes) {
    var count = sqlite.prepare('SELECT count(*) AS n FROM media').get().n
    trimmed = sqlite.prepare('DELETE FROM media WHERE id IN (SELECT id FROM media WHERE ' + unsaved + ' ORDER BY popularity, votes LIMIT ?)')
      .run(Math.ceil(count * (size - config.maxBytes) / size)).changes
  }
  return { expired: expired, trimmed: trimmed }
}

// Russian/Soviet titles (Kinopoisk id on Wikidata) outside the subset, added only when the app would find
// torrents for them: 98 % have none (DATA-STUDY.md §10). Resumable queue like tmdb-initial, rebuilt every refreshDays.
async function russianTitles(ctx, limit) {
  var config = providers.russian
  var cursor = JSON.parse(ctx.state('russian-titles').cursor || 'null')
  var queue = JSON.parse(ctx.state('russian-titles-queue').cursor || 'null')
  var finished = cursor && cursor.index >= cursor.total
  if (finished && ctx.now() - Date.parse(cursor.date) < config.refreshDays * day) return { done: true, added: 0, remaining: 0 }
  if (!cursor || finished || !queue || queue.date !== cursor.date) {
    var response = await ctx.request(config.wikidata + '?' + new URLSearchParams({ query: config.query, format: 'json' }),
      { headers: { 'user-agent': config.userAgent, accept: 'application/sparql-results+json' } }, 1, 120000)
    if (!response.ok) throw new Error('Wikidata HTTP ' + response.status)
    var data = await response.json()
    if (!data || !data.results || !Array.isArray(data.results.bindings)) throw new Error('Invalid Wikidata response')
    var known = new Set(ctx.sqlite.prepare('SELECT id FROM media').all().map(function (row) { return row.id }))
    var items = [...new Set(data.results.bindings.map(function (b) { return b && b.imdb && b.imdb.value }))]
      .filter(function (id) { return /^tt\d{7,10}$/.test(id || '') && !known.has(id) }).sort()
    queue = { date: iso(ctx.now()), items: items }
    cursor = { date: queue.date, index: 0, total: items.length, added: 0 }
    transaction(ctx.sqlite, function () { ctx.cursor('russian-titles-queue', queue); ctx.cursor('russian-titles', cursor) })
  }
  var end = Math.min(cursor.total, cursor.index + (limit || config.perRun)), added = 0
  while (cursor.index < end) {
    var id = queue.items[cursor.index], found = await ctx.tmdb('/find/' + id, { external_source: 'imdb_id' })
    var movie = found && Array.isArray(found.movie_results) && found.movie_results[0], show = found && Array.isArray(found.tv_results) && found.tv_results[0]
    var type = movie ? 'movie' : 'series', hit = movie || show, detail = null
    if (hit && Number.isSafeInteger(hit.id) && typeof (hit.title || hit.name) === 'string') {
      // Same query and match as mediaService.torrents: the card must open with sources.
      var url = new URL(config.rarbg)
      url.search = new URLSearchParams({ q: hit.title || hit.name, category: movie ? 'movies' : 'tv', sort: 'seeders', limit: '250' })
      var answer = await ctx.request(url, {}, config.perSecond)
      if (!answer.ok) throw new Error('RarBg HTTP ' + answer.status)
      var results = (await answer.json()).results
      if (!Array.isArray(results)) throw new Error('Invalid RarBg response')
      if (results.some(function (t) { return t && t.imdb === id && /^[a-f0-9]{40}$/i.test(t.infoHash || '') })) detail = await ctx.detail(type, hit.id)
    }
    cursor.index++
    transaction(ctx.sqlite, function () {
      if (detail) { store(ctx, type, hit.id, detail); added++; cursor.added++ }
      ctx.cursor('russian-titles', cursor)
    })
  }
  if (cursor.index >= cursor.total) ctx.sqlite.prepare("DELETE FROM sync_state WHERE job = 'russian-titles-queue'").run()
  return { done: cursor.index >= cursor.total, added: added, remaining: cursor.total - cursor.index }
}

export var jobs = { 'tmdb-initial': tmdbInitial, 'tmdb-changes': tmdbChanges, 'russian-titles': russianTitles, 'imdb-ratings': imdbRatings, prune: prune }

// Runs one job and records the outcome; a failure is stored in sync_state and returned, never thrown.
export async function runJob(sqlite, name, deps = {}) {
  var ctx = context(sqlite, deps)
  sqlite.prepare('INSERT INTO sync_state (job) VALUES (?) ON CONFLICT(job) DO NOTHING').run(name)
  try {
    var result = await jobs[name](ctx, deps.limit) || {}
    sqlite.prepare('UPDATE sync_state SET last_error = NULL, last_success = CASE WHEN ? THEN ? ELSE last_success END WHERE job = ?')
      .run(result.done === false ? 0 : 1, iso(ctx.now()), name)
    return { job: name, ok: true, ...result }
  } catch (error) {
    var message = String(error && error.message || error).slice(0, 500)
    sqlite.prepare('UPDATE sync_state SET last_error = ? WHERE job = ?').run(iso(ctx.now()) + ' ' + message, name)
    return { job: name, ok: false, error: message }
  }
}
