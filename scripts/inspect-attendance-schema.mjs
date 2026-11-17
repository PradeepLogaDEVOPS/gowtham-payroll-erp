import { createClient } from '@libsql/client';

const client = createClient({ url: 'file:d:/payroll Erp/payroll-erp/data/gowtham_erp.sqlite' });

async function main() {
  const tableInfo = await client.execute("PRAGMA table_info('daily_attendance')");
  console.log('Columns:');
  for (const row of tableInfo.rows) {
    console.log(` - ${row.name} (${row.type}) ${row.notnull ? 'NOT NULL' : 'NULL'} default=${row.dflt_value}`);
  }

  const sample = await client.execute("SELECT * FROM daily_attendance LIMIT 3");
  console.log('\nSample rows:');
  console.log(JSON.stringify(sample.rows, null, 2));

  const empSample = await client.execute("SELECT id, name, employee_code, current_client_id, status FROM employees LIMIT 5");
  console.log('\nEmployees:');
  console.log(JSON.stringify(empSample.rows, null, 2));
}

main().catch(console.error);
