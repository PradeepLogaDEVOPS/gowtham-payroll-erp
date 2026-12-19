-- Migration 019: Add manually configurable Payroll Salary Divisor per company and payroll month
-- Keeps total_calendar_days, weekly_off_days, and scheduled_working_days unchanged.
ALTER TABLE company_work_calendar_configs ADD COLUMN payroll_salary_divisor REAL DEFAULT NULL;
