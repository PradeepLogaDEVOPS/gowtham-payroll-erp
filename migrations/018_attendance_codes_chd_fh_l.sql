-- Migration 018: Expand attendance status CHECK constraints to include L, FH, and CHD
-- Preserves all existing codes (including UNMARKED and H for historical compatibility),
-- all rows, primary keys, unique constraints, foreign keys, and all 6 daily_attendance indexes.
-- PRAGMA foreign_keys is configured outside any transaction so SQLite honors it.

PRAGMA foreign_keys = OFF;

-- 1. Rebuild daily_attendance
CREATE TABLE IF NOT EXISTS daily_attendance_new (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('UNMARKED', 'P', 'A', 'HD', 'WO', 'PL', 'SL', 'CL', 'L', 'H', 'LWP', 'PH', 'NH', 'FH', 'CHD', 'CO')),
    in_time TEXT,
    out_time TEXT,
    is_next_day INTEGER NOT NULL DEFAULT 0,
    working_hours REAL NOT NULL DEFAULT 0.0,
    ot_hours REAL NOT NULL DEFAULT 0.0,
    remarks TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    break_minutes INTEGER DEFAULT 0,
    shift TEXT,
    regular_hours REAL DEFAULT 0.0,
    approved_ot_hours REAL DEFAULT 0.0,
    UNIQUE(employee_id, date)
);

INSERT INTO daily_attendance_new (
    id, employee_id, client_id, date, status, in_time, out_time, is_next_day,
    working_hours, ot_hours, remarks, created_at, updated_at,
    break_minutes, shift, regular_hours, approved_ot_hours
)
SELECT
    id, employee_id, client_id, date, status, in_time, out_time, is_next_day,
    working_hours, ot_hours, remarks, created_at, updated_at,
    break_minutes, shift, regular_hours, approved_ot_hours
FROM daily_attendance;

DROP TABLE daily_attendance;

ALTER TABLE daily_attendance_new RENAME TO daily_attendance;

CREATE INDEX IF NOT EXISTS idx_att_client_date_status ON daily_attendance(client_id, date, status);
CREATE INDEX IF NOT EXISTS idx_att_date_client ON daily_attendance(client_id, date);
CREATE INDEX IF NOT EXISTS idx_att_date_status ON daily_attendance(date, status);
CREATE INDEX IF NOT EXISTS idx_att_date_working_hours ON daily_attendance(date, working_hours, ot_hours);
CREATE INDEX IF NOT EXISTS idx_att_emp_date ON daily_attendance(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_att_emp_date_status ON daily_attendance(employee_id, date, status);

-- 2. Rebuild company_attendance_code_mappings
CREATE TABLE IF NOT EXISTS company_attendance_code_mappings_new (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE CASCADE,
    source_code TEXT NOT NULL,
    target_code TEXT NOT NULL CHECK(target_code IN ('UNMARKED', 'P', 'A', 'HD', 'WO', 'PL', 'SL', 'CL', 'L', 'H', 'LWP', 'PH', 'NH', 'FH', 'CHD', 'CO')),
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(client_id, source_code)
);

INSERT INTO company_attendance_code_mappings_new (
    id, client_id, source_code, target_code, description, is_active, created_at, updated_at
)
SELECT
    id, client_id, source_code, target_code, description, is_active, created_at, updated_at
FROM company_attendance_code_mappings;

DROP TABLE company_attendance_code_mappings;

ALTER TABLE company_attendance_code_mappings_new RENAME TO company_attendance_code_mappings;

PRAGMA foreign_keys = ON;
