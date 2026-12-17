export function mediaRepository(db) {
  return {
    async list(filters) {
      var where = [], values = []
      if (filters.name) {
        where.push('(instr(lower(title), lower(?)) > 0 OR instr(lower(original_title), lower(?)) > 0)')
        values.push(filters.name, filters.name)
      }
      if (filters.type) { where.push('type = ?'); values.push(filters.type) }
      if (filters.rating !== undefined) { where.push('rating >= ?'); values.push(filters.rating) }
      if (filters.year !== undefined) { where.push('year = ?'); values.push(filters.year) }
      var result = await db.prepare('SELECT id, title, original_title AS originalTitle, type, year, rating, votes FROM media' +
        (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY votes DESC, id LIMIT 250').bind(...values).all()
      return result.results
    },
    async get(id) {
      return db.prepare('SELECT id, title, original_title AS originalTitle, type, year, rating, votes FROM media WHERE id = ?').bind(id).first()
    }
  }
}
