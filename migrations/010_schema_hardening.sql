-- FIXORA: Schema Hardening, Constraint Integrity & Index Cleanup
-- Migration 010:
--   1. Drop redundant/duplicate indexes
--   2. Add case-insensitive & partial unique indexes to prevent race-condition duplicates
--   3. Enforce NOT NULL on student_profiles.course and student_profiles.semester
--   4. Add CHECK constraints matching application constants (complaints, staff, notifications)
--   5. Add missing partial queue index and submission_source index
--   6. Add updated_at trigger function across mutable core tables

-- 1. Drop redundant / duplicate indexes
DROP INDEX IF EXISTS idx_complaints_student_id;        -- covered by idx_complaints_student_created (leading column)
DROP INDEX IF EXISTS idx_complaints_resolved_by;       -- overlapped by partial idx_complaints_resolved_by_staff
DROP INDEX IF EXISTS idx_maintenance_staff_user_id;    -- redundant with UNIQUE constraint on maintenance_staff(user_id)

-- 2. Case-insensitive and partial unique indexes
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
  ON users (LOWER(email));

CREATE UNIQUE INDEX IF NOT EXISTS uq_maintenance_staff_email_lower
  ON maintenance_staff (LOWER(email))
  WHERE email IS NOT NULL AND email <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_maintenance_staff_name_team_lower
  ON maintenance_staff (LOWER(full_name), LOWER(team));

CREATE UNIQUE INDEX IF NOT EXISTS uq_campus_locations_name_building_active
  ON campus_locations (LOWER(name), LOWER(building))
  WHERE deleted_at IS NULL;

-- 3. Backfill defensively and enforce NOT NULL on student_profiles.course & semester
UPDATE student_profiles
SET
  course = COALESCE(NULLIF(TRIM(course), ''), NULLIF(TRIM(SPLIT_PART(department, '-', 1)), ''), department),
  semester = COALESCE(NULLIF(TRIM(semester), ''), NULLIF(TRIM(SPLIT_PART(department, '-', 2)), ''), 'Sem 1')
WHERE course IS NULL OR TRIM(course) = '' OR semester IS NULL OR TRIM(semester) = '';

ALTER TABLE student_profiles
  ALTER COLUMN course SET NOT NULL,
  ALTER COLUMN semester SET NOT NULL;

-- 4. Domain CHECK constraints matching src/utils/constants.js & src/routes/notifications.js
ALTER TABLE complaints DROP CONSTRAINT IF EXISTS complaints_category_check;
ALTER TABLE complaints ADD CONSTRAINT complaints_category_check CHECK (
  category IN (
    'Electrical (Fans / Lights)',
    'Projector / Smart Board',
    'Cleanliness & Washrooms',
    'Water Leakage / Plumbing',
    'Furniture (Desks / Benches)',
    'Wi-Fi / Network',
    'Drinking Water',
    'Other Maintenance'
  )
);

ALTER TABLE complaints DROP CONSTRAINT IF EXISTS complaints_assigned_to_check;
ALTER TABLE complaints ADD CONSTRAINT complaints_assigned_to_check CHECK (
  assigned_to IN (
    'Unassigned',
    'Electrical Team',
    'Plumbing Staff',
    'IT & Network Support',
    'Housekeeping Team',
    'Carpentry & Furniture',
    'General Maintenance'
  )
);

ALTER TABLE maintenance_staff DROP CONSTRAINT IF EXISTS maintenance_staff_team_check;
ALTER TABLE maintenance_staff ADD CONSTRAINT maintenance_staff_team_check CHECK (
  team IN (
    'Electrical Team',
    'Plumbing Staff',
    'IT & Network Support',
    'Housekeeping Team',
    'Carpentry & Furniture',
    'General Maintenance'
  )
);

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (
  type IN (
    'complaint_submitted',
    'status_updated',
    'admin_remark',
    'team_assigned',
    'resolver_assigned',
    'new_complaint',
    'new_qr_complaint',
    'general'
  )
);

-- 5. Missing indexes for staff available queue and QR analytics
CREATE INDEX IF NOT EXISTS idx_complaints_available_queue
  ON complaints (priority, created_at DESC, id DESC)
  WHERE status = 'Pending'
    AND claimed_by_staff_id IS NULL
    AND resolved_by_staff_id IS NULL
    AND assigned_to = 'Unassigned';

CREATE INDEX IF NOT EXISTS idx_complaints_submission_source
  ON complaints (submission_source);

-- 6. Automatic updated_at maintenance trigger
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_student_profiles_updated_at ON student_profiles;
CREATE TRIGGER trg_student_profiles_updated_at
  BEFORE UPDATE ON student_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_admin_profiles_updated_at ON admin_profiles;
CREATE TRIGGER trg_admin_profiles_updated_at
  BEFORE UPDATE ON admin_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_complaints_updated_at ON complaints;
CREATE TRIGGER trg_complaints_updated_at
  BEFORE UPDATE ON complaints
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_maintenance_staff_updated_at ON maintenance_staff;
CREATE TRIGGER trg_maintenance_staff_updated_at
  BEFORE UPDATE ON maintenance_staff
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_campus_locations_updated_at ON campus_locations;
CREATE TRIGGER trg_campus_locations_updated_at
  BEFORE UPDATE ON campus_locations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
