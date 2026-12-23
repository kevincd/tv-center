import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'

export function migrate(sqlite) {
  var tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map(function (row) { return row.name })
  if (tables.length && !tables.includes('local_migrations')) throw new Error('Existing database has no local migration ledger; import into a fresh database')
  sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)')
  var directory = new URL('./migrations/', import.meta.url)
  for (var name of readdirSync(directory).filter(function (name) { return /^\d+_.*\.sql$/.test(name) }).sort()) {
    if (sqlite.prepare('SELECT name FROM local_migrations WHERE name = ?').get(name)) continue
    sqlite.exec('BEGIN IMMEDIATE')
    try {
      sqlite.exec(readFileSync(new URL(name, directory), 'utf8'))
      sqlite.prepare('INSERT INTO local_migrations VALUES (?)').run(name)
      sqlite.exec('COMMIT')
    } catch (error) { sqlite.exec('ROLLBACK'); throw error }
  }
}

export function openDatabase(path) {
  var sqlite = new DatabaseSync(path, { timeout: 5000 })
  var executions = new WeakMap()
  try {
    sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL')
    migrate(sqlite)
  } catch (error) { sqlite.close(); throw error }
  return {
    sqlite: sqlite,
    DB: {
      prepare(sql) {
        var statement = sqlite.prepare(sql), args = []
        var prepared = {
          bind(...values) { args = values; return this },
          async all() { return { results: statement.all(...args) } },
          async first() { return statement.get(...args) || null },
          async run() { return statement.run(...args) }
        }
        executions.set(prepared, function () { return statement.run(...args) })
        return prepared
      },
      async batch(statements) {
        sqlite.exec('BEGIN IMMEDIATE')
        try {
          var results = statements.map(function (statement) { return executions.get(statement)() })
          sqlite.exec('COMMIT')
          return results
        } catch (error) { sqlite.exec('ROLLBACK'); throw error }
      }
    },
    close() { sqlite.close() }
  }
}
