import { createClient } from '@libsql/client';

const client = createClient({
  url: 'file:data/gowtham_erp.sqlite',
});

async function check() {
  console.log('=== CHECK ATTENDANCE FOR 2026-10 and 2026-11 in daily_attendance ===');
  
  // Check employee counts in each month
  const empMonthCounts = await client.execute(`
    SELECT SUBSTR(date, 1, 7) as m, COUNT(DISTINCT employee_id) as emps, COUNT(*) as rows
    FROM daily_attendance
    GROUP BY m
  `);
  console.log('Months in daily_attendance:', empMonthCounts.rows);

  // Check ROJA in 2026-10
  const roja = await client.execute("SELECT id FROM employees WHERE employee_code = 'GE3P0007'");
  const rojaId = roja.rows[0]?.id;
  console.log('ROJA id:', rojaId);

  const roja10 = await client.execute({
    sql: "SELECT status, COUNT(*) as cnt FROM daily_attendance WHERE employee_id = ? AND date LIKE '2026-10%' GROUP BY status",
    args: [rojaId]
  });
  console.log('ROJA 2026-10 breakdown:', roja10.rows);

  const roja11 = await client.execute({
    sql: "SELECT status, COUNT(*) as cnt FROM daily_attendance WHERE employee_id = ? AND date LIKE '2026-11%' GROUP BY status",
    args: [rojaId]
  });
  console.log('ROJA 2026-11 breakdown:', roja11.rows);
}

check().catch(console.error);
