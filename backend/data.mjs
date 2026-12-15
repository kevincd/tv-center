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
      var result = await db.prepare('SELECT list, item_json FROM list_items WHERE profile_id = ? ORDER BY created_at DESC, item_id').bind(profile).all()
      var lists = { favorites: [], downloaded: [], wishlist: [] }
      result.results.forEach(function (row) { lists[row.list].push(JSON.parse(row.item_json)) })
      return lists
    },
    async save(profile, list, item) {
      await db.prepare('INSERT INTO list_items (profile_id, list, item_id, item_json) VALUES (?, ?, ?, ?) ON CONFLICT (profile_id, list, item_id) DO UPDATE SET item_json = excluded.item_json').bind(profile, list, item.id, JSON.stringify(item)).run()
    },
    async remove(profile, list, id) {
      await db.prepare('DELETE FROM list_items WHERE profile_id = ? AND list = ? AND item_id = ?').bind(profile, list, id).run()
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
