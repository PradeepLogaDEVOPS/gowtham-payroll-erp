import { createClient } from '@libsql/client';
import fs from 'fs';
import path from 'path';

async function checkDb(file) {
  try {
    const c = createClient({ url: `file:${file}` });
    const tables = await c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='daily_attendance'");
    if (tables.rows.length === 0) return null;

    const res = await c.execute("SELECT SUBSTR(date, 1, 7) as m, COUNT(*) as cnt FROM daily_attendance GROUP BY m");
    return res.rows;
  } catch (e) {
    return `Error: ${e.message}`;
  }
}

async function run() {
  console.log('=== CHECKING ALL SQLITE FILES FOR ATTENDANCE MONTHS ===');
  const files = [
    'data/gowtham_erp.sqlite',
    'data/test_attendance_phase3.sqlite',
    'tests/test_phase2_backend.sqlite',
    'tests/test_sqlite_foundation.sqlite',
    ...fs.readdirSync('backups').filter(f => f.endsWith('.sqlite')).map(f => `backups/${f}`)
  ];

  for (const f of files) {
    if (fs.existsSync(f)) {
      const months = await checkDb(f);
      console.log(`\nFile: ${f}`);
      console.log('Months in daily_attendance:', months);
    }
  }
}

run().catch(console.error);
