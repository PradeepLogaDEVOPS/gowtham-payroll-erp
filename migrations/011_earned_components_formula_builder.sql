-- Migration 011: Formula-Based Automatic Calculation for Four Salary Components
-- 1. Earned Basic
-- 2. Earned DA
-- 3. Earned EL Wages
-- 4. Incentive Earnings

-- Update salary_component_definitions to Formula Based for all 4 components
UPDATE salary_component_definitions
SET
  name = 'Earned Basic',
  input_method = 'formula',
  is_overridable = 0,
  formula_text = 'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)',
  formula_definition_json = '{"formulaName":"Earned Basic Formula","formulaText":"ROUND((actual_basic / scheduled_working_days) * payable_days, 0)","description":"Paharpur source formula: (Actual Basic / Scheduled Working Days) * Pay Days","variables":["actual_basic","scheduled_working_days","payable_days"],"roundingRule":"nearest","clientScope":"all","effectiveFrom":"2026-01-01"}',
  formula_version = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE code = 'basic';

UPDATE salary_component_definitions
SET
  name = 'Earned DA (Dearness Allowance)',
  input_method = 'formula',
  is_overridable = 0,
  formula_text = 'ROUND((actual_da / scheduled_working_days) * payable_days, 0)',
  formula_definition_json = '{"formulaName":"Earned DA Formula","formulaText":"ROUND((actual_da / scheduled_working_days) * payable_days, 0)","description":"Paharpur source formula: (Actual DA / Scheduled Working Days) * Pay Days","variables":["actual_da","scheduled_working_days","payable_days"],"roundingRule":"nearest","clientScope":"all","effectiveFrom":"2026-01-01"}',
  formula_version = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE code = 'da';

UPDATE salary_component_definitions
SET
  name = 'Earned EL Wages',
  input_method = 'formula',
  is_overridable = 0,
  formula_text = 'ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)',
  formula_definition_json = '{"formulaName":"Earned EL Wages Formula","formulaText":"ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)","description":"Paharpur source formula: (Actual EL Wages / Scheduled Working Days) * Pay Days","variables":["actual_el_wages","scheduled_working_days","payable_days"],"roundingRule":"nearest","clientScope":"all","effectiveFrom":"2026-01-01"}',
  formula_version = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE code = 'el_wages';

UPDATE salary_component_definitions
SET
  name = 'Incentive Earnings',
  input_method = 'formula',
  is_overridable = 0,
  formula_text = 'ROUND(incentive_rate_per_hour * incentive_hours, 0)',
  formula_definition_json = '{"formulaName":"Incentive Earnings Formula","formulaText":"ROUND(incentive_rate_per_hour * incentive_hours, 0)","description":"Paharpur source formula: Incentive Rate Per Hour * Total Incentive Hours","variables":["incentive_rate_per_hour","incentive_hours"],"roundingRule":"nearest","clientScope":"all","effectiveFrom":"2026-01-01"}',
  formula_version = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE code = 'incentive';

-- Insert initial version records in salary_component_formula_versions if not exists
INSERT OR IGNORE INTO salary_component_formula_versions (
  id, component_code, version, formula_name, formula_text, formula_definition_json,
  client_scope, effective_from, effective_to, change_reason, created_by, created_at
) VALUES
(
  'fver_basic_v1', 'basic', 1, 'Earned Basic Formula',
  'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)',
  '{"formulaName":"Earned Basic Formula","formulaText":"ROUND((actual_basic / scheduled_working_days) * payable_days, 0)","description":"Paharpur source formula: (Actual Basic / Scheduled Working Days) * Pay Days","variables":["actual_basic","scheduled_working_days","payable_days"],"roundingRule":"nearest","clientScope":"all","effectiveFrom":"2026-01-01"}',
  'all', '2026-01-01', NULL, 'Paharpur verified source formula configuration', 'admin', CURRENT_TIMESTAMP
),
(
  'fver_da_v1', 'da', 1, 'Earned DA Formula',
  'ROUND((actual_da / scheduled_working_days) * payable_days, 0)',
  '{"formulaName":"Earned DA Formula","formulaText":"ROUND((actual_da / scheduled_working_days) * payable_days, 0)","description":"Paharpur source formula: (Actual DA / Scheduled Working Days) * Pay Days","variables":["actual_da","scheduled_working_days","payable_days"],"roundingRule":"nearest","clientScope":"all","effectiveFrom":"2026-01-01"}',
  'all', '2026-01-01', NULL, 'Paharpur verified source formula configuration', 'admin', CURRENT_TIMESTAMP
),
(
  'fver_el_wages_v1', 'el_wages', 1, 'Earned EL Wages Formula',
  'ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)',
  '{"formulaName":"Earned EL Wages Formula","formulaText":"ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)","description":"Paharpur source formula: (Actual EL Wages / Scheduled Working Days) * Pay Days","variables":["actual_el_wages","scheduled_working_days","payable_days"],"roundingRule":"nearest","clientScope":"all","effectiveFrom":"2026-01-01"}',
  'all', '2026-01-01', NULL, 'Paharpur verified source formula configuration', 'admin', CURRENT_TIMESTAMP
),
(
  'fver_incentive_v2_1795300000000', 'incentive', 2, 'Incentive Earnings Formula',
  'ROUND(incentive_rate_per_hour * incentive_hours, 0)',
  '{"formulaName":"Incentive Earnings Formula","formulaText":"ROUND(incentive_rate_per_hour * incentive_hours, 0)","description":"Paharpur source formula: Incentive Rate Per Hour * Total Incentive Hours","variables":["incentive_rate_per_hour","incentive_hours"],"roundingRule":"nearest","clientScope":"all","effectiveFrom":"2026-01-01"}',
  'all', '2026-01-01', NULL, 'Paharpur verified source formula configuration', 'admin', CURRENT_TIMESTAMP
);
