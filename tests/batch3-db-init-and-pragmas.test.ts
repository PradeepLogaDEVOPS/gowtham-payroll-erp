import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { describe, it, expect, afterAll } from 'vitest';

const TEST_DB_A = path.join(os.tmpdir(), `batch3_init_a_${Date.now()}.sqlite`);
const TEST_DB_B = path.join(os.tmpdir(), `batch3_init_b_${Date.now()}.sqlite`);
const TEST_DB_RETRY = path.join(os.tmpdir(), `batch3_init_retry_${Date.now()}.sqlite`);
process.env.PAYROLL_DB_PATH = TEST_DB_A;

import { getDatabaseClient, ensureClientPragmas, execute } from '@/lib/db/sqlite';
import { initDatabase } from '@/lib/db/schema';

function cleanupFile(p: string) {
  for (const f of [p, `${p}-wal`, `${p}-shm`]) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  }
}

describe('Batch 3: Safe PRAGMA Awaiting & Deduplicated initDatabase', () => {
  const clientsToClose: Client[] = [];

  afterAll(() => {
    for (const c of clientsToClose) {
      try {
        c.close();
      } catch {}
    }
    cleanupFile(TEST_DB_A);
    cleanupFile(TEST_DB_B);
    cleanupFile(TEST_DB_RETRY);
  });

  it('awaits PRAGMAs before the very first query on getDatabaseClient(customPath)', async () => {
    const db = getDatabaseClient(TEST_DB_B);
    clientsToClose.push(db);

    const [fk, jm, bt] = await Promise.all([
      db.execute('PRAGMA foreign_keys;'),
      db.execute('PRAGMA journal_mode;'),
      db.execute('PRAGMA busy_timeout;'),
    ]);

    expect(Number(fk.rows[0]?.foreign_keys)).toBe(1);
    expect(String(jm.rows[0]?.journal_mode).toLowerCase()).toBe('wal');
    expect(Number(bt.rows[0]?.timeout)).toBe(5000);
  });

  it('shares one in-flight initDatabase promise across concurrent callers and executes 0 DDL on subsequent calls', async () => {
    const raw = createClient({ url: `file:${TEST_DB_A}` });
    clientsToClose.push(raw);

    let executeCalls = 0;
    const origExecute = raw.execute.bind(raw);
    raw.execute = (async (stmt: any) => {
      executeCalls += 1;
      if (executeCalls <= 3) {
        await new Promise((r) => setTimeout(r, 15));
      }
      return origExecute(stmt);
    }) as Client['execute'];

    // 10 concurrent calls must share the same in-flight promise and finish after setup
    await Promise.all(Array.from({ length: 10 }, () => initDatabase(raw)));
    const callsAfterFirstInit = executeCalls;
    expect(callsAfterFirstInit).toBeGreaterThan(20);

    // Tables must be fully initialized when all concurrent callers resolve
    const tablesRes = await origExecute(
      "SELECT COUNT(*) as cnt FROM sqlite_master WHERE type='table' AND name='daily_attendance'"
    );
    expect(Number(tablesRes.rows[0]?.cnt)).toBe(1);

    // 10 more sequential/concurrent calls execute 0 additional SQL statements
    await Promise.all(Array.from({ length: 10 }, () => initDatabase(raw)));
    expect(executeCalls).toBe(callsAfterFirstInit);
  });

  it('clears cached promise on initialization failure so subsequent retry succeeds', async () => {
    const raw = createClient({ url: `file:${TEST_DB_RETRY}` });
    clientsToClose.push(raw);

    let shouldFail = true;
    const origExecute = raw.execute.bind(raw);
    let sawCreateTable = false;
    raw.execute = (async (stmt: any) => {
      const sql = typeof stmt === 'string' ? stmt : stmt?.sql || '';
      if (shouldFail && sql.includes('CREATE TABLE')) {
        sawCreateTable = true;
        throw new Error('Simulated transient init error');
      }
      return origExecute(stmt);
    }) as Client['execute'];

    await expect(initDatabase(raw)).rejects.toThrow('Simulated transient init error');
    expect(sawCreateTable).toBe(true);

    // Clear fault and verify retry succeeds completely
    shouldFail = false;
    await expect(initDatabase(raw)).resolves.toBeUndefined();

    const res = await execute(
      "SELECT COUNT(*) as cnt FROM sqlite_master WHERE type='table' AND name='payroll_runs'",
      raw
    );
    expect(Number(res.rows[0]?.cnt)).toBe(1);
  });

  it('preserves foreign_keys = ON and transaction rollback semantics', async () => {
    const db = getDatabaseClient(TEST_DB_B);
    await ensureClientPragmas(db);
    await initDatabase(db);

    // Foreign key violation must still fail
    await expect(
      db.execute({
        sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
              VALUES ('emp_fk', 'FK001', 'missing_client', 'FK Test', '2026-01-01', 'Tech', 'Ops', '9000000000', 'active', '2026-01-01', '2026-01-01')`,
        args: [],
      })
    ).rejects.toThrow();

    // Transaction rollback must discard uncommitted writes
    const tx = await db.transaction('write');
    await tx.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES ('comp_tx', 'TX1', 'Tx Co', 'Person', '9000000000', 'tx@test.local', 'active', '2026-01-01', '2026-01-01')`,
      args: [],
    });
    await tx.rollback();

    const check = await db.execute({ sql: "SELECT COUNT(*) as cnt FROM client_companies WHERE id = 'comp_tx'", args: [] });
    expect(Number(check.rows[0]?.cnt)).toBe(0);
  });
});
