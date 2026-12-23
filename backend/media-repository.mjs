var columns = 'id, title, original_title AS originalTitle, type, year, rating, votes, title_es AS titleEs, overview, genres, poster, backdrop'

export function mediaRepository(db) {
  return {
    // Without `page.size`: the 250 most-voted (installed clients); with it: one page by TMDB popularity (NULLs last).
    async list(filters, page) {
      var where = [], values = []
      if (filters.name) {
        where.push('(instr(lower(title), lower(?)) > 0 OR instr(lower(original_title), lower(?)) > 0 OR instr(lower(title_es), lower(?)) > 0)')
        values.push(filters.name, filters.name, filters.name)
      }
      if (filters.type) { where.push('type = ?'); values.push(filters.type) }
      if (filters.rating !== undefined) { where.push('rating >= ?'); values.push(filters.rating) }
      if (filters.year !== undefined) { where.push('year = ?'); values.push(filters.year) }
      if (page) values.push(page.size, page.offset)
      var result = await db.prepare('SELECT ' + columns + ' FROM media' + (where.length ? ' WHERE ' + where.join(' AND ') : '') +
        (page ? ' ORDER BY popularity DESC, votes DESC, id LIMIT ? OFFSET ?' : ' ORDER BY votes DESC, id LIMIT 250')).bind(...values).all()
      return result.results
    },
    async featured(type, page) {
      var result = await db.prepare('SELECT ' + columns + ' FROM media WHERE featured_rank IS NOT NULL' + (type ? ' AND type = ?' : '') +
        ' ORDER BY featured_rank, type LIMIT ? OFFSET ?').bind(...(type ? [type] : []), page.size, page.offset).all()
      return result.results
    },
    async get(id) {
      return db.prepare('SELECT ' + columns + ', release_date AS releaseDate, extra, omdb_at AS omdbAt FROM media WHERE id = ?').bind(id).first()
    },
    // Counts one call; null when the day's cap is reached (the upsert's WHERE skips the update).
    async takeQuota(provider, day, cap) {
      return db.prepare('INSERT INTO quota (provider, day, used) VALUES (?, ?, 1) ON CONFLICT(provider, day) DO UPDATE SET used = used + 1 WHERE used < ? RETURNING used')
        .bind(provider, day, cap).first()
    },
    async stopQuota(provider, day, cap) {
      await db.prepare('INSERT INTO quota (provider, day, used) VALUES (?, ?, ?) ON CONFLICT(provider, day) DO UPDATE SET used = excluded.used').bind(provider, day, cap).run()
    },
    async usedQuota(provider, day) {
      var row = await db.prepare('SELECT used FROM quota WHERE provider = ? AND day = ?').bind(provider, day).first()
      return row ? row.used : 0
    },
    async addQuota(provider, day, amount) {
      await db.prepare('INSERT INTO quota (provider, day, used) VALUES (?, ?, ?) ON CONFLICT(provider, day) DO UPDATE SET used = used + excluded.used').bind(provider, day, amount).run()
    },
    // Torrents of a title with a finished track probe (torrent-probe.mjs); seeds are the last known count.
    async probes(imdb) {
      var result = await db.prepare("SELECT t.hash, t.name, t.size, t.seeds, p.audio, p.subs FROM torrents t JOIN torrent_probe p USING (hash) WHERE t.imdb = ? AND p.status = 'ok'").bind(imdb).all()
      return result.results
    },
    async saveOmdb(id, omdb, at) {
      await db.prepare("UPDATE media SET omdb_at = ?, extra = json_set(coalesce(extra, '{}'), '$.omdb', json(?)) WHERE id = ?").bind(at, JSON.stringify(omdb), id).run()
    }
  }
}
