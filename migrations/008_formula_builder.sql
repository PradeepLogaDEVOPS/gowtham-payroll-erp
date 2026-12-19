-- Migration 008: Formula Builder & Component Formula Versioning
-- Adds formula columns to salary_component_definitions and creates formula version history table

-- 1. Add formula columns to salary_component_definitions if not already present
ALTER TABLE salary_component_definitions ADD COLUMN formula_text TEXT;
ALTER TABLE salary_component_definitions ADD COLUMN formula_definition_json TEXT;

-- 2. Create formula version history table
CREATE TABLE IF NOT EXISTS salary_component_formula_versions (
    id TEXT PRIMARY KEY,
    component_code TEXT NOT NULL,
    version INTEGER NOT NULL,
    formula_name TEXT,
    formula_text TEXT NOT NULL,
    formula_definition_json TEXT NOT NULL,
    change_reason TEXT,
    created_by TEXT NOT NULL DEFAULT 'system',
    created_at TEXT NOT NULL,
    FOREIGN KEY(component_code) REFERENCES salary_component_definitions(code)
);

CREATE INDEX IF NOT EXISTS idx_component_formula_versions_code 
ON salary_component_formula_versions(component_code, version DESC);

-- 3. Seed default formula for statutory_bonus (Bonus 8.33%)
UPDATE salary_component_definitions 
SET formula_text = 'ROUND(wage_base * (percentage_rate / 100), 0)',
    formula_definition_json = '{"formulaName":"Statutory Bonus (8.33%)","formulaText":"ROUND(wage_base * (percentage_rate / 100), 0)","description":"Statutory minimum annual bonus provision allocated at 8.33% of eligible wage base (Earned Basic + DA)","variables":["wage_base","percentage_rate"],"bonusConfig":{"percentageRate":8.33,"wageBase":"earned_basic_da","eligibilityConditions":[{"id":"cond_1","field":"payable_days","operator":">=","value":1}],"roundingRule":"nearest","allowOverride":true}}'
WHERE code = 'statutory_bonus';

-- 4. Seed default formula for incentive
UPDATE salary_component_definitions 
SET formula_text = 'ot_hours * incentive_rate',
    formula_definition_json = '{"formulaName":"Incentive Hourly Rate","formulaText":"ot_hours * incentive_rate","description":"Operational incentive calculated from eligible overtime/incentive hours multiplied by the hourly rate","variables":["ot_hours","incentive_rate"],"rateMultiplier":100,"roundingRule":"nearest"}'
WHERE code = 'incentive';

-- 5. Seed default formula for attendance_bonus
UPDATE salary_component_definitions 
SET formula_text = 'IF(payable_days >= working_days AND working_days > 0, 500, 0)',
    formula_definition_json = '{"formulaName":"Full Attendance Bonus","formulaText":"IF(payable_days >= working_days AND working_days > 0, 500, 0)","description":"Fixed incentive bonus for employees achieving 100% attendance without unexcused absences","variables":["payable_days","working_days"],"roundingRule":"nearest"}'
WHERE code = 'attendance_bonus';

-- 6. Insert initial version records into history
INSERT OR IGNORE INTO salary_component_formula_versions (
    id, component_code, version, formula_name, formula_text, formula_definition_json, change_reason, created_by, created_at
) VALUES 
('fver_statutory_bonus_v1', 'statutory_bonus', 1, 'Statutory Bonus (8.33%)', 'ROUND(wage_base * (percentage_rate / 100), 0)', '{"formulaName":"Statutory Bonus (8.33%)","formulaText":"ROUND(wage_base * (percentage_rate / 100), 0)","description":"Statutory minimum annual bonus provision allocated at 8.33% of eligible wage base (Earned Basic + DA)","variables":["wage_base","percentage_rate"],"bonusConfig":{"percentageRate":8.33,"wageBase":"earned_basic_da","eligibilityConditions":[{"id":"cond_1","field":"payable_days","operator":">=","value":1}],"roundingRule":"nearest","allowOverride":true}}', 'Initial baseline formula configuration', 'system', '2026-11-20T20:30:00.000Z'),
('fver_incentive_v1', 'incentive', 1, 'Incentive Hourly Rate', 'ot_hours * incentive_rate', '{"formulaName":"Incentive Hourly Rate","formulaText":"ot_hours * incentive_rate","description":"Operational incentive calculated from eligible overtime/incentive hours multiplied by the hourly rate","variables":["ot_hours","incentive_rate"],"rateMultiplier":100,"roundingRule":"nearest"}', 'Initial baseline formula configuration', 'system', '2026-11-20T20:30:00.000Z'),
('fver_attendance_bonus_v1', 'attendance_bonus', 1, 'Full Attendance Bonus', 'IF(payable_days >= working_days AND working_days > 0, 500, 0)', '{"formulaName":"Full Attendance Bonus","formulaText":"IF(payable_days >= working_days AND working_days > 0, 500, 0)","description":"Fixed incentive bonus for employees achieving 100% attendance without unexcused absences","variables":["payable_days","working_days"],"roundingRule":"nearest"}', 'Initial baseline formula configuration', 'system', '2026-11-20T20:30:00.000Z');
