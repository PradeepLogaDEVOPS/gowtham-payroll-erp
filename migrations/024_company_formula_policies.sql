-- Migration 024: Company-Wise Payroll Formula Policies & Visual Rules Storage
-- Extends salary_component_formula_versions for active/inactive lifecycle,
-- visual rule metadata persistence, and fast company-scoped lookups.

ALTER TABLE salary_component_formula_versions ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE salary_component_formula_versions ADD COLUMN rule_mode TEXT DEFAULT 'advanced';
ALTER TABLE salary_component_formula_versions ADD COLUMN visual_rules_json TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_scfv_scope_active
ON salary_component_formula_versions(component_code, client_scope, is_active, effective_from, effective_to);
