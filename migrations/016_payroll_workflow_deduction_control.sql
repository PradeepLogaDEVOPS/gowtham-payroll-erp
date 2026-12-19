-- Migration 016: Payroll Workflow State Control, Explicit Deduction Confirmation & Canteen Override
-- NOTE: Do NOT apply to live database without explicit approval.

ALTER TABLE payroll_manual_deductions ADD COLUMN is_confirmed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payroll_manual_deductions ADD COLUMN confirmed_by TEXT;
ALTER TABLE payroll_manual_deductions ADD COLUMN confirmed_at TEXT;
ALTER TABLE payroll_manual_deductions ADD COLUMN canteen_override_paise INTEGER;
ALTER TABLE payroll_manual_deductions ADD COLUMN canteen_override_reason TEXT;
ALTER TABLE payroll_manual_deductions ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';

ALTER TABLE payroll_runs ADD COLUMN submitted_by TEXT;
ALTER TABLE payroll_runs ADD COLUMN submitted_at TEXT;
ALTER TABLE payroll_runs ADD COLUMN approved_by TEXT;
ALTER TABLE payroll_runs ADD COLUMN approved_at TEXT;
ALTER TABLE payroll_runs ADD COLUMN rejected_by TEXT;
ALTER TABLE payroll_runs ADD COLUMN rejected_at TEXT;
ALTER TABLE payroll_runs ADD COLUMN rejection_reason TEXT;
ALTER TABLE payroll_runs ADD COLUMN validation_summary_json TEXT;

CREATE INDEX IF NOT EXISTS idx_payroll_manual_ded_confirmed
ON payroll_manual_deductions(client_id, period, is_confirmed);
