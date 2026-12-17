import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { snapshot } from './backup.mjs'

test('live WAL snapshot restores committed rows and refuses overwriting a database', async function (t) {
  var dir = mkdtempSync(join(tmpdir(), 'tv-backup-'))
  t.after(function () { rmSync(dir, { recursive: true, force: true }) })
  var source = join(dir, 'live.sqlite'), copy = join(dir, 'copy.sqlite'), restored = join(dir, 'restored.sqlite')
  var db = new DatabaseSync(source)
  t.after(function () { db.close() })
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE items (id INTEGER PRIMARY KEY, title TEXT); INSERT INTO items VALUES (1, \'Saved\')')
  await snapshot(source, copy)
  db.exec("INSERT INTO items VALUES (2, 'Later')")
  await assert.rejects(snapshot(source, copy), { code: 'EEXIST' })
  await snapshot(copy, restored)
  var reopened = new DatabaseSync(restored)
  assert.deepEqual(reopened.prepare('SELECT title FROM items').all().map(function (row) { return row.title }), ['Saved'])
  reopened.close()
  assert.equal(statSync(copy).mode & 0o777, 0o600)
  await assert.rejects(snapshot(join(dir, 'missing.sqlite'), join(dir, 'bad.sqlite')), { code: 'ENOENT' })
  assert.equal(existsSync(join(dir, 'missing.sqlite')), false)
  assert.equal(existsSync(join(dir, 'bad.sqlite')), false)
})

test('foreign key corruption does not publish an invalid snapshot', async function (t) {
  var dir = mkdtempSync(join(tmpdir(), 'tv-backup-invalid-'))
  t.after(function () { rmSync(dir, { recursive: true, force: true }) })
  var source = join(dir, 'source.sqlite'), destination = join(dir, 'bad.sqlite')
  var db = new DatabaseSync(source)
  db.exec('PRAGMA foreign_keys=OFF; CREATE TABLE parent (id INTEGER PRIMARY KEY); CREATE TABLE child (parent_id REFERENCES parent(id)); INSERT INTO child VALUES (1)')
  db.close()
  await assert.rejects(snapshot(source, destination), /integridad/)
  assert.equal(existsSync(destination), false)
})
