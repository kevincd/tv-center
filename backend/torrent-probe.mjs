import { pathToFileURL } from 'node:url'
import { openDatabase } from './sqlite.mjs'
import { text, transaction } from './catalog-sync.mjs'
import languages from './languages.mjs'

// Torrent track probing (TORRENT-PROBE-PLAN.md). Meant for a machine with spare RAM: it drives one TorrServer
// with N probes in parallel and writes to its own SQLite; `merge` copies the results into the Pi database.
var rarbg = 'https://therarbg.to/api/v1/search/', day = 86400000
var categories = { movies: 'movie', tv: 'series' }
var video = /\.(mp4|m4v|mkv|webm|avi|mov|ts|m2ts|mpg|mpeg|ogv)$/i // same list as the frontend's videoFiles
var trackers = ['udp://tracker.opentrackr.org:1337/announce', 'udp://open.stealth.si:80/announce', 'udp://exodus.desync.com:6969/announce', 'udp://tracker.therarbg.to:6969/announce', 'udp://open.tracker.cl:1337/announce']

function iso(ms) { return new Date(ms).toISOString() }
function count(value) { return Number.isSafeInteger(value) && value >= 0 ? value : 0 }
function lang(tags) {
  var value = tags && typeof tags.language === 'string' ? tags.language.toLowerCase() : ''
  return /^[a-z]{2,3}$/.test(value) && value !== 'und' ? value : null
}

function context(sqlite, deps) {
  var clock = deps.now || Date.now, sleep = deps.sleep || function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms) }) }
  var last = 0
  return {
    sqlite: sqlite, now: clock, sleep: sleep, base: (deps.env || process.env).TORRSERVER_URL || 'http://torrserver:8090',
    async fetch(url, options, timeout) { return (deps.fetch || fetch)(url, { ...options, signal: AbortSignal.timeout(timeout) }) },
    // RarBg allows ~30 requests per minute without a key.
    async rarbg(params) {
      var wait = last + 2000 - clock()
      if (wait > 0) await sleep(wait)
      last = clock()
      var response = await this.fetch(rarbg + '?' + new URLSearchParams({ sort: 'seeders', ...params }), {}, 30000)
      if (!response.ok) throw new Error('RarBg HTTP ' + response.status)
      var data = await response.json()
      if (!data || !Array.isArray(data.results)) throw new Error('Invalid RarBg response')
      return data
    },
    cursor(job, value) {
      if (value === undefined) return JSON.parse((sqlite.prepare('SELECT cursor FROM sync_state WHERE job = ?').get(job) || {}).cursor || 'null')
      sqlite.prepare('INSERT INTO sync_state (job, cursor) VALUES (?, ?) ON CONFLICT(job) DO UPDATE SET cursor = excluded.cursor').run(job, JSON.stringify(value))
    }
  }
}

export function torrentRow(torrent, category, now) {
  var hash = torrent && typeof torrent.infoHash === 'string' && /^[a-f\d]{40}$/i.test(torrent.infoHash) ? torrent.infoHash.toLowerCase() : null
  var name = torrent && text(torrent.name, 500)
  if (!hash || !name || !categories[category]) return null
  return { hash: hash, imdb: /^tt\d{5,12}$/.test(torrent.imdb || '') ? torrent.imdb : null, name: name,
    size: count(torrent.size), category: categories[category], seeds: count(torrent.seeders), seeds_at: iso(now) }
}

// Newer seeds win; a known IMDb id is never replaced by a missing one.
var upsertSql = 'INSERT INTO torrents (hash, imdb, name, size, category, seeds, seeds_at, first_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
  'ON CONFLICT(hash) DO UPDATE SET seeds = excluded.seeds, seeds_at = excluded.seeds_at, imdb = coalesce(excluded.imdb, torrents.imdb) WHERE excluded.seeds_at >= torrents.seeds_at'
function upsert(ctx, rows) {
  var statement = ctx.sqlite.prepare(upsertSql)
  transaction(ctx.sqlite, function () {
    rows.forEach(function (row) { statement.run(row.hash, row.imdb, row.name, row.size, row.category, row.seeds, row.seeds_at, row.seeds_at) })
  })
  return rows.length
}

// Most-seeded RarBg torrents per category, unfiltered and per search language (RarBg caps each query at 1,250).
async function scan(ctx, options) {
  var found = 0
  for (var category in categories) {
    for (var language of [''].concat(Object.keys(languages))) {
      for (var page = 1; page <= (options.pages || Infinity); page++) {
        var data = await ctx.rarbg({ category: category, page: page, ...(language ? { language: language } : {}) })
        found += upsert(ctx, data.results.map(function (t) { return torrentRow(t, category, ctx.now()) }).filter(Boolean))
        if (!data.results.length || !(page < data.pages)) break
      }
    }
  }
  return { found: found }
}

