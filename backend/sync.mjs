import { pathToFileURL } from 'node:url'
import { openDatabase } from './sqlite.mjs'
import { jobs, runJob } from './catalog-sync.mjs'

// Usage: node sync.mjs <job|all> --once [--limit N]. The daemon loop arrives with the Compose service (phase 3).
export async function main(args, env = process.env) {
  var name = args[0], limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : undefined
  if (!(name === 'all' || jobs[name]) || !args.includes('--once') || (limit !== undefined && !(Number.isSafeInteger(limit) && limit > 0))) {
    throw new Error('Usage: node sync.mjs <' + Object.keys(jobs).join('|') + '|all> --once [--limit N]')
  }
  var database = openDatabase(env.DB_PATH || '/data/tv-center.sqlite'), results = []
  try {
    for (var job of name === 'all' ? Object.keys(jobs) : [name]) {
      var started = Date.now(), result = await runJob(database.sqlite, job, { env: env, limit: limit })
      console.log(JSON.stringify({ ...result, seconds: Math.round((Date.now() - started) / 1000) }))
      results.push(result)
    }
  } finally { database.close() }
  return results
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  var results = await main(process.argv.slice(2))
  if (results.some(function (result) { return !result.ok })) process.exitCode = 1
}
