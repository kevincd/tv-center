// Only this module knows D1 and the storage schema.
export function repository(db) {
  return {
    async profiles() {
      var result = await db.prepare('SELECT id, name FROM profiles ORDER BY created_at, id').all()
      return result.results
    },
    async createProfile(name) {
      var id = crypto.randomUUID()
      // Retain the legacy column so existing profile IDs and lists need no migration.
      await db.prepare("INSERT INTO profiles (id, household_key, name) SELECT ?, 'shared', ? WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE name = ?) ON CONFLICT (household_key, name) DO NOTHING").bind(id, name, name).run()
      return db.prepare('SELECT id, name FROM profiles WHERE name = ? ORDER BY created_at, id LIMIT 1').bind(name).first()
    },
    async profile(id) {
      return db.prepare('SELECT id, name FROM profiles WHERE id = ?').bind(id).first()
    },
    async lists(profile) {
      var result = await db.prepare('SELECT list, item_json, created_at FROM list_items WHERE profile_id = ? ORDER BY created_at DESC, item_id').bind(profile).all()
      var lists = { favorites: [], downloaded: [], wishlist: [] }
      result.results.forEach(function (row) { lists[row.list].push(Object.assign(JSON.parse(row.item_json), { savedAt: row.created_at })) })
      return lists
    },
    async save(profile, list, item) {
      await db.prepare('INSERT INTO list_items (profile_id, list, item_id, item_json) VALUES (?, ?, ?, ?) ON CONFLICT (profile_id, list, item_id) DO UPDATE SET item_json = excluded.item_json').bind(profile, list, item.id, JSON.stringify(item)).run()
    },
    async titles(profile) {
      var result = await db.prepare('SELECT item_json, created_at FROM title_favorites WHERE profile_id = ? ORDER BY created_at DESC, imdb').bind(profile).all()
      return result.results.map(function (row) { return Object.assign(JSON.parse(row.item_json), { savedAt: row.created_at }) })
    },
    async saveTitle(profile, item) {
      var row = await db.prepare('INSERT INTO title_favorites (profile_id, imdb, item_json) VALUES (?, ?, ?) ON CONFLICT (profile_id, imdb) DO UPDATE SET item_json = excluded.item_json RETURNING item_json, created_at').bind(profile, item.id, JSON.stringify(item)).first()
      return Object.assign(JSON.parse(row.item_json), { savedAt: row.created_at })
    },
    async removeTitle(profile, imdb) {
      await db.batch([
        db.prepare("DELETE FROM list_items WHERE profile_id = ? AND list = 'favorites' AND CASE WHEN json_valid(item_json) THEN json_extract(item_json, '$.imdb') END = ?").bind(profile, imdb),
        db.prepare('DELETE FROM title_favorites WHERE profile_id = ? AND imdb = ?').bind(profile, imdb)
      ])
    },
    async remove(profile, list, id) {
      await db.prepare('DELETE FROM list_items WHERE profile_id = ? AND list = ? AND item_id = ?').bind(profile, list, id).run()
    },
    async progress(profile) {
      var result = await db.prepare('SELECT item_id, file_id, path, position, duration, finished, updated_at, imdb, settings_json FROM progress WHERE profile_id = ? ORDER BY updated_at DESC, item_id, file_id').bind(profile).all()
      return result.results.map(function (row) {
        return { id: row.item_id, file: row.file_id, path: row.path, position: row.position, duration: row.duration, finished: !!row.finished, updatedAt: row.updated_at, imdb: row.imdb, settings: row.settings_json ? JSON.parse(row.settings_json) : null }
      })
    },
    async saveProgress(profile, id, file, entry) {
      await db.prepare("INSERT INTO progress (profile_id, item_id, file_id, path, position, duration, finished, imdb, settings_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (profile_id, item_id, file_id) DO UPDATE SET path = excluded.path, position = excluded.position, duration = excluded.duration, finished = excluded.finished, imdb = coalesce(excluded.imdb, progress.imdb), settings_json = coalesce(excluded.settings_json, progress.settings_json), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')").bind(profile, id, file, entry.path, entry.position, entry.duration, entry.finished ? 1 : 0, entry.imdb, entry.settings && JSON.stringify(entry.settings)).run()
    },
    async removeProgress(profile, id, file) {
      await db.prepare('DELETE FROM progress WHERE profile_id = ? AND item_id = ? AND file_id = ?').bind(profile, id, file).run()
    },
    async sources() {
      var result = await db.prepare('SELECT id, config_json FROM sources ORDER BY created_at, id').all()
      return result.results.map(function (row) { return Object.assign({ id: row.id }, JSON.parse(row.config_json)) })
    },
    // Returns null when the name is already taken.
    async createSource(source) {
      var id = crypto.randomUUID()
      await db.prepare('INSERT INTO sources (id, name, config_json) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING').bind(id, source.name, JSON.stringify(source)).run()
      var row = await db.prepare('SELECT id FROM sources WHERE id = ?').bind(id).first()
      return row ? Object.assign({ id: id }, source) : null
    },
    async removeSource(id) {
      await db.prepare('DELETE FROM sources WHERE id = ?').bind(id).run()
    }
  }
}
