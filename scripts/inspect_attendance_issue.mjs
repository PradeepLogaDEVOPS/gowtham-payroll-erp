import { createClient } from '@libsql/client';

const client = createClient({
  url: 'file:data/gowtham_erp.sqlite',
});

async function inspect() {
  console.log('=== INSPECTION: ATTENDANCE DATABASE SCHEMA & DATA ===');

  // 1. Table schema
  const tables = await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%attend%'");
  console.log('Attendance tables:', tables.rows);

  for (const t of tables.rows) {
    const info = await client.execute(`PRAGMA table_info(${t.name})`);
    console.log(`\nTable Schema: ${t.name}:`);
    for (const col of info.rows) {
      console.log(`  - ${col.name} (${col.type})`);
    }
  }

  // 2. Date ranges and months in daily_attendance
  const monthCounts = await client.execute(`
    SELECT SUBSTR(date, 1, 7) as month_part, COUNT(*) as cnt, MIN(date) as min_date, MAX(date) as max_date 
    FROM daily_attendance 
    GROUP BY month_part 
    ORDER BY month_part
  `);
  console.log('\nMonths in daily_attendance:', monthCounts.rows);

  // 3. Status codes in daily_attendance
  const statusCodes = await client.execute(`
    SELECT status, COUNT(*) as cnt 
    FROM daily_attendance 
    GROUP BY status
  `);
  console.log('\nStatus codes in daily_attendance:', statusCodes.rows);

  // 4. Check Paharpur employees
  const paharpur = await client.execute("SELECT id, name FROM client_companies WHERE name LIKE '%Paharpur%'");
  console.log('\nPaharpur client:', paharpur.rows);
  const paharpurId = paharpur.rows[0]?.id;

  const emps = await client.execute({
    sql: "SELECT id, employee_code, name FROM employees WHERE current_client_id = ?",
    args: [paharpurId]
  });
  console.log(`Paharpur employees count: ${emps.rows.length}`);

  // 5. Check attendance count per employee for 2026-09 vs other months
  if (emps.rows.length > 0) {
    const sampleEmpId = emps.rows[0].id;
    console.log(`\nSample employee: ${emps.rows[0].employee_code} - ${emps.rows[0].name} (${sampleEmpId})`);
    const empAtt = await client.execute({
      sql: "SELECT SUBSTR(date, 1, 7) as m, COUNT(*) as cnt FROM daily_attendance WHERE employee_id = ? GROUP BY m",
      args: [sampleEmpId]
    });
    console.log(`Attendance for sample employee by month:`, empAtt.rows);

    const empAttAllMonths = await client.execute({
      sql: "SELECT date, status, shift_code FROM daily_attendance WHERE employee_id = ? LIMIT 10",
      args: [sampleEmpId]
    });
    console.log(`Sample attendance rows:`, empAttAllMonths.rows);
  }

  // 6. Check other attendance tables or import files/tables
  const allTables = await client.execute("SELECT name FROM sqlite_master WHERE type='table'");
  console.log('\nAll tables in database:', allTables.rows.map(r => r.name));
}

inspect().catch(err => {
  console.error(err);
  process.exit(1);
});
