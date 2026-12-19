-- Created automatically on first boot; here for reference and manual inspection.

CREATE TABLE IF NOT EXISTS app_users (
  email           TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'user',
  assigned_cities JSONB NOT NULL DEFAULT '[]'::jsonb,
  created         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS record_rev_seq;

-- Records are JSONB so a new spreadsheet column never needs a migration.
-- `rev` comes from the sequence and only ever increases, which is what makes
-- delta sync work: a client asks for rows above the highest rev it has seen.
CREATE TABLE IF NOT EXISTS records (
  id         BIGINT PRIMARY KEY,
  data       JSONB NOT NULL,
  city       TEXT,          -- normalised uppercase, for per-user scoping
  rev        BIGINT NOT NULL,
  deleted    BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

CREATE INDEX IF NOT EXISTS records_rev_idx  ON records (rev);
CREATE INDEX IF NOT EXISTS records_city_idx ON records (city);

-- Handy queries
-- SELECT count(*) FROM records WHERE deleted = false;
-- SELECT city, count(*) FROM records WHERE deleted=false GROUP BY city ORDER BY 2 DESC;
-- SELECT id, data->>'Lastname', data->>'conflict_note' FROM records
--   WHERE data->>'conflict_note' <> '' AND deleted = false;
