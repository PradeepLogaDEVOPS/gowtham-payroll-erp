-- Migration 010: Register Rate Per Day and Incentive Rate Per Hour in Salary Components Catalog
-- Establishes calculation reference components with Paharpur verified formulas

INSERT OR IGNORE INTO salary_component_definitions (
    id, code, name, category, input_method, is_overridable, description, sort_order, is_active,
    created_at, updated_at, formula_text, formula_definition_json, client_scope, effective_from, formula_version
) VALUES 
(
    'comp_rate_per_day',
    'rate_per_day',
    'Rate Per Day (₹)',
    'earning',
    'formula',
    0,
    'Calculation reference input: Contractual daily wage rate derived from Total Actual Gross / Scheduled Working Days.',
    10,
    1,
    '2026-11-24T18:00:00.000Z',
    '2026-11-24T18:00:00.000Z',
    'ROUND(total_actual / scheduled_working_days, 0)',
    '{"formulaName":"Rate Per Day Formula","formulaText":"ROUND(total_actual / scheduled_working_days, 0)","description":"Total Actual Gross divided by Scheduled Working Days rounded to nearest rupee","variables":["total_actual","scheduled_working_days"],"roundingRule":"nearest"}',
    'all',
    '2026-01-01',
    1
),
(
    'comp_incentive_rate_per_hour',
    'incentive_rate_per_hour',
    'Incentive Rate Per Hour (₹)',
    'earning',
    'formula',
    0,
    'Calculation reference input: Contractual hourly incentive rate derived from (Actual Basic + Actual DA) / Scheduled Working Days / 8.',
    11,
    1,
    '2026-11-24T18:00:00.000Z',
    '2026-11-24T18:00:00.000Z',
    'ROUND(basic_plus_da / scheduled_working_days / 8, 0)',
    '{"formulaName":"Incentive Rate Per Hour Formula","formulaText":"ROUND(basic_plus_da / scheduled_working_days / 8, 0)","description":"(Actual Basic + Actual DA) divided by Scheduled Working Days divided by 8 hours rounded to nearest rupee","variables":["basic_plus_da","scheduled_working_days"],"roundingRule":"nearest"}',
    'all',
    '2026-01-01',
    1
);

INSERT OR IGNORE INTO salary_component_formula_versions (
    id, component_code, version, formula_name, formula_text, formula_definition_json, change_reason, created_by, created_at, client_scope, effective_from
) VALUES 
(
    'fver_rate_per_day_v1',
    'rate_per_day',
    1,
    'Rate Per Day Formula',
    'ROUND(total_actual / scheduled_working_days, 0)',
    '{"formulaName":"Rate Per Day Formula","formulaText":"ROUND(total_actual / scheduled_working_days, 0)","description":"Total Actual Gross divided by Scheduled Working Days rounded to nearest rupee","variables":["total_actual","scheduled_working_days"],"roundingRule":"nearest"}',
    'Initial baseline formula: Total Actual / Scheduled Working Days',
    'system',
    '2026-11-24T18:00:00.000Z',
    'all',
    '2026-01-01'
),
(
    'fver_incentive_rate_per_hour_v1',
    'incentive_rate_per_hour',
    1,
    'Incentive Rate Per Hour Formula',
    'ROUND(basic_plus_da / scheduled_working_days / 8, 0)',
    '{"formulaName":"Incentive Rate Per Hour Formula","formulaText":"ROUND(basic_plus_da / scheduled_working_days / 8, 0)","description":"(Actual Basic + Actual DA) divided by Scheduled Working Days divided by 8 hours rounded to nearest rupee","variables":["basic_plus_da","scheduled_working_days"],"roundingRule":"nearest"}',
    'Initial baseline formula: (Actual Basic + Actual DA) / Scheduled Working Days / 8',
    'system',
    '2026-11-24T18:00:00.000Z',
    'all',
    '2026-01-01'
);
