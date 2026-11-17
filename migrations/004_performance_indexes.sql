-- Migration 004: Enterprise Performance Optimization Indexes
-- Optimizes query performance for 3,000+ employees and multi-company payroll & attendance workflows

-- 1. Daily Attendance Indexes (Composite coverage for date, client, status)
CREATE INDEX IF NOT EXISTS idx_att_date_status ON daily_attendance(date, status);
CREATE INDEX IF NOT EXISTS idx_att_client_date_status ON daily_attendance(client_id, date, status);
CREATE INDEX IF NOT EXISTS idx_att_emp_date_status ON daily_attendance(employee_id, date, status);
CREATE INDEX IF NOT EXISTS idx_att_date_working_hours ON daily_attendance(date, working_hours, ot_hours);

-- 2. Employees Master Indexes (Composite coverage for client company filtering and status)
CREATE INDEX IF NOT EXISTS idx_employees_client_status ON employees(current_client_id, status);
CREATE INDEX IF NOT EXISTS idx_employees_status_name ON employees(status, name);
CREATE INDEX IF NOT EXISTS idx_employees_department ON employees(department);
CREATE INDEX IF NOT EXISTS idx_employees_designation ON employees(designation);

-- 3. Attendance Corrections Indexes
CREATE INDEX IF NOT EXISTS idx_corrections_emp_date ON attendance_corrections(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_corrections_changed_at ON attendance_corrections(changed_at);

-- 4. Payroll Runs & Details Indexes
CREATE INDEX IF NOT EXISTS idx_payroll_runs_period_client_status ON payroll_runs(payroll_period, client_id, status);
CREATE INDEX IF NOT EXISTS idx_payroll_details_run_emp ON payroll_employee_details(payroll_run_id, employee_id);

-- 5. Client Companies Indexes
CREATE INDEX IF NOT EXISTS idx_client_companies_status_name ON client_companies(status, name);
