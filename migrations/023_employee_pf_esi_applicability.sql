-- Migration 023: Employee-wise PF & ESI Applicability with Company Defaults
-- Additive, backward-compatible nullable columns:
--   NULL on client_companies = Not Configured
--   NULL on employees        = Inherit Company Default
--   1 = Yes, 0 = No

ALTER TABLE client_companies ADD COLUMN default_pf_applicable INTEGER DEFAULT NULL CHECK(default_pf_applicable IN (0, 1) OR default_pf_applicable IS NULL);
ALTER TABLE client_companies ADD COLUMN default_esi_applicable INTEGER DEFAULT NULL CHECK(default_esi_applicable IN (0, 1) OR default_esi_applicable IS NULL);

ALTER TABLE employees ADD COLUMN pf_applicable INTEGER DEFAULT NULL CHECK(pf_applicable IN (0, 1) OR pf_applicable IS NULL);
ALTER TABLE employees ADD COLUMN esi_applicable INTEGER DEFAULT NULL CHECK(esi_applicable IN (0, 1) OR esi_applicable IS NULL);

CREATE INDEX IF NOT EXISTS idx_employees_client_applicability
  ON employees(current_client_id, pf_applicable, esi_applicable);