// Catalog titles in batches (most voted first), keeping only RarBg results with that exact IMDb id, as
// media-service.mjs does. `from` reads `media` from another database (e.g. a copy of the Pi's).
// shortcut: OFFSET cursor can skip or repeat a few titles when votes change between runs; switch to a stored queue if that matters.
async function catalog(ctx, options) {
  var table = 'media'
  if (options.from) { ctx.sqlite.prepare('ATTACH DATABASE ? AS catalog').run(options.from); table = 'catalog.media' }
  try {
    // Unreleased titles have no torrents worth a request; NULL dates are legacy IMDb rows (released). Each date window
    // keeps its own cursor, so runs by release date can alternate.
    var job = 'torrent-catalog' + (options.since || options.until ? ':' + (options.since || '') + ':' + (options.until || '') : '')
    var until = options.until || iso(ctx.now()).slice(0, 10), offset = ctx.cursor(job) || 0
    var titles = ctx.sqlite.prepare('SELECT id, title, type FROM ' + table + ' WHERE (release_date IS NULL OR release_date <= ?) AND (? IS NULL OR release_date >= ?) ' +
      'ORDER BY votes DESC, id LIMIT ? OFFSET ?').all(until, options.since || null, options.since || null, options.limit || 100, offset)
    if (!titles.length) return { titles: 0, found: 0, done: true }
    var found = 0
    for (var i = 0; i < titles.length; i++) {
      var item = titles[i], category = item.type === 'movie' ? 'movies' : 'tv'
      var data = await ctx.rarbg({ q: item.title, category: category, limit: 250 })
      found += upsert(ctx, data.results.filter(function (t) { return t && t.imdb === item.id }).map(function (t) { return torrentRow(t, category, ctx.now()) }).filter(Boolean))
      ctx.cursor(job, offset + i + 1) // per title: a failure repeats only that title
    }
    return { titles: titles.length, found: found, done: false }
  } finally { if (options.from) ctx.sqlite.exec('DETACH DATABASE catalog') }
}

// Movie: largest video (skips extras). Pack: first SxxEyy episode, as packs keep their tracks across episodes.
export function pickVideo(files) {
  var videos = files.filter(function (file) { return video.test(file.path) })
  var episodes = videos.map(function (file) {
    var m = file.path.match(/S(\d{1,2})E(\d{1,3})/i)
    return m && { file: file, key: +m[1] * 1000 + +m[2] }
  }).filter(Boolean)
  if (episodes.length > 1) return episodes.sort(function (a, b) { return a.key - b.key })[0].file
  return videos.sort(function (a, b) { return b.length - a.length })[0] || null
}

export function tracks(data) {
  var streams = data && Array.isArray(data.streams) ? data.streams : []
  return {
    audio: streams.filter(function (s) { return s && s.codec_type === 'audio' }).map(function (s) {
      return { lang: lang(s.tags), title: text(s.tags && s.tags.title, 100), codec: text(s.codec_name, 30) }
    }),
    subs: streams.filter(function (s) { return s && s.codec_type === 'subtitle' }).map(function (s) {
      return { lang: lang(s.tags), title: text(s.tags && s.tags.title, 100), forced: !!(s.disposition && s.disposition.forced) }
    })
  }
}

