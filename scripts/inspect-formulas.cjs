const { createClient } = require('@libsql/client');
const path = require('path');

async function main() {
  const db = createClient({ url: 'file:' + path.resolve(__dirname, '../data/gowtham_erp.sqlite') });
  const compRes = await db.execute(`
    SELECT code, name, input_method, formula_text 
    FROM salary_component_definitions 
    WHERE code IN ('rate_per_day', 'incentive_rate_per_hour', 'basic', 'da', 'el_wages', 'incentive', 'other_allowance')
  `);
  console.log('Component definitions:');
  console.log(compRes.rows);

  const verRes = await db.execute(`
    SELECT component_code, version, formula_text, is_active 
    FROM salary_component_formula_versions
    WHERE component_code IN ('rate_per_day', 'incentive_rate_per_hour', 'basic', 'da', 'el_wages', 'incentive', 'other_allowance')
  `);
  console.log('Formula versions:');
  console.log(verRes.rows);
}

main().catch(console.error);
