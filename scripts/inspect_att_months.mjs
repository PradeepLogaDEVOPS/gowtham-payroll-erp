import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data', 'gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function main() {
  const months = await client.execute("SELECT DISTINCT substr(date, 1, 7) as month, count(*) as count FROM daily_attendance GROUP BY month ORDER BY month");
  console.log('Attendance months:', months.rows);
}

main().catch(console.error);
