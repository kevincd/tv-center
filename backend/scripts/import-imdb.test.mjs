import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import { importIMDb } from './import-imdb.mjs'

test('IMDb compressed TSV import joins ratings, preserves null years and quotes, and excludes adult/episode/unrated titles', async function (t) {
  var directory = mkdtempSync(join(tmpdir(), 'imdb-'))
  t.after(function () { rmSync(directory, { recursive: true }) })
  var basics = join(directory, 'basics.gz'), ratings = join(directory, 'ratings.gz')
  writeFileSync(basics, gzipSync('tconst\ttitleType\tprimaryTitle\toriginalTitle\tisAdult\tstartYear\n' +
    "tt0000001\tmovie\tA's Film\tOriginal\t0\t1999\n" +
    'tt0000002\ttvMiniSeries\tSeries\tSeries\t0\t\\N\n' +
    'tt0000003\ttvEpisode\tEpisode\tEpisode\t0\t2000\n' +
    'tt0000004\tmovie\tAdult\tAdult\t1\t2000\n' +
    'tt0000005\tmovie\tUnrated\tUnrated\t0\t2000\n'))
  writeFileSync(ratings, gzipSync('tconst\taverageRating\tnumVotes\n' +
    'tt0000001\t8.5\t100\ntt0000002\t9\t200\ntt0000003\t8\t100\ntt0000004\t8\t100\n'))
  var db = new DatabaseSync(':memory:')
  t.after(function () { db.close() })
  db.exec(readFileSync(new URL('../migrations/0004_media.sql', import.meta.url), 'utf8'))
  var sql = await importIMDb(basics, ratings)
  db.exec(sql)
  db.exec(sql)
  assert.equal(db.prepare('SELECT count(*) AS n FROM media').get().n, 2)
  assert.equal(db.prepare('SELECT title FROM media WHERE type = ?').get('movie').title, "A's Film")
  assert.equal(db.prepare('SELECT year FROM media WHERE type = ?').get('series').year, null)
  writeFileSync(ratings, gzipSync('tconst\taverageRating\tnumVotes\n'))
  await assert.rejects(importIMDb(basics, ratings), /empty import/)
})
