-- FIXORA: Safe soft-deletion support for campus_locations with historical complaints
ALTER TABLE campus_locations
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_campus_locations_deleted_at ON campus_locations(deleted_at);
