-- FIXORA Phase 4: Campus Locations & QR Code Management
-- Migration 005: campus_locations and complaint QR linkage

CREATE TABLE IF NOT EXISTS campus_locations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  building VARCHAR(120) NOT NULL,
  floor VARCHAR(60) NOT NULL,
  area_type VARCHAR(60) NOT NULL CHECK (
    area_type IN (
      'Classroom',
      'Computer Laboratory',
      'Science Laboratory',
      'Library',
      'Washroom',
      'Staff Room',
      'Office',
      'Corridor',
      'Other'
    )
  ),
  description TEXT NOT NULL DEFAULT '',
  qr_token_hash VARCHAR(64) NOT NULL UNIQUE,
  qr_token_enc TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE complaints
  ADD COLUMN IF NOT EXISTS location_id INTEGER REFERENCES campus_locations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submission_source VARCHAR(20) NOT NULL DEFAULT 'Manual' CHECK (
    submission_source IN ('Manual', 'QR')
  );

CREATE INDEX IF NOT EXISTS idx_campus_locations_area_type ON campus_locations(area_type);
CREATE INDEX IF NOT EXISTS idx_campus_locations_building ON campus_locations(building);
CREATE INDEX IF NOT EXISTS idx_campus_locations_active ON campus_locations(is_active);
CREATE INDEX IF NOT EXISTS idx_complaints_location_id ON complaints(location_id);
