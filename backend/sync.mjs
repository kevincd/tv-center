import { pathToFileURL } from 'node:url'
import { openDatabase } from './sqlite.mjs'
import { jobs, runJob } from './catalog-sync.mjs'

var hour = 3600000, slice = 1000, backupHour = 4 // host cron snapshots the DB at 04:20 local time (TZ)

// Due = never succeeded or last success over 24 h ago, so a long power-off is caught up at start.
export function dueJobs(sqlite, now) {
  var success = Object.fromEntries(sqlite.prepare('SELECT job, last_success FROM sync_state').all().map(function (row) { return [row.job, row.last_success] }))
  return Object.keys(jobs).filter(function (job) { return !(now - Date.parse(success[job] || '') < 24 * hour) })
}

async function run(sqlite, job, deps) {
  var started = Date.now(), result = await runJob(sqlite, job, deps)
  console.log(JSON.stringify({ ...result, seconds: Math.round((Date.now() - started) / 1000) }))
  return result
}

// One daemon pass: every due job in order; tmdb-initial advances in slices until complete. Stops in the backup hour.
export async function tick(sqlite, deps = {}) {
  var now = deps.now || Date.now, results = []
  for (var job of dueJobs(sqlite, now())) {
    do {
      if (new Date(now()).getHours() === backupHour) return results
      var result = await run(sqlite, job, { ...deps, limit: job === 'tmdb-initial' ? deps.slice || slice : undefined })
      results.push(result)
    } while (job === 'tmdb-initial' && result.ok && result.done === false)
  }
  return results
}

// Usage: node sync.mjs (daemon: at start, then hourly) | node sync.mjs <job|all> --once [--limit N].
export async function main(args, env = process.env) {
  var name = args[0], limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : undefined
  if (args.length && (!(name === 'all' || jobs[name]) || !args.includes('--once') || (limit !== undefined && !(Number.isSafeInteger(limit) && limit > 0)))) {
    throw new Error('Usage: node sync.mjs | node sync.mjs <' + Object.keys(jobs).join('|') + '|all> --once [--limit N]')
  }
  var database = openDatabase(env.DB_PATH || '/data/tv-center.sqlite'), results = []
  try {
    if (!args.length) {
      for (;;) {
        await tick(database.sqlite, { env: env })
        await new Promise(function (resolve) { setTimeout(resolve, hour) })
      }
    }
    for (var job of name === 'all' ? Object.keys(jobs) : [name]) results.push(await run(database.sqlite, job, { env: env, limit: limit }))
  } finally { database.close() }
  return results
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  var results = await main(process.argv.slice(2))
  if (results.some(function (result) { return !result.ok })) process.exitCode = 1
}
