import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { runMigrations } from '../lib/db/migrationRunner';
import { classifyDatabaseError } from '../lib/db/errorHandler';

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === '.next') continue;
      walkTsFiles(p, out);
    } else if (ent.name.endsWith('.ts') || ent.name.endsWith('.tsx')) {
      out.push(p);
    }
  }
  return out;
}

describe('Permanent ERP Stability: Schema Consistency, Migrations & Error Handling', () => {
  const liveDbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const testDbCopy = path.resolve(__dirname, 'test_erp_stability_copy.sqlite');
  let db: Client;

  beforeAll(async () => {
    fs.copyFileSync(liveDbPath, testDbCopy);
    db = createClient({ url: `file:${testDbCopy}` });
  });

  afterAll(async () => {
    try { db.close(); } catch {}
    try { if (fs.existsSync(testDbCopy)) fs.unlinkSync(testDbCopy); } catch {}
  });

  it('1. Runtime database passes PRAGMA integrity_check and has migration 012 applied', async () => {
    const liveReadDb = createClient({ url: `file:${liveDbPath}` });
    try {
      const integrity = await liveReadDb.execute('PRAGMA integrity_check');
      expect(integrity.rows[0]?.integrity_check).toBe('ok');

      const mig12 = await liveReadDb.execute('SELECT version, name FROM database_migration_history WHERE version = 12');
      expect(mig12.rows.length).toBe(1);
      expect(mig12.rows[0]?.name).toBe('012_monthly_attendance_mappings.sql');

      const cols = await liveReadDb.execute('PRAGMA table_info(salary_structures)');
      const colNames = cols.rows.map((r) => String(r.name));
      expect(colNames).toContain('effective_to');
      expect(colNames).not.toContain('effective_to_date');
    } finally {
      liveReadDb.close();
    }
  });

  it('2. Migrations are idempotent on an existing runtime database copy', async () => {
    await runMigrations(db);
    const res2 = await runMigrations(db);
    expect(res2.applied.length).toBe(0);
    expect(res2.total).toBeGreaterThanOrEqual(12);
  });

  it('3. Code-to-runtime SQL schema consistency: zero invalid INSERT/UPDATE columns or missing tables', async () => {
    const tablesRes = await db.execute(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    );
    const actualSchema = new Map<string, Set<string>>();
    for (const row of tablesRes.rows) {
      const tName = String(row.name);
      const info = await db.execute(`PRAGMA table_info("${tName}")`);
      actualSchema.set(tName, new Set(info.rows.map((c) => String(c.name))));
    }

    const files = [
      ...walkTsFiles(path.resolve(__dirname, '../lib')),
      ...walkTsFiles(path.resolve(__dirname, '../app/api')),
    ];

    const invalidRefs: string[] = [];
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src).not.toContain('effective_to_date');

      for (const m of src.matchAll(/INSERT\s+(?:OR\s+(?:IGNORE|REPLACE)\s+)?INTO\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)/gi)) {
        const table = m[1];
        if (!actualSchema.has(table)) {
          invalidRefs.push(`${file}: INSERT missing table ${table}`);
          continue;
        }
        const validCols = actualSchema.get(table)!;
        const cols = m[2].split(',').map((c) => c.trim().replace(/[`"]/g, '')).filter(Boolean);
        for (const col of cols) {
          if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(col) && !validCols.has(col)) {
            invalidRefs.push(`${file}: INSERT missing column ${table}.${col}`);
          }
        }
      }

      for (const m of src.matchAll(/UPDATE\s+([a-zA-Z0-9_]+)\s+SET\s+([\s\S]*?)(?:\bWHERE\b|\bRETURNING\b|`|;)/gi)) {
        const table = m[1];
        if (!actualSchema.has(table)) continue;
        const validCols = actualSchema.get(table)!;
        for (const cm of m[2].matchAll(/(?:^|,)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*=/g)) {
          const col = cm[1];
          if (!validCols.has(col)) {
            invalidRefs.push(`${file}: UPDATE missing column ${table}.${col}`);
          }
        }
      }
    }

    expect(invalidRefs).toEqual([]);
  });

  it('4. Centralized database error handler classifies SQLite errors safely', () => {
    const schemaErr = classifyDatabaseError(
      { code: 'SQLITE_ERROR', message: 'SQLITE_ERROR: no such column: effective_to_date' },
      { module: 'salary', operation: 'create' }
    );
    expect(schemaErr?.code).toBe('DB_SCHEMA_MISMATCH');
    expect(schemaErr?.statusCode).toBe(500);
    expect(schemaErr?.userMessage).not.toContain('effective_to_date');

    const dupErr = classifyDatabaseError({ code: 'SQLITE_CONSTRAINT_UNIQUE', message: 'UNIQUE constraint failed' });
    expect(dupErr?.code).toBe('DB_DUPLICATE_RECORD');
    expect(dupErr?.statusCode).toBe(409);

    const fkErr = classifyDatabaseError({ code: 'SQLITE_CONSTRAINT_FOREIGNKEY', message: 'FOREIGN KEY constraint failed' });
    expect(fkErr?.code).toBe('DB_FOREIGN_KEY_VIOLATION');
    expect(fkErr?.statusCode).toBe(400);

    const nnErr = classifyDatabaseError({ code: 'SQLITE_CONSTRAINT_NOTNULL', message: 'NOT NULL constraint failed' });
    expect(nnErr?.code).toBe('DB_CONSTRAINT_VIOLATION');
    expect(nnErr?.statusCode).toBe(400);
  });
});
