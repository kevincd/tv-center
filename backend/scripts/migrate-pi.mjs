import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync, mkdtempSync, rmSync, linkSync, chmodSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

var tables = ['profiles', 'sources', 'media', 'list_items', 'progress', 'title_favorites']

function check(db) {
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').all().length) {
    throw new Error('Database integrity check failed')
  }
}

function columns(db, table) {
  var info = db.prepare('PRAGMA table_info(' + table + ')').all()
  if (!info.length) throw new Error('Missing table: ' + table)
  return info.map(function (column) { return column.name })
}

function rows(db, table, names) {
  var keys = db.prepare('PRAGMA table_info(' + table + ')').all().filter(function (column) { return column.pk }).sort(function (a, b) { return a.pk - b.pk })
  return db.prepare('SELECT ' + (names ? names.join(',') : '*') + ' FROM ' + table + ' ORDER BY ' + keys.map(function (column) { return column.name }).join(',')).all()
}

export async function importDatabase(input, output) {
  var directory = mkdtempSync(join(dirname(resolve(output)), '.tv-center-import-'))
  var source = new DatabaseSync(':memory:'), target
  try {
    // Only execute trusted Wrangler exports: SQL input can execute arbitrary SQLite statements.
    source.exec(readFileSync(input, 'utf8'))
    check(source)
    var { openDatabase } = await import('../sqlite.mjs')
    var candidate = join(directory, 'tv-center.sqlite')
    target = openDatabase(candidate)
    target.sqlite.exec('BEGIN IMMEDIATE')
    for (var table of tables) {
      if (table === 'title_favorites' && !source.prepare("SELECT name FROM sqlite_master WHERE name = 'title_favorites'").get()) continue
      // An older additive schema (e.g. D1 before 0005) has a prefix of the current columns; new ones stay NULL.
      var names = columns(source, table)
      if (JSON.stringify(names) !== JSON.stringify(columns(target.sqlite, table).slice(0, names.length))) throw new Error('Schema mismatch: ' + table)
      var insert = target.sqlite.prepare('INSERT INTO ' + table + ' (' + names.join(',') + ') VALUES (' + names.map(function () { return '?' }).join(',') + ')')
      for (var row of rows(source, table)) insert.run(...names.map(function (name) { return row[name] }))
      if (JSON.stringify(rows(source, table)) !== JSON.stringify(rows(target.sqlite, table, names))) throw new Error('Content mismatch: ' + table)
    }
    check(target.sqlite)
    target.sqlite.exec('COMMIT')
    target.close()
    target = null
    chmodSync(candidate, 0o600)
    // A hard link publishes the completed file atomically and refuses an existing destination.
    linkSync(candidate, output)
  } finally {
    if (target) { try { target.sqlite.exec('ROLLBACK') } catch (_) {} target.close() }
    source.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

function literal(value) {
  if (value === null) return 'NULL'
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string') return "'" + value.replaceAll("'", "''") + "'"
  throw new Error('Unsupported SQL value')
}

export function exportDatabase(input, output) {
  var db = new DatabaseSync(input, { readOnly: true })
  try {
    db.exec('BEGIN')
    check(db)
    // D1 executes SQL files in its own transaction; explicit BEGIN/COMMIT are not portable.
    var sql = ['PRAGMA defer_foreign_keys = ON;']
    var present = tables.filter(function (table) { return table !== 'title_favorites' || db.prepare("SELECT name FROM sqlite_master WHERE name = 'title_favorites'").get() })
    for (var table of [...present].reverse()) sql.push('DELETE FROM ' + table + ';')
    for (var table of present) {
      var names = columns(db, table)
      for (var row of rows(db, table)) {
        sql.push('INSERT INTO ' + table + ' (' + names.join(',') + ') VALUES (' + names.map(function (name) { return literal(row[name]) }).join(',') + ');')
      }
    }
    writeFileSync(output, sql.join('\n') + '\n', { flag: 'wx', mode: 0o600 })
    db.exec('COMMIT')
  } finally { db.close() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  var [command, input, output] = process.argv.slice(2)
  try {
    if (!input || !output || !['import', 'export'].includes(command)) throw new Error('Usage: node scripts/migrate-pi.mjs import <trusted-d1.sql> <new.sqlite> | export <offline.sqlite> <new.sql>')
    if (command === 'import') await importDatabase(input, output)
    else exportDatabase(input, output)
    console.log('Verified ' + command + ': ' + output)
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
