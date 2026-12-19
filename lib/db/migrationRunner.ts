import path from 'path';
import fs from 'fs';
import type { Client } from '@libsql/client';
import { getDatabaseClient, execute, queryAll, queryOne } from './sqlite';
import { initDatabase } from './schema';

export interface MigrationRecord {
  id: string;
  version: number;
  name: string;
  applied_at: string;
  execution_time_ms: number;
  checksum: string | null;
}

export async function runMigrations(customClient?: Client): Promise<{
  applied: string[];
  total: number;
  skipped: string[];
}> {
  const client = customClient || getDatabaseClient();

  // 1. Ensure core schema and database_migration_history table exist
  await initDatabase(client);

  // Duplicate prevention indexes
  try {
    await client.execute(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_salary_structures_employee_period 
      ON salary_structures(employee_id, effective_from_date) 
      WHERE is_active = 1
    `);
    await client.execute(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_runs_period 
      ON payroll_runs(client_id, payroll_period, status) 
      WHERE status NOT IN ('cancelled')
    `);
    await client.execute(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_employee_details_unique
      ON payroll_employee_details(payroll_run_id, employee_id)
    `);
  } catch {}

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

  // 2. Fetch already applied migrations
  const existingRows = await queryAll<MigrationRecord>(
    { sql: 'SELECT * FROM database_migration_history ORDER BY version ASC', args: [] },
    client
  );
  const appliedVersions = new Set(existingRows.map((r) => r.version));

  // 3. Scan migrations directory
  const migrationsDir = path.resolve(process.cwd(), 'migrations');
  if (!fs.existsSync(migrationsDir)) {
    fs.mkdirSync(migrationsDir, { recursive: true });
    return { applied: [], total: 0, skipped: [] };
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const match = file.match(/^(\d+)_(.+)\.sql$/);
    if (!match) continue;

    const version = parseInt(match[1], 10);
    const name = match[2];

    if (appliedVersions.has(version)) {
      skipped.push(file);
      continue;
    }

    const filePath = path.join(migrationsDir, file);
    const sqlContent = fs.readFileSync(filePath, 'utf-8');

    const uncommented = sqlContent
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        return trimmed.startsWith('--') ? '' : line;
      })
      .join('\n');

    const statements = uncommented
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const start = Date.now();

    for (const stmt of statements) {
      try {
        await client.execute(stmt);
      } catch (err: any) {
        const msg = String(err?.message || '') + ' ' + String(err?.cause?.message || '');
        if (msg.toLowerCase().includes('duplicate column name')) {
          // Column already exists on table, idempotent ignore
          continue;
        }
        throw err;
      }
    }

    const duration = Date.now() - start;
    const now = new Date().toISOString();

    await execute(
      {
        sql: `INSERT INTO database_migration_history 
              (id, version, name, applied_at, execution_time_ms, checksum)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [`mig_${version}`, version, file, now, duration, null],
      },
      client
    );

    applied.push(file);
  }

  return {
    applied,
    total: files.length,
    skipped,
  };
}
