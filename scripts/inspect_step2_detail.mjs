import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data', 'gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function main() {
  console.log('=== SALARY COMPONENT DEFINITIONS ===');
  const compDefs = await client.execute('SELECT * FROM salary_component_definitions');
  console.log(compDefs.rows);

  console.log('\n=== MONTHLY EARNINGS RECORDS COUNT & SAMPLE ===');
  const earnRecCount = await client.execute('SELECT count(*) as c FROM monthly_earnings_records');
  console.log('monthly_earnings_records count:', earnRecCount.rows[0].c);
  if (earnRecCount.rows[0].c > 0) {
    const sample = await client.execute('SELECT * FROM monthly_earnings_records LIMIT 3');
    console.log(sample.rows);
  }

  console.log('\n=== MONTHLY SALARY INPUTS COUNT ===');
  const inpCount = await client.execute('SELECT count(*) as c FROM monthly_salary_inputs');
  console.log('monthly_salary_inputs count:', inpCount.rows[0].c);

  console.log('\n=== ATTENDANCE DATES RANGE & SAMPLE ===');
  const attRange = await client.execute('SELECT min(date) as min_d, max(date) as max_d, count(distinct employee_id) as emp_count, count(*) as total FROM daily_attendance');
  console.log(attRange.rows[0]);

  const distinctStatus = await client.execute('SELECT status, count(*) as c FROM daily_attendance GROUP BY status');
  console.log('Attendance status breakdown:', distinctStatus.rows);
}

main().catch(console.error);
