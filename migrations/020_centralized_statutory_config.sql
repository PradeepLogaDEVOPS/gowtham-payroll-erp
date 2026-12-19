-- Migration 020: Centralized Effective-Dated Statutory Configuration & Lookup Indexes
-- Safely extends existing payroll_configurations (0 rows in live DB) and adds indexes on payroll_company_configs.
-- Preserves all existing columns and backward compatibility.

ALTER TABLE payroll_configurations ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE payroll_configurations ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE payroll_configurations ADD COLUMN emp_pf_base TEXT NOT NULL DEFAULT 'earned_basic_da';
ALTER TABLE payroll_configurations ADD COLUMN empr_epf_percent REAL NOT NULL DEFAULT 3.67;
ALTER TABLE payroll_configurations ADD COLUMN empr_eps_percent REAL NOT NULL DEFAULT 8.33;
ALTER TABLE payroll_configurations ADD COLUMN empr_eps_cap_paise INTEGER NOT NULL DEFAULT 1500000;
ALTER TABLE payroll_configurations ADD COLUMN empr_edli_percent REAL NOT NULL DEFAULT 0.5;
ALTER TABLE payroll_configurations ADD COLUMN empr_admin_percent REAL NOT NULL DEFAULT 0.5;
ALTER TABLE payroll_configurations ADD COLUMN emp_esi_base TEXT NOT NULL DEFAULT 'total_earnings';
ALTER TABLE payroll_configurations ADD COLUMN reason TEXT;
ALTER TABLE payroll_configurations ADD COLUMN created_by TEXT;
ALTER TABLE payroll_configurations ADD COLUMN updated_by TEXT;

CREATE INDEX IF NOT EXISTS idx_payroll_configurations_active_dates
  ON payroll_configurations(status, is_active, effective_from DESC, effective_to);

CREATE INDEX IF NOT EXISTS idx_pcc_client_active_dates
  ON payroll_company_configs(client_id, is_active, effective_from DESC, effective_to);
