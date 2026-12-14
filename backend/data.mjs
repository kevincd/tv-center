// Only this module knows D1 and the storage schema.
export function repository(db) {
  return {
    async profiles(household) {
      var result = await db.prepare('SELECT id, name FROM profiles WHERE household_key = ? ORDER BY created_at, id').bind(household).all()
      return result.results
    },
    async createProfile(household, name) {
      var id = crypto.randomUUID()
      await db.prepare('INSERT INTO profiles (id, household_key, name) VALUES (?, ?, ?) ON CONFLICT (household_key, name) DO NOTHING').bind(id, household, name).run()
      return db.prepare('SELECT id, name FROM profiles WHERE household_key = ? AND name = ?').bind(household, name).first()
    },
    async profile(household, id) {
      return db.prepare('SELECT id, name FROM profiles WHERE household_key = ? AND id = ?').bind(household, id).first()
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
    }
  }
}
