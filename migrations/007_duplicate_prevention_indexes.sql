-- Migration 007: Duplicate Prevention Constraints & Indexes
-- Adds unique indexes to prevent duplicate salary structures and payroll runs

-- 1. Ensure columns exist on salary_structures for legacy tables
ALTER TABLE salary_structures ADD COLUMN effective_from_date TEXT;
ALTER TABLE salary_structures ADD COLUMN is_active INTEGER DEFAULT 1;
UPDATE salary_structures SET effective_from_date = effective_from WHERE effective_from_date IS NULL;
UPDATE salary_structures SET is_active = CASE WHEN status = 'active' THEN 1 ELSE 0 END WHERE is_active IS NULL;

-- 2. Salary Structures Unique Indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_salary_structures_employee_period 
ON salary_structures(employee_id, effective_from_date) 
WHERE is_active = 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_salary_structures_employee_eff_from
ON salary_structures(employee_id, effective_from) 
WHERE status = 'active';

-- 3. Payroll Runs & Details Unique Indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_runs_period 
ON payroll_runs(client_id, payroll_period, status) 
WHERE status NOT IN ('cancelled');

CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_employee_details_unique
ON payroll_employee_details(payroll_run_id, employee_id);
