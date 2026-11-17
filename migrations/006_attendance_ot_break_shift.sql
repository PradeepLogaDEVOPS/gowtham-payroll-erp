-- Migration 006: Add break_minutes, shift, regular_hours, approved_ot_hours to daily_attendance
-- Supports working hours computation, break subtraction, and OT calculation separation

-- SQLite will ignore if columns already added or fail safely
-- In SQLite, we add columns if not present
ALTER TABLE daily_attendance ADD COLUMN break_minutes INTEGER DEFAULT 0;
ALTER TABLE daily_attendance ADD COLUMN shift TEXT;
ALTER TABLE daily_attendance ADD COLUMN regular_hours REAL DEFAULT 0.0;
ALTER TABLE daily_attendance ADD COLUMN approved_ot_hours REAL DEFAULT 0.0;
