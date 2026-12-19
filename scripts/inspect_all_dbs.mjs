import { createClient } from '@libsql/client';

async function check(name, dbPath) {
  try {
    const c = createClient({ url: `file:${dbPath}` });
    const tables = await c.execute("SELECT name FROM sqlite_master WHERE type='table'");
    console.log(`\n=== DB: ${name} ===`);
    for (const t of tables.rows) {
      const cols = await c.execute(`PRAGMA table_info(${t.name})`);
      const colNames = cols.rows.map(x => x.name);
      const hasRate = colNames.some(n => /rate/i.test(n));
      if (hasRate) {
        console.log(`Table ${t.name} cols:`, colNames.filter(n => /rate/i.test(n)));
      }
    }
  } catch (err) {
    console.log(`DB error in ${name}:`, err.message);
  }
}

async function main() {
  await check('payroll.db', 'data/payroll.db');
  await check('test_attendance_phase3.sqlite', 'data/test_attendance_phase3.sqlite');
  await check('gowtham_erp.sqlite', 'data/gowtham_erp.sqlite');
}

main();
