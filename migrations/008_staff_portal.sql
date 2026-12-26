-- FIXORA: Dedicated Staff Portal
-- Migration 008: staff role, self-registration fields, approval workflow, claiming, resolution evidence

-- 1. Allow 'staff' role in users and notifications
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('student', 'admin', 'staff'));

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_recipient_role_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_recipient_role_check CHECK (recipient_role IN ('student', 'admin', 'staff'));

-- 2. Sequence for unique Staff IDs (FIX-STAFF-0001, ...)
CREATE SEQUENCE IF NOT EXISTS staff_code_seq START WITH 1 INCREMENT BY 1;

-- 3. Extend existing maintenance_staff table
ALTER TABLE maintenance_staff
  ADD COLUMN IF NOT EXISTS user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS staff_code VARCHAR(32) UNIQUE,
  ADD COLUMN IF NOT EXISTS email VARCHAR(255),
  ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(30) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS photo_data TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'approved' CHECK (
    approval_status IN ('pending', 'approved', 'rejected')
  ),
  ADD COLUMN IF NOT EXISTS approved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

-- Backfill staff_code for existing maintenance_staff rows
UPDATE maintenance_staff
SET staff_code = 'FIX-STAFF-' || LPAD(nextval('staff_code_seq')::text, 4, '0')
WHERE staff_code IS NULL;

-- 4. Extend complaints for atomic claiming and staff resolution evidence
ALTER TABLE complaints
  ADD COLUMN IF NOT EXISTS claimed_by_staff_id INTEGER REFERENCES maintenance_staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS resolution_remark TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS resolution_photo_data TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_maintenance_staff_approval ON maintenance_staff(approval_status);
CREATE INDEX IF NOT EXISTS idx_maintenance_staff_user_id ON maintenance_staff(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_complaints_claimed_by_staff ON complaints(claimed_by_staff_id) WHERE claimed_by_staff_id IS NOT NULL;
