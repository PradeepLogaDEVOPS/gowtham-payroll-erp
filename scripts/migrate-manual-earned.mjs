import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const client = createClient({
  url: `file:${dbPath.replace(/\\/g, '/')}`,
});

async function run() {
  const columns = [
    "ALTER TABLE monthly_earnings_records ADD COLUMN status TEXT DEFAULT 'draft'",
    "ALTER TABLE monthly_earnings_records ADD COLUMN remarks TEXT",
    "ALTER TABLE monthly_earnings_records ADD COLUMN created_by TEXT",
  ];

  for (const sql of columns) {
    try {
      await client.execute(sql);
      console.log('Executed:', sql);
    } catch (err) {
      console.log('Skipped / Already exists:', err.message);
    }
  }

  const info = await client.execute('PRAGMA table_info(monthly_earnings_records)');
  console.log('Current columns:', info.rows.map((r) => r.name));
}

run();
