const { createClient } = require('@libsql/client');
const path = require('path');

async function main() {
  const dbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const client = createClient({ url: `file:${dbPath}` });

  console.log('Connecting to SQLite database:', dbPath);

  // 1. Update salary_component_definitions for other_allowance
  const formulaText = 'ROUND((actual_other_allowance / scheduled_working_days) * payable_days, 0)';
  const formulaDef = {
    formulaName: 'Earned Other Allowance Formula',
    formulaText,
    description: 'Paharpur source formula: (Actual Other Allowance / Scheduled Working Days) * Pay Days',
    variables: ['actual_other_allowance', 'scheduled_working_days', 'payable_days'],
    roundingRule: 'nearest',
    clientScope: 'all',
    effectiveFrom: '2026-01-01',
  };

  await client.execute({
    sql: `UPDATE salary_component_definitions 
          SET input_method = 'formula',
              name = 'Earned Other Allowance',
              formula_text = ?,
              formula_definition_json = ?,
              formula_version = 1,
              is_overridable = 1,
              updated_at = datetime('now')
          WHERE code = 'other_allowance' OR id = 'cmp_def_other_allowance'`,
    args: [formulaText, JSON.stringify(formulaDef)],
  });

  console.log('✓ Updated salary_component_definitions for other_allowance');

  // 2. Insert or update salary_component_formula_versions
  await client.execute({
    sql: `INSERT INTO salary_component_formula_versions (
            id, component_code, version, formula_name, formula_text, formula_definition_json,
            change_reason, created_by, created_at, client_scope, effective_from, effective_to
          ) VALUES (
            'fver_other_allowance_v1',
            'other_allowance',
            1,
            'Earned Other Allowance Formula',
            ?,
            ?,
            'Converted from manual input to verified formula: (Actual Other Allowance / Scheduled Working Days) * Pay Days',
            'admin',
            datetime('now'),
            'all',
            '2026-01-01',
            NULL
          ) ON CONFLICT(id) DO UPDATE SET
            formula_text = excluded.formula_text,
            formula_definition_json = excluded.formula_definition_json`,
    args: [formulaText, JSON.stringify(formulaDef)],
  });

  console.log('✓ Updated salary_component_formula_versions for other_allowance');

  const check = await client.execute("SELECT code, name, input_method, formula_text FROM salary_component_definitions WHERE code = 'other_allowance'");
  console.log('Current configuration:', check.rows[0]);
}

main().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
