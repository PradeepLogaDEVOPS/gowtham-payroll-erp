-- Migration 012: Month-Wise Attendance Mapping Linkage
-- Stores per-(client_id, employee_id, period) mapping & confirmation state
-- without duplicating daily_attendance rows.

CREATE TABLE IF NOT EXISTS monthly_attendance_mappings (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    salary_structure_id TEXT REFERENCES salary_structures(id) ON DELETE SET NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    period TEXT NOT NULL,
    import_batch_id TEXT REFERENCES attendance_import_batches(id) ON DELETE SET NULL,
    source_employee_id TEXT,
    mapping_status TEXT NOT NULL DEFAULT 'Matched' CHECK(mapping_status IN ('Not Imported', 'Matched', 'Confirmed', 'Warning', 'Unmatched')),
    confirmed_by TEXT,
    confirmed_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(client_id, employee_id, period)
);

CREATE INDEX IF NOT EXISTS idx_monthly_att_map_client_period
ON monthly_attendance_mappings(client_id, period);

CREATE INDEX IF NOT EXISTS idx_monthly_att_map_emp_year
ON monthly_attendance_mappings(employee_id, year);
