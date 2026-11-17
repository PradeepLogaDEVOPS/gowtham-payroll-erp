import { createClient } from '@libsql/client';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbFile = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbFile}` });

async function verify() {
  const tables = await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  console.log(`📦 Active SQLite Database at: ${dbFile}`);
  console.log(`📊 Total Tables: ${tables.rows.length}`);
  for (const t of tables.rows) {
    const count = await client.execute(`SELECT COUNT(*) as c FROM "${t.name}"`);
    console.log(`  ✓ ${t.name.padEnd(30)} : ${count.rows[0].c} records`);
  }
  client.close();
}

verify().catch(console.error);
