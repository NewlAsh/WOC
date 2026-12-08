CREATE TABLE IF NOT EXISTS members (
  id            SERIAL PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS items (
  id         SERIAL PRIMARY KEY,
  week       SMALLINT NOT NULL CHECK (week BETWEEN 0 AND 3),
  kind       TEXT NOT NULL CHECK (kind IN ('topic', 'problem', 'resource')),
  title      TEXT NOT NULL,
  url        TEXT,
  created_by INT REFERENCES members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'topic' AND url IS NULL) OR (kind <> 'topic' AND url IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS items_week_idx ON items (week, kind, id);
