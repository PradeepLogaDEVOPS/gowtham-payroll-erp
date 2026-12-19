import { createClient } from '@libsql/client';

const client = createClient({
  url: 'file:data/gowtham_erp.sqlite',
});

async function check() {
  const counts = await client.execute(`
    SELECT e.employee_code, e.name, COUNT(da.id) as cnt
    FROM employees e
    LEFT JOIN daily_attendance da ON e.id = da.employee_id AND da.date LIKE '2026-11%'
    GROUP BY e.id
    ORDER BY cnt ASC
  `);
  console.log('Employees with least days in 2026-11:');
  for (const r of counts.rows.slice(0, 20)) {
    console.log(` - ${r.employee_code}: ${r.name} -> ${r.cnt} days`);
  }
}

check().catch(console.error);
