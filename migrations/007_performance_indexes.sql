-- FIXORA: Performance Indexes
-- Migration 007: Targeted indexes for complaint filtering, staff/location joins, and sessions

CREATE INDEX IF NOT EXISTS idx_complaints_student_created
  ON complaints(student_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_complaints_status
  ON complaints(status);

CREATE INDEX IF NOT EXISTS idx_complaints_priority
  ON complaints(priority);

CREATE INDEX IF NOT EXISTS idx_complaints_assigned_to
  ON complaints(assigned_to);

CREATE INDEX IF NOT EXISTS idx_complaints_resolved_by_staff
  ON complaints(resolved_by_staff_id)
  WHERE resolved_by_staff_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_user_id
  ON sessions(user_id);
