-- Torrents found by torrent-probe.mjs and what their video really contains (TorrServer /ffp).
-- An infohash's content never changes: a finished probe is kept forever. Seeds are volatile (seeds_at).
CREATE TABLE torrents (
  hash TEXT PRIMARY KEY CHECK (length(hash) = 40),
  imdb TEXT,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('movie', 'series')),
  seeds INTEGER NOT NULL,
  seeds_at TEXT NOT NULL,
  first_seen TEXT NOT NULL
);
CREATE INDEX torrents_imdb ON torrents(imdb);
CREATE INDEX torrents_seeds ON torrents(seeds DESC);

-- status: ok (tracks read; languages may still be null/'und'), no_video, no_peers/error (retried after next_try).
-- files: [{id,path,length}]; audio: [{lang,title,codec}]; subs: [{lang,title,forced}] (embedded only).
CREATE TABLE torrent_probe (
  hash TEXT PRIMARY KEY REFERENCES torrents(hash) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('ok', 'no_video', 'no_peers', 'error')),
  file TEXT,
  files TEXT,
  audio TEXT,
  subs TEXT,
  probed_at TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  next_try TEXT
);
CREATE INDEX torrent_probe_retry ON torrent_probe(status, next_try);
