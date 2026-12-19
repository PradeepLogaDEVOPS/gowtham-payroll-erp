import fs from 'fs';
import path from 'path';
import { createClient } from '@libsql/client';

const src = 'data/gowtham_erp.sqlite';
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const dest = `backups/gowtham_erp_pre_attendance_fix_${timestamp}.sqlite`;

fs.copyFileSync(src, dest);
console.log(`✓ Backup created: ${dest}`);

const client = createClient({ url: `file:${dest}` });
async function verify() {
  const empRes = await client.execute("SELECT COUNT(*) as count FROM employees");
  console.log(`✓ Backup verified readable. Employee count: ${empRes.rows[0].count}`);
  const attRes = await client.execute("SELECT COUNT(*) as count FROM daily_attendance");
  console.log(`✓ Daily attendance count in backup: ${attRes.rows[0].count}`);
}

verify().catch(console.error);