async function torrServer(ctx, path, options, timeout) {
  var response = await ctx.fetch(ctx.base + path, options, timeout)
  if (!response.ok) throw new Error('TorrServer HTTP ' + response.status)
  return response
}
function command(ctx, body) {
  return torrServer(ctx, '/torrents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 15000)
}

async function probeOne(ctx, row, keep) {
  var result = { status: 'error' }, magnet = 'magnet:?xt=urn:btih:' + row.hash + '&dn=' + encodeURIComponent(row.name) +
    trackers.map(function (t) { return '&tr=' + encodeURIComponent(t) }).join('')
  try {
    var stat
    try {
      stat = await (await torrServer(ctx, '/stream?link=' + encodeURIComponent(magnet) + '&stat', {}, 90000)).json()
    } catch (error) {
      if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) result.status = 'no_peers'
      throw error
    }
    if (!stat || String(stat.hash).toLowerCase() !== row.hash || !Array.isArray(stat.file_stats)) throw new Error('Invalid stat')
    var files = stat.file_stats.filter(function (f) {
      return f && Number.isSafeInteger(f.id) && f.id > 0 && text(f.path, 1000) && Number.isSafeInteger(f.length) && f.length >= 0
    }).map(function (f) { return { id: f.id, path: f.path, length: f.length } })
    result.files = files
    var file = pickVideo(files)
    if (!file) return Object.assign(result, { status: 'no_video' })
    result.file = file.path
    // /ffp answers 400 when ffprobe gets too little data in time (mostly under parallel load): retry twice in place.
    for (var attempt = 0; ; attempt++) {
      try { var found = tracks(await (await torrServer(ctx, '/ffp/' + row.hash + '/' + file.id, {}, 120000)).json()); break } catch (error) {
        if (attempt >= 2 || !/HTTP 400$/.test(error.message)) throw error
        await ctx.sleep(5000)
      }
    }
    // ffprobe answers an empty stream list when it got no data in time: a retry, not a final result.
    if (!found.audio.length) throw new Error('No audio track read')
    return Object.assign(result, { status: 'ok' }, found)
  } catch (error) {
    result.error = String(error && error.message || error).slice(0, 200)
    return result
  } finally {
    // Probing puts the torrent in TorrServer's list; remove it unless it was there before this run.
    if (!keep.has(row.hash)) await command(ctx, { action: 'rem', hash: row.hash }).catch(function () {})
  }
}

// Video quality bucket from the release name; a title's torrents are sampled per bucket.
var quality = "CASE WHEN t.name LIKE '%2160%' OR t.name LIKE '%4k%' OR t.name LIKE '%uhd%' THEN '2160' WHEN t.name LIKE '%1080%' THEN '1080' " +
  "WHEN t.name LIKE '%720%' THEN '720' ELSE 'other' END"
// Language the release name declares, with the frontend's markers (catalog.js `keep`); '' when none matches.
export function declared(name) {
  function marks(pattern) { return !!pattern && new RegExp(pattern, 'i').test(name) }
  return Object.keys(languages).find(function (key) {
    var l = languages[key]
    return marks(l.prefer) || !marks(l.exclude) && marks(l.include)
  }) || ''
}

// Per title (IMDb id; torrents without one stand alone), quality and declared language (single-language releases such as
// "[Esp] 720p" are small and would never win a quality slot), `perQuality` torrents are probed: the largest first
// (bigger releases carry more audio languages, see TORRENT-PROBE-PLAN.md), then by seeds. Torrents under `minSeeds` seeds
// are never probed: most end as no_peers after the 90 s metadata wait (2026 run: 2,051 of 2,732 no_peers had < 5 seeds).
// A finished probe fills its slot; a failed one moves behind unprobed siblings and is retried when due.
// `concurrency` probes run in parallel; groups are served by their best seeds, so popular titles go first.
async function probe(ctx, options) {
  // A stopped run (Ctrl-C, kill) leaves its in-flight torrents in TorrServer: remove them before taking the snapshot.
  for (var stale of ctx.cursor('torrent-probe') || []) await command(ctx, { action: 'rem', hash: stale }).catch(function () {})
  var inFlight = new Set()
  function track() { ctx.cursor('torrent-probe', [...inFlight]) }
  track()
  var list = await (await command(ctx, { action: 'list' })).json()
  var keep = new Set((list || []).map(function (t) { return String(t && t.hash).toLowerCase() }))
  ctx.sqlite.function('declared', { deterministic: true }, declared)
  var group = 'PARTITION BY coalesce(t.imdb, t.hash), ' + quality + ', declared(t.name)'
  var queue = ctx.sqlite.prepare('SELECT hash, name, attempts FROM (SELECT t.hash, t.name, p.status, p.next_try, coalesce(p.attempts, 0) AS attempts, ' +
    'max(t.seeds) OVER (' + group + ') AS best, row_number() OVER (' + group + " ORDER BY CASE WHEN p.status = 'ok' THEN 0 WHEN p.hash IS NULL THEN 1 " +
    "WHEN p.status = 'no_video' THEN 3 ELSE 2 END, t.size DESC, t.seeds DESC, t.hash) AS slot FROM torrents t LEFT JOIN torrent_probe p USING (hash) WHERE t.seeds >= ?) " +
    "WHERE slot <= ? AND (status IS NULL OR (status IN ('no_peers', 'error') AND next_try <= ?)) ORDER BY best DESC, hash LIMIT ?")
    .all(options.minSeeds || 5, options.perQuality || 1, iso(ctx.now()), options.limit || 100)
  var save = ctx.sqlite.prepare('INSERT INTO torrent_probe (hash, status, file, files, audio, subs, probed_at, attempts, next_try) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(hash) DO UPDATE SET status = excluded.status, file = excluded.file, files = excluded.files, audio = excluded.audio, subs = excluded.subs, ' +
    'probed_at = excluded.probed_at, attempts = excluded.attempts, next_try = excluded.next_try')
  var next = 0, totals = {}
  await Promise.all(Array.from({ length: Math.min(options.concurrency || 4, queue.length) }, async function () {
    while (next < queue.length) {
      var row = queue[next++], started = ctx.now()
      if (!keep.has(row.hash)) { inFlight.add(row.hash); track() }
      var result = await probeOne(ctx, row, keep), attempts = row.attempts + 1
      var retry = result.status === 'no_peers' || result.status === 'error' ? iso(ctx.now() + Math.min(30, 2 ** (attempts - 1)) * day) : null
      save.run(row.hash, result.status, result.file || null, result.files ? JSON.stringify(result.files) : null, result.audio ? JSON.stringify(result.audio) : null,
        result.subs ? JSON.stringify(result.subs) : null, iso(ctx.now()), attempts, retry)
      inFlight.delete(row.hash); track()
      totals[result.status] = (totals[result.status] || 0) + 1
      console.log(JSON.stringify({ hash: row.hash, name: row.name.slice(0, 60), status: result.status, seconds: Math.round((ctx.now() - started) / 1000),
        audio: (result.audio || []).map(function (a) { return a.lang }), error: result.error }))
    }
  }))
  return { probed: queue.length, ...totals }
}

