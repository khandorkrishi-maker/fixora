-- FIXORA Phase 3: Maintenance Staff Rewards & Points Ledger
-- Migration 004: maintenance_staff, complaint resolver link, staff_points_ledger

CREATE TABLE IF NOT EXISTS maintenance_staff (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  team VARCHAR(100) NOT NULL,
  employee_id VARCHAR(60) UNIQUE,
  contact_details VARCHAR(200) NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE complaints
  ADD COLUMN IF NOT EXISTS resolved_by_staff_id INTEGER REFERENCES maintenance_staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS staff_points_ledger (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES maintenance_staff(id) ON DELETE CASCADE,
  complaint_id INTEGER REFERENCES complaints(id) ON DELETE SET NULL,
  complaint_ref_id INTEGER NOT NULL,
  points INTEGER NOT NULL,
  transaction_type VARCHAR(40) NOT NULL CHECK (
    transaction_type IN (
      'Complaint Resolved',
      'Complaint Reopened',
      'Complaint Deleted',
      'Administrative Correction'
    )
  ),
  reason TEXT NOT NULL,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_maintenance_staff_team ON maintenance_staff(team);
CREATE INDEX IF NOT EXISTS idx_maintenance_staff_active ON maintenance_staff(is_active);
CREATE INDEX IF NOT EXISTS idx_complaints_resolved_by ON complaints(resolved_by_staff_id);
CREATE INDEX IF NOT EXISTS idx_staff_ledger_staff_id ON staff_points_ledger(staff_id);
CREATE INDEX IF NOT EXISTS idx_staff_ledger_complaint_id ON staff_points_ledger(complaint_id);
CREATE INDEX IF NOT EXISTS idx_staff_ledger_created_at ON staff_points_ledger(created_at DESC);
