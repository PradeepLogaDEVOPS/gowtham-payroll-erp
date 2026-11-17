import { createClient } from '@libsql/client';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backupFile = path.resolve(__dirname, '../backups/gowtham_erp_backup_20261103_230624.sqlite');
const client = createClient({ url: `file:${backupFile}` });

async function verify() {
  const tables = await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  console.log(`📦 Verified SQLite Backup at: ${backupFile}`);
  console.log(`📊 Total Tables: ${tables.rows.length}`);
  for (const t of tables.rows) {
    const count = await client.execute(`SELECT COUNT(*) as c FROM "${t.name}"`);
    console.log(`  ✓ ${t.name.padEnd(30)} : ${count.rows[0].c} records`);
  }
  client.close();
}

verify().catch(console.error);
