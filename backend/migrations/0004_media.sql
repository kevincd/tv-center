CREATE TABLE media (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  original_title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('movie', 'series')),
  year INTEGER,
  rating REAL NOT NULL,
  votes INTEGER NOT NULL
);
CREATE INDEX media_votes ON media(votes DESC, id);
CREATE INDEX media_type_votes ON media(type, votes DESC, id);
