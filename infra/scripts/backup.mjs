import { backup, DatabaseSync } from 'node:sqlite'
import { chmodSync, linkSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// A fresh destination makes restoration safe: stop the API and move its old database aside first.
export async function snapshot(source, destination) {
  if (!statSync(source).isFile()) throw new Error('El origen no es un archivo')
  var directory = mkdtempSync(join(dirname(destination), '.tv-center-backup-'))
  var temporary = join(directory, 'snapshot.sqlite'), db
  try {
    db = new DatabaseSync(source, { readOnly: true })
    await backup(db, temporary)
    db.close()
    db = null
    db = new DatabaseSync(temporary, { readOnly: true })
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').all().length) {
      throw new Error('La copia no supera la comprobación de integridad')
    }
    db.close()
    db = null
    chmodSync(temporary, 0o600)
    linkSync(temporary, destination)
  } finally {
    if (db) db.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  var [source, destination, extra] = process.argv.slice(2)
  if (!source || !destination || extra) {
    console.error('Uso: node backup.mjs origen.sqlite destino-nuevo.sqlite')
    process.exitCode = 1
  } else {
    snapshot(source, destination).then(function () {
      console.log('Copia verificada: ' + destination)
    }).catch(function (error) {
      console.error('No se pudo crear la copia: ' + error.message)
      process.exitCode = 1
    })
  }
}
