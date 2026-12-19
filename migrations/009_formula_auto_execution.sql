-- Migration 009: Formula Builder Automatic Execution Engine & Auditing
-- Adds client scope, effective date ranges, formula versions, and monthly calculation audit fields

-- 1. Extend salary_component_definitions
ALTER TABLE salary_component_definitions ADD COLUMN client_scope TEXT DEFAULT 'all';
ALTER TABLE salary_component_definitions ADD COLUMN effective_from TEXT;
ALTER TABLE salary_component_definitions ADD COLUMN effective_to TEXT;
ALTER TABLE salary_component_definitions ADD COLUMN formula_version INTEGER DEFAULT 1;

-- 2. Extend salary_component_formula_versions
ALTER TABLE salary_component_formula_versions ADD COLUMN client_scope TEXT DEFAULT 'all';
ALTER TABLE salary_component_formula_versions ADD COLUMN effective_from TEXT;
ALTER TABLE salary_component_formula_versions ADD COLUMN effective_to TEXT;

-- 3. Extend monthly_earnings_records with auto-execution and override tracking
ALTER TABLE monthly_earnings_records ADD COLUMN formula_versions_json TEXT;
ALTER TABLE monthly_earnings_records ADD COLUMN calculation_details_json TEXT;
ALTER TABLE monthly_earnings_records ADD COLUMN is_bonus_overridden INTEGER DEFAULT 0;
ALTER TABLE monthly_earnings_records ADD COLUMN is_incentive_overridden INTEGER DEFAULT 0;
ALTER TABLE monthly_earnings_records ADD COLUMN is_attendance_bonus_overridden INTEGER DEFAULT 0;

-- 4. Set baseline effective dates and client scope for existing components
UPDATE salary_component_definitions
SET client_scope = 'all',
    effective_from = '2026-01-01',
    formula_version = 1
WHERE formula_version IS NULL OR formula_version = 0;

UPDATE salary_component_formula_versions
SET client_scope = 'all',
    effective_from = '2026-01-01'
WHERE client_scope IS NULL;
