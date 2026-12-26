-- FIXORA Phase 2: Complaints & Status History in PostgreSQL
-- Migration 003: complaints and complaint_status_history

CREATE TABLE IF NOT EXISTS complaints (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(80) NOT NULL,
  priority VARCHAR(20) NOT NULL CHECK (priority IN ('Low', 'Medium', 'High')),
  location VARCHAR(200) NOT NULL,
  title VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Resolved')),
  assigned_to VARCHAR(100) NOT NULL DEFAULT 'Unassigned',
  admin_remark TEXT NOT NULL DEFAULT '',
  photo_data TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

SELECT setval(
  pg_get_serial_sequence('complaints', 'id'),
  GREATEST(COALESCE((SELECT MAX(id) FROM complaints), 1000), 1000)
);

CREATE TABLE IF NOT EXISTS complaint_status_history (
  id SERIAL PRIMARY KEY,
  complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL CHECK (status IN ('Submitted', 'Pending', 'In Progress', 'Resolved')),
  assigned_to VARCHAR(100) NOT NULL DEFAULT 'Unassigned',
  remark TEXT NOT NULL DEFAULT '',
  changed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_complaints_student_id ON complaints(student_id);
CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status);
CREATE INDEX IF NOT EXISTS idx_complaints_created_at ON complaints(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaint_history_complaint_id ON complaint_status_history(complaint_id, changed_at ASC);
