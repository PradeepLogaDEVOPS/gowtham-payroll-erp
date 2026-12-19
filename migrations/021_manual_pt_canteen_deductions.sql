-- Migration 021: Add manual employee-wise PT, Canteen, Service Charge, and Employer Uniform columns
-- Supports all 9 manual deduction/contribution fields in payroll_manual_deductions while keeping PF & ESI automatic via central statutory config.

ALTER TABLE payroll_manual_deductions ADD COLUMN pt_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payroll_manual_deductions ADD COLUMN canteen_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payroll_manual_deductions ADD COLUMN service_charge_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payroll_manual_deductions ADD COLUMN empr_uniform_paise INTEGER NOT NULL DEFAULT 0;
