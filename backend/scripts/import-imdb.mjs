import { createReadStream, writeFileSync } from 'node:fs'
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

export async function rows(file, visit) {
  var input = typeof file === 'string' ? createReadStream(file) : file, unzip = createGunzip()
  input.on('error', function (error) { unzip.destroy(error) })
  var lines = createInterface({ input: input.pipe(unzip), crlfDelay: Infinity })
  var header
  for await (var line of lines) {
    var fields = line.split('\t')
    if (!header) { header = fields; continue }
    visit(Object.fromEntries(header.map(function (key, i) { return [key, fields[i]] })))
  }
}

export async function importIMDb(basics, ratings) {
  var scores = new Map(), titles = []
  await rows(ratings, function (row) {
    var rating = +row.averageRating, votes = +row.numVotes
    if (/^tt\d{5,12}$/.test(row.tconst) && rating >= 0 && rating <= 10 && Number.isSafeInteger(votes) && votes > 0) {
      scores.set(row.tconst, { rating: rating, votes: votes })
    }
  })
  await rows(basics, function (row) {
    var type = { movie: 'movie', tvSeries: 'series', tvMiniSeries: 'series' }[row.titleType]
    var score = scores.get(row.tconst)
    if (!type || row.isAdult !== '0' || !score || !row.primaryTitle || row.primaryTitle === '\\N') return
    var year = row.startYear === '\\N' ? null : +row.startYear
    if (year !== null && (!Number.isInteger(year) || year < 1800 || year > 2100)) return
    titles.push({ id: row.tconst, title: row.primaryTitle, originalTitle: row.originalTitle === '\\N' ? row.primaryTitle : row.originalTitle, type: type, year: year, ...score })
  })
  // shortcut: import the 20,000 most-voted titles to fit D1 Free writes; batch a full catalog if needed.
  titles.sort(function (a, b) { return b.votes - a.votes || a.id.localeCompare(b.id) })
  titles = titles.slice(0, 20000)
  if (!titles.length) throw new Error('No valid IMDb titles; refusing an empty import')
  function sql(value) { return value === null ? 'NULL' : typeof value === 'number' ? String(value) : "'" + value.replace(/'/g, "''") + "'" }
  return titles.map(function (item) {
    return 'INSERT INTO media (id, title, original_title, type, year, rating, votes) VALUES (' +
      [item.id, item.title, item.originalTitle, item.type, item.year, item.rating, item.votes].map(sql).join(',') +
      ') ON CONFLICT(id) DO UPDATE SET title=excluded.title, original_title=excluded.original_title, type=excluded.type, year=excluded.year, rating=excluded.rating, votes=excluded.votes WHERE title IS NOT excluded.title OR original_title IS NOT excluded.original_title OR type IS NOT excluded.type OR year IS NOT excluded.year OR rating IS NOT excluded.rating OR votes IS NOT excluded.votes;'
  }).join('\n') + '\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  var [basics, ratings, output] = process.argv.slice(2)
  if (!basics || !ratings || !output) throw new Error('Usage: node scripts/import-imdb.mjs basics.tsv.gz ratings.tsv.gz output.sql')
  writeFileSync(output, await importIMDb(basics, ratings))
  console.log('IMDb import SQL written to ' + output)
}
