import { describe, it, expect } from 'vitest';
import { createClient } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertSafeDatabasePath,
  getDatabasePath,
  getDatabaseClient,
  createVerifiedSqliteBackup,
  verifySqliteBackup,
} from '../lib/db/sqlite';
import { PayrollProcessingEngine } from '../lib/payroll/payrollProcessingEngine';

const RECOVERY_SRC_DB =
  'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/pre_oct_cleanup_p4_iso_20261128_2121.sqlite';
const ISO_TEST_DB =
  'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/cp1_protection_iso.sqlite';
const ISO_BK_DB =
  'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/cp1_protection_backup.sqlite';
const PAHARPUR_ID = 'comp_1795676712883_t7la6';
const RUN_ID = 'pr_comp_1795676712883_t7la6_2026-09';

describe('Checkpoint 1 — Permanent Payroll Data Protection (Isolated DB)', () => {
  it('1. Blocks live production DB access via resolved path, relative path, or unset PAYROLL_DB_PATH in tests', () => {
    const livePath = path.resolve(process.cwd(), 'data', 'gowtham_erp.sqlite');
    expect(() => assertSafeDatabasePath(livePath)).toThrow(/Safety guard/);
    expect(() => assertSafeDatabasePath('./data/gowtham_erp.sqlite')).toThrow(/Safety guard/);
    expect(() => assertSafeDatabasePath('')).toThrow(/Safety guard/);
    expect(() => getDatabaseClient('./data/gowtham_erp.sqlite')).toThrow(/Safety guard/);

    const prev = process.env.PAYROLL_DB_PATH;
    try {
      delete process.env.PAYROLL_DB_PATH;
      expect(() => getDatabasePath()).toThrow(/Safety guard/);
      process.env.PAYROLL_DB_PATH = livePath;
      expect(() => getDatabasePath()).toThrow(/Safety guard/);
    } finally {
      if (prev) process.env.PAYROLL_DB_PATH = prev;
      else delete process.env.PAYROLL_DB_PATH;
    }
  });

  it('2. Enforces atomic snapshot insertion, rollback on duplicate/corrupt rows, snapshot hash, and finalized immutability', async () => {
    for (const p of [ISO_TEST_DB, ISO_BK_DB]) {
      for (const ext of ['', '-wal', '-shm']) {
        try {
          if (fs.existsSync(p + ext)) fs.unlinkSync(p + ext);
        } catch {}
      }
    }
    fs.copyFileSync(RECOVERY_SRC_DB, ISO_TEST_DB);
    process.env.PAYROLL_DB_PATH = ISO_TEST_DB;
    const db = createClient({ url: `file:${ISO_TEST_DB}` });

    try {
      const engine = new PayrollProcessingEngine(db);

      // Backup & verify integrity
      const bk = await createVerifiedSqliteBackup(ISO_TEST_DB, ISO_BK_DB);
      expect(bk.integrity).toBe('ok');
      expect(bk.sha256).toHaveLength(64);
      const bkCheck = await verifySqliteBackup(ISO_BK_DB, bk.sha256);
      expect(bkCheck.integrity).toBe('ok');
      await expect(createVerifiedSqliteBackup(ISO_TEST_DB, './data/gowtham_erp.sqlite')).rejects.toThrow(/Safety guard/);

      // Finalized/locked run must be immutable against recalculation
      await expect(
        engine.createOrUpdateDraftPayrollRun({ clientId: PAHARPUR_ID, period: '2026-09', userEmail: 'admin@gowtham.local', allowRecalculate: true })
      ).rejects.toThrow(/already locked|cannot be modified/i);

      // Snapshot hash is deterministic
      const snap = await engine.getPayrollRunSnapshot({ runId: RUN_ID });
      expect(snap).not.toBeNull();
      expect(snap!.rows.length).toBe(156);
      const h1 = engine.computeSnapshotHash(snap!.rows);
      const h2 = engine.computeSnapshotHash([...snap!.rows].reverse());
      expect(h1).toBe(h2);

      // Atomic rollback test: simulate duplicate employeeId in replaceRunSnapshotsAtomically
      const tx = await db.transaction('write');
      await expect(
        (engine as any).replaceRunSnapshotsAtomically(tx, {
          runId: RUN_ID,
          clientId: PAHARPUR_ID,
          period: '2026-09',
          rows: [snap!.rows[0], snap!.rows[0]],
          expectedDeductionsPaise: 0,
          expectedNetPayablePaise: 0,
          now: new Date().toISOString(),
        })
      ).rejects.toThrow(/duplicate employeeId/i);
      await tx.rollback();

      // Verify all 156 snapshots remain completely intact after rollback
      const postCnt = Number(
        (
          await db.execute({
            sql: 'SELECT COUNT(*) as c FROM payroll_employee_details WHERE payroll_run_id = ?',
            args: [RUN_ID],
          })
        ).rows[0].c
      );
      expect(postCnt).toBe(156);

      // Missing snapshot blocks finalize/submit/approve
      await db.execute({ sql: `UPDATE payroll_runs SET status = 'readyForReview' WHERE id = ?`, args: [RUN_ID] });
      await db.execute({
        sql: `DELETE FROM payroll_employee_details WHERE payroll_run_id = ? AND employee_id = ?`,
        args: [RUN_ID, snap!.rows[0].employeeId],
      });
      await expect(
        engine.transitionPayrollRunStatus({
          runId: RUN_ID,
          action: 'finalize',
          userId: 'u1',
          userEmail: 'admin@gowtham.local',
          userRole: 'superAdmin',
        })
      ).rejects.toThrow(/Snapshot Missing|expects 156 snapshots, found 155/i);
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
      for (const p of [ISO_TEST_DB, ISO_BK_DB]) {
        for (const ext of ['', '-wal', '-shm']) {
          try {
            if (fs.existsSync(p + ext)) fs.unlinkSync(p + ext);
          } catch {}
        }
      }
    }
  });
});
