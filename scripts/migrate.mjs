import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@libsql/client';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.resolve(rootDir, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

function cleanStatements(sql) {
  const uncommented = sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      return trimmed.startsWith('--') ? '' : line;
    })
    .join('\n');

  return uncommented
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

async function migrate() {
  console.log('🔄 Running database migrations on:', dbPath);

  // Ensure migration history table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS database_migration_history (
      id TEXT PRIMARY KEY,
      version INTEGER UNIQUE NOT NULL,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL,
      execution_time_ms INTEGER NOT NULL,
      checksum TEXT
    )
  `);

  const appliedRows = await client.execute('SELECT version FROM database_migration_history');
  const appliedSet = new Set(appliedRows.rows.map((r) => Number(r.version)));

  const migrationsDir = path.resolve(rootDir, 'migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

  let count = 0;
  for (const file of files) {
    const match = file.match(/^(\d+)_(.+)\.sql$/);
    if (!match) continue;

    const version = parseInt(match[1], 10);
    if (appliedSet.has(version)) {
      console.log(`  ⏩ Skipping already applied: ${file}`);
      continue;
    }

    console.log(`  ⚙️  Applying migration: ${file}...`);
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    const statements = cleanStatements(sql);

    const start = Date.now();
    for (const stmt of statements) {
      try {
        await client.execute(stmt);
      } catch (err) {
        const msg = String(err?.message || '') + ' ' + String(err?.cause?.message || '');
        if (msg.toLowerCase().includes('duplicate column name')) {
          continue;
        }
        throw err;
      }
    }
    const duration = Date.now() - start;

    await client.execute({
      sql: `INSERT INTO database_migration_history (id, version, name, applied_at, execution_time_ms)
            VALUES (?, ?, ?, ?, ?)`,
      args: [`mig_${version}`, version, file, new Date().toISOString(), duration],
    });

    console.log(`  ✅ Applied: ${file} (${duration}ms)`);
    count++;
  }

  client.close();
  console.log(`🎉 Migrations complete. ${count} new migration(s) applied.`);
}

migrate().catch((err) => {
  console.error('❌ Migration failed:', err);
  process.exit(1);
});
