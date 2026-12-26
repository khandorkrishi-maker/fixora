-- FIXORA Phase 1: Auth Hardening & Profile Fields
-- Migration 002: account_status on users, course & semester on student_profiles

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS account_status VARCHAR(20) NOT NULL DEFAULT 'active'
  CHECK (account_status IN ('active', 'suspended', 'disabled'));

CREATE INDEX IF NOT EXISTS idx_users_account_status ON users(account_status);

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS course VARCHAR(80),
  ADD COLUMN IF NOT EXISTS semester VARCHAR(40);

UPDATE student_profiles
SET
  course = COALESCE(course, NULLIF(TRIM(SPLIT_PART(department, '-', 1)), ''), department),
  semester = COALESCE(semester, NULLIF(TRIM(SPLIT_PART(department, '-', 2)), ''), 'Sem 1')
WHERE course IS NULL OR semester IS NULL;