// Copies another database's torrents and probes into this one. A finished probe ('ok', 'no_video') is never replaced.
async function merge(ctx, options) {
  if (!options.from) throw new Error('merge needs --from <sqlite>')
  ctx.sqlite.prepare('ATTACH DATABASE ? AS source').run(options.from)
  try {
    var before = ctx.sqlite.prepare('SELECT (SELECT count(*) FROM torrents) AS torrents, (SELECT count(*) FROM torrent_probe) AS probes').get()
    transaction(ctx.sqlite, function () {
      ctx.sqlite.exec(upsertSql.replace(/VALUES \(.*?\) /, 'SELECT hash, imdb, name, size, category, seeds, seeds_at, first_seen FROM source.torrents WHERE true '))
      ctx.sqlite.exec('INSERT INTO torrent_probe SELECT hash, status, file, files, audio, subs, probed_at, attempts, next_try FROM source.torrent_probe WHERE true ' +
        'ON CONFLICT(hash) DO UPDATE SET status = excluded.status, file = excluded.file, files = excluded.files, audio = excluded.audio, subs = excluded.subs, ' +
        "probed_at = excluded.probed_at, attempts = excluded.attempts, next_try = excluded.next_try WHERE torrent_probe.status NOT IN ('ok', 'no_video')")
    })
    var after = ctx.sqlite.prepare('SELECT (SELECT count(*) FROM torrents) AS torrents, (SELECT count(*) FROM torrent_probe) AS probes').get()
    return { torrents: after.torrents - before.torrents, probes: after.probes - before.probes }
  } finally { ctx.sqlite.exec('DETACH DATABASE source') }
}

export var commands = { scan: scan, catalog: catalog, probe: probe, merge: merge }

export async function run(sqlite, name, options = {}, deps = {}) {
  return { command: name, ...await commands[name](context(sqlite, deps), options) }
}

var usage = 'Usage: node torrent-probe.mjs scan [--pages N] | catalog [--limit N] [--from db] [--since YYYY-MM-DD] [--until YYYY-MM-DD] | probe [--concurrency N] [--limit N] [--per-quality N] [--min-seeds N] | merge --from db'
export async function main(args, env = process.env) {
  var name = args[0], options = {}
  if (!commands[name]) throw new Error(usage)
  for (var i = 1; i < args.length; i += 2) {
    var key = args[i].replace(/^--/, '').replace(/-(\w)/g, function (_, c) { return c.toUpperCase() }), value = args[i + 1]
    if (key === 'from' && value) options.from = value
    else if ((key === 'since' || key === 'until') && /^\d{4}-\d{2}-\d{2}$/.test(value)) options[key] = value
    else if (['pages', 'limit', 'concurrency', 'perQuality', 'minSeeds'].includes(key) && Number.isSafeInteger(+value) && +value > 0) options[key] = +value
    else throw new Error(usage)
  }
  var database = openDatabase(env.DB_PATH || '/data/tv-center.sqlite')
  try { return await run(database.sqlite, name, options, { env: env }) } finally { database.close() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(await main(process.argv.slice(2))))
