import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data', 'gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function main() {
  console.log('=== ALL TABLES ===');
  const tablesRes = await client.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
  const tables = tablesRes.rows.map(r => r.name);
  console.log(tables);

  console.log('\n=== SALARY COMPONENTS ===');
  try {
    const compRes = await client.execute('SELECT id, name, code, type, is_taxable, calculation_type, is_active, metadata FROM salary_components');
    console.log(JSON.stringify(compRes.rows, null, 2));
  } catch (e) {
    console.log('Error reading salary_components:', e.message);
  }

  console.log('\n=== RELEVANT TABLE SCHEMAS ===');
  for (const name of tables) {
    if (name.includes('salar') || name.includes('earn') || name.includes('attend')) {
      console.log(`\n--- ${name} schema ---`);
      const cols = await client.execute(`PRAGMA table_info(${name})`);
      console.log(cols.rows.map(c => `${c.name} (${c.type})`).join(', '));
    }
  }

  console.log('\n=== RECORD COUNTS ===');
  for (const name of ['monthly_earned_salary_inputs', 'monthly_earnings_results', 'monthly_earned_salaries', 'salary_structures', 'attendance_records', 'attendance_summaries', 'daily_attendance', 'salary_revisions']) {
    try {
      const count = await client.execute(`SELECT count(*) as c FROM ${name}`);
      console.log(`${name}: ${count.rows[0].c} records`);
    } catch (e) {
      console.log(`${name}: table does not exist (${e.message})`);
    }
  }

  console.log('\n=== INSPECT SAMPLE ATTENDANCE RECORDS ===');
  try {
    const sampleAtt = await client.execute(`SELECT * FROM attendance_records LIMIT 3`);
    console.log('attendance_records sample:', sampleAtt.rows);
  } catch(e) {
    console.log('Error sample attendance_records:', e.message);
  }

  console.log('\n=== INSPECT SAMPLE SALARY STRUCTURES ===');
  try {
    const sampleStruct = await client.execute(`SELECT * FROM salary_structures LIMIT 2`);
    console.log('salary_structures sample:', sampleStruct.rows);
  } catch(e) {
    console.log('Error sample salary_structures:', e.message);
  }
}

main().catch(console.error);
