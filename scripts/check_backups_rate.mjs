import { createClient } from '@libsql/client';
import fs from 'fs';

async function main() {
  const files = fs.readdirSync('backups').filter(f => f.endsWith('.sqlite'));
  for (const f of files) {
    try {
      const c = createClient({ url: `file:backups/${f}` });
      const tables = await c.execute("SELECT name FROM sqlite_master WHERE type='table'");
      for (const t of tables.rows) {
        const cols = await c.execute(`PRAGMA table_info(${t.name})`);
        const rateCols = cols.rows.filter(r => /perday|rate_per|daily/i.test(r.name));
        if (rateCols.length > 0) {
          console.log(f, t.name, rateCols.map(r => r.name));
        }
      }
    } catch (e) {
      console.log('Error reading', f, e.message);
    }
  }
  console.log('Checked all backup sqlite files.');
}

main();
