-- CinePulze initial schema.
-- IDs are UUID text. Timestamps are ISO-8601 UTC text. Arrays are JSON text.

CREATE TABLE movies (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  alternate_titles TEXT NOT NULL DEFAULT '[]',
  languages TEXT NOT NULL DEFAULT '[]',
  release_date TEXT,
  certificate TEXT,
  runtime_minutes INTEGER,
  genres TEXT NOT NULL DEFAULT '[]',
  synopsis TEXT,
  director TEXT,
  cast_members TEXT NOT NULL DEFAULT '[]',
  producer TEXT,
  music_director TEXT,
  production_house TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'unpublished')),
  display_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX idx_movies_status ON movies (status, deleted_at);

CREATE TABLE ratings (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  score REAL NOT NULL,
  scale REAL NOT NULL,
  vote_count INTEGER,
  url TEXT,
  as_of_date TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_ratings_movie ON ratings (movie_id);

CREATE TABLE videos (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('trailer', 'teaser', 'song', 'other')),
  label TEXT NOT NULL,
  youtube_id TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_videos_movie ON videos (movie_id);

CREATE TABLE watch_options (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('theatre_tickets', 'ott')),
  platform TEXT NOT NULL,
  url TEXT NOT NULL,
  available_from TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_watch_movie ON watch_options (movie_id);

CREATE TABLE images (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('hero', 'banner', 'poster', 'gallery')),
  key_original TEXT NOT NULL,
  key_watermarked TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_images_movie ON images (movie_id);

CREATE TABLE field_sources (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  value TEXT,
  source_url TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('excel', 'research', 'manual')),
  approved_by TEXT NOT NULL,
  approved_at TEXT NOT NULL
);
CREATE INDEX idx_field_sources_movie ON field_sources (movie_id, field);

CREATE TABLE placements (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('promoted', 'featured_hero')),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (end_at > start_at)
);
CREATE INDEX idx_placements_window ON placements (type, start_at, end_at);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_log (created_at);

-- Full-text search, maintained by application code (src/lib/search.ts).
CREATE VIRTUAL TABLE movies_fts USING fts5 (
  movie_id UNINDEXED,
  title,
  alternate_titles,
  people,
  genres,
  languages,
  synopsis,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE titles_trgm USING fts5 (
  movie_id UNINDEXED,
  titles,
  tokenize = 'trigram'
);
