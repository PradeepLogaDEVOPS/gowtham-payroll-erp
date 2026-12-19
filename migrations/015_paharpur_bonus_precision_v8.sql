-- Migration 015: Paharpur September 2026 Statutory Bonus (8.33%) Precision v8
-- Preserves all historical formula versions (v1-v7) and scopes v8 strictly to Paharpur.
-- Matches original Paysheet formula (=Y4*8.33% without per-employee integer rounding).

INSERT OR IGNORE INTO salary_component_formula_versions (
  id,
  component_code,
  version,
  formula_name,
  formula_text,
  formula_definition_json,
  change_reason,
  created_by,
  created_at,
  client_scope,
  effective_from,
  effective_to
) VALUES (
  'fver_statutory_bonus_v8_paharpur_202609',
  'statutory_bonus',
  8,
  'Statutory Annual Bonus (8.33%) - Unrounded Employee Precision',
  'wage_base * (percentage_rate / 100)',
  '{"formulaName":"Statutory Annual Bonus (8.33%) - Unrounded Employee Precision","formulaText":"wage_base * (percentage_rate / 100)","variables":["wage_base","percentage_rate"],"bonusConfig":{"percentageRate":8.33,"wageBase":"earned_basic_da","eligibilityConditions":[{"id":"c1","field":"payable_days","operator":">=","value":1}],"roundingRule":"none","allowOverride":true}}',
  'Match original Paharpur Sep 2026 Paysheet (=earned_basic_da*8.33% unrounded per employee, rounded at aggregate)',
  'system',
  '2026-11-27T14:30:00.000Z',
  'comp_1795676712883_t7la6',
  '2026-09-01',
  NULL
);
