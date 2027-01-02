import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importDatabase, exportDatabase } from './scripts/migrate-pi.mjs'

function fixture(t) {
  var dir = mkdtempSync(join(tmpdir(), 'tv-migrate-'))
  t.after(function () { rmSync(dir, { recursive: true, force: true }) })
  var schema = ['0001_profiles.sql', '0002_sources.sql', '0003_progress.sql', '0004_media.sql'].map(function (file) {
    return readFileSync(new URL('./migrations/' + file, import.meta.url), 'utf8')
  }).join('\n')
  var sql = schema + `
CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE _cf_KV(key TEXT PRIMARY KEY, value BLOB);
INSERT INTO profiles VALUES ('p1','legacy','O''Brien 家','2025-01-02T03:04:05Z');
INSERT INTO profiles VALUES ('p2','other','O''Brien 家','2025-01-02T03:04:06Z');
INSERT INTO sources VALUES ('s','Source','{"url":"https://example.org/{q}"}','2025-01-02T03:04:05Z');
INSERT INTO media VALUES ('tt0133093','Matrix','Matrix','movie',NULL,8.7,100);
INSERT INTO list_items VALUES ('p1','favorites','hash','{"name":"Título","poster":null}','2025-01-02T03:04:05Z');
INSERT INTO progress VALUES ('p1','hash',1,'S01E01.mkv',120,1800,0,'2025-01-02T03:04:05Z');
INSERT INTO progress VALUES ('p1','hash',2,'S01E02.mkv',1700,1800,1,'2025-01-03T03:04:05Z');`
  var input = join(dir, 'd1.sql'), output = join(dir, 'pi.sqlite')
  writeFileSync(input, sql)
  return { dir, input, output, schema, sql }
}

test('imports all application content, keeps runtime schema, survives reopen and refuses overwrite', async function (t) {
  var f = fixture(t)
  await importDatabase(f.input, f.output)
  var db = new DatabaseSync(f.output)
  assert.equal(db.prepare('SELECT count(*) AS n FROM profiles').get().n, 2)
  assert.equal(db.prepare('SELECT name FROM profiles WHERE id=?').get('p1').name, "O'Brien 家")
  assert.equal(db.prepare('SELECT count(*) AS n FROM progress').get().n, 2)
  assert.equal(db.prepare('SELECT year FROM media').get().year, null)
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('d1_migrations','_cf_KV')").get().n, 0)
  db.close()
  await assert.rejects(importDatabase(f.input, f.output), /exist/i)
  var { openDatabase } = await import('./sqlite.mjs')
  var reopened = openDatabase(f.output)
  assert.equal(reopened.sqlite.prepare('SELECT created_at FROM list_items').get().created_at, '2025-01-02T03:04:05Z')
  reopened.close()
})

test('invalid schema, malformed SQL and orphan rows never publish a partial destination', async function (t) {
  var f = fixture(t)
  for (var sql of [f.sql + 'ALTER TABLE media ADD COLUMN extra TEXT;', f.sql + 'bad sql', f.sql + "INSERT INTO progress VALUES ('absent','hash',1,'x',0,10,0,'now');"]) {
    writeFileSync(f.input, sql)
    await assert.rejects(importDatabase(f.input, f.output))
    assert.equal(existsSync(f.output), false)
  }
  writeFileSync(f.input, f.sql)
  await importDatabase(f.input, f.output)
  assert.ok(existsSync(f.output))
})

test('exports a consistent app-only replacement snapshot that round trips into existing D1 schema', async function (t) {
  var f = fixture(t)
  var original = new DatabaseSync(f.output)
  original.exec(f.sql)
  original.close()
  var exported = join(f.dir, 'rollback.sql')
  exportDatabase(f.output, exported)
  assert.throws(function () { exportDatabase(f.output, exported) }, /exist/i)
  var db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON')
  db.exec(f.schema)
  db.exec("INSERT INTO profiles VALUES ('obsolete','shared','Old','old')")
  db.exec('BEGIN')
  db.exec(readFileSync(exported, 'utf8'))
  db.exec('COMMIT')
  assert.equal(db.prepare('SELECT count(*) AS n FROM profiles').get().n, 2)
  assert.equal(db.prepare('SELECT name FROM profiles WHERE id=?').get('p1').name, "O'Brien 家")
  assert.equal(db.prepare('SELECT count(*) AS n FROM progress').get().n, 2)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  assert.ok(!readFileSync(exported, 'utf8').includes('_cf_KV'))
  db.close()
})

test('title favorites and their timestamps survive export/import while older exports remain accepted', async function (t) {
  var f = fixture(t)
  await importDatabase(f.input, f.output)
  var db = new DatabaseSync(f.output)
  db.prepare('INSERT INTO title_favorites VALUES (?, ?, ?, ?)').run('p1', 'tt0133093', '{"id":"tt0133093","title":"Matrix"}', '2026-01-01T00:00:00Z')
  db.exec("UPDATE progress SET imdb = 'tt0133093' WHERE file_id = 1")
  db.close()
  var exported = join(f.dir, 'new.sql'), restored = join(f.dir, 'restored.sqlite')
  exportDatabase(f.output, exported)
  assert.ok(readFileSync(exported, 'utf8').includes('INSERT INTO title_favorites'))
  // App-only rollback SQL is applied to an already migrated schema.
  var complete = join(f.dir, 'complete.sql')
  var schema = f.schema + ['0005_catalog_sync.sql', '0006_torrents.sql', '0007_title_favorites.sql', '0008_progress_imdb.sql', '0009_progress_settings.sql'].map(function (file) { return readFileSync(new URL('./migrations/' + file, import.meta.url), 'utf8') }).join('\n')
  writeFileSync(complete, schema + '\n' + readFileSync(exported, 'utf8'))
  await importDatabase(complete, restored)
  db = new DatabaseSync(restored)
  assert.deepEqual({ ...db.prepare('SELECT * FROM title_favorites').get() }, { profile_id: 'p1', imdb: 'tt0133093', item_json: '{"id":"tt0133093","title":"Matrix"}', created_at: '2026-01-01T00:00:00Z' })
  assert.deepEqual(db.prepare('SELECT imdb FROM progress ORDER BY file_id').all().map(function (row) { return row.imdb }), ['tt0133093', null])
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  db.close()
})
