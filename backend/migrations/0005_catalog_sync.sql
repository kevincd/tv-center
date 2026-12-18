ALTER TABLE media ADD COLUMN tmdb_id INTEGER;
ALTER TABLE media ADD COLUMN title_es TEXT;
ALTER TABLE media ADD COLUMN overview TEXT;
ALTER TABLE media ADD COLUMN poster TEXT;
ALTER TABLE media ADD COLUMN backdrop TEXT;
ALTER TABLE media ADD COLUMN genres TEXT;
ALTER TABLE media ADD COLUMN popularity REAL;
ALTER TABLE media ADD COLUMN release_date TEXT;
ALTER TABLE media ADD COLUMN featured_rank INTEGER;
ALTER TABLE media ADD COLUMN extra TEXT;
ALTER TABLE media ADD COLUMN omdb_at TEXT;
ALTER TABLE media ADD COLUMN wikidata_at TEXT;
ALTER TABLE media ADD COLUMN updated_at TEXT;
CREATE INDEX media_popularity ON media(popularity DESC);
CREATE INDEX media_featured ON media(featured_rank);
CREATE INDEX media_tmdb ON media(tmdb_id);
CREATE TABLE sync_state (
  job TEXT PRIMARY KEY,
  cursor TEXT,
  last_success TEXT,
  last_error TEXT
);
CREATE TABLE quota (
  provider TEXT NOT NULL,
  day TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, day)
);
