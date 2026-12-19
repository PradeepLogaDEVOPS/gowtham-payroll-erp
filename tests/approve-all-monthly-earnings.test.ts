import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { EarningsEngine } from '@/lib/salary/earningsEngine';
import { requireRole, AuthError } from '@/lib/auth/serverAuth';

const SCRATCH_DB_PATH = path.resolve(
  'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\approve_all_earnings_test.sqlite'
);

describe('Monthly Earnings Inputs — Approve All Workflow', () => {
  let db: Client;
  let engine: EarningsEngine;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.executeMultiple(`
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT NOT NULL,
        name TEXT NOT NULL,
        current_client_id TEXT
      );
      CREATE TABLE monthly_earnings_records (
        id TEXT PRIMARY KEY,
        month TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        client_id TEXT,
        earned_basic_paise INTEGER DEFAULT 0,
        earned_da_paise INTEGER DEFAULT 0,
        earned_hra_paise INTEGER DEFAULT 0,
        earned_other_allowance_paise INTEGER DEFAULT 0,
        earned_el_wages_paise INTEGER DEFAULT 0,
        attendance_bonus_paise INTEGER DEFAULT 0,
        incentive_paise INTEGER DEFAULT 0,
        bonus_paise INTEGER DEFAULT 0,
        total_earnings_paise INTEGER DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'draft',
        updated_at TEXT
      );
      CREATE TABLE audit_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        user_email TEXT,
        action TEXT,
        module TEXT,
        record_id TEXT,
        client_id TEXT,
        previous_value_json TEXT,
        new_value_json TEXT,
        reason TEXT,
        ip_address TEXT,
        timestamp TEXT
      );

      INSERT INTO employees (id, employee_code, name, current_client_id) VALUES
        ('e1', 'PPE001', 'Emp Submitted 1', 'comp_1'),
        ('e2', 'PPE002', 'Emp Pending 2', 'comp_1'),
        ('e3', 'PPE003', 'Emp Approved 3', 'comp_1'),
        ('e4', 'PPE004', 'Emp Draft 4', 'comp_1'),
        ('e5', 'PPE005', 'Emp Rejected 5', 'comp_1'),
        ('e6', 'PPE006', 'Emp Invalid Neg 6', 'comp_1'),
        ('e7', 'GE001', 'Other Company Emp', 'comp_2');

      INSERT INTO monthly_earnings_records (
        id, month, employee_id, client_id, earned_basic_paise, total_earnings_paise, status
      ) VALUES
        ('m1', '2026-10', 'e1', 'comp_1', 1200000, 1200000, 'submitted'),
        ('m2', '2026-10', 'e2', 'comp_1', 1300000, 1300000, 'pending'),
        ('m3', '2026-10', 'e3', 'comp_1', 1400000, 1400000, 'approved'),
        ('m4', '2026-10', 'e4', 'comp_1', 1500000, 1500000, 'draft'),
        ('m5', '2026-10', 'e5', 'comp_1', 1600000, 1600000, 'rejected'),
        ('m6', '2026-10', 'e6', 'comp_1', -50000, -50000, 'submitted'),
        -- Different company (must NOT be touched when comp_1 is selected)
        ('m7', '2026-10', 'e7', 'comp_2', 1800000, 1800000, 'submitted'),
        -- Different month for comp_1 (must NOT be touched)
        ('m8', '2026-09', 'e1', 'comp_1', 1100000, 1100000, 'submitted');
    `);
    engine = new EarningsEngine(db);
  });

  afterAll(async () => {
    db.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {
      // Ignore Windows handle delay
    }
  });

  it('approves eligible submitted/pending records, rejects invalid, skips approved/draft/rejected, and isolates company & month', async () => {
    const res = await engine.approveAllMonthlyEarnings({
      month: '2026-10',
      clientId: 'comp_1',
      userId: 'admin-1',
      userEmail: 'admin@gowtham.local',
    });

    // Eligible = e1 (submitted), e2 (pending), e6 (submitted but negative -> failed)
    expect(res.totalEligible).toBe(3);
    expect(res.approvedCount).toBe(2);
    expect(res.approvedEmployeeIds).toEqual(['e1', 'e2']);
    expect(res.failedCount).toBe(1);
    expect(res.failedRecords[0].employeeCode).toBe('PPE006');
    expect(res.skippedCount).toBe(3); // e3 approved, e4 draft, e5 rejected

    // Verify DB states
    const rows = await db.execute('SELECT id, status FROM monthly_earnings_records ORDER BY id');
    const statusById = Object.fromEntries(rows.rows.map((r) => [r.id, r.status]));
    expect(statusById.m1).toBe('approved');
    expect(statusById.m2).toBe('approved');
    expect(statusById.m3).toBe('approved');
    expect(statusById.m4).toBe('draft');
    expect(statusById.m5).toBe('rejected');
    expect(statusById.m6).toBe('submitted'); // Invalid record stays unapproved
    expect(statusById.m7).toBe('submitted'); // Other company untouched
    expect(statusById.m8).toBe('submitted'); // Other month untouched

    // Audit log recorded
    const logs = await db.execute("SELECT action, user_email FROM audit_logs WHERE action = 'APPROVE_ALL_MONTHLY_EARNINGS'");
    expect(logs.rows).toHaveLength(1);
    expect(logs.rows[0].user_email).toBe('admin@gowtham.local');
  });

  it('handles repeated click idempotently and no-pending-records cleanly', async () => {
    // Second click on same company & month (only e6 invalid remains submitted)
    const repeat = await engine.approveAllMonthlyEarnings({
      month: '2026-10',
      clientId: 'comp_1',
      userId: 'admin-1',
      userEmail: 'admin@gowtham.local',
    });
    expect(repeat.approvedCount).toBe(0);
    expect(repeat.failedCount).toBe(1);
    expect(repeat.skippedCount).toBe(5); // e1, e2, e3 approved + e4 draft + e5 rejected

    // Month with zero records
    const emptyMonth = await engine.approveAllMonthlyEarnings({
      month: '2026-12',
      clientId: 'comp_1',
      userId: 'admin-1',
      userEmail: 'admin@gowtham.local',
    });
    expect(emptyMonth.totalEligible).toBe(0);
    expect(emptyMonth.approvedCount).toBe(0);
    expect(emptyMonth.failedCount).toBe(0);
    expect(emptyMonth.skippedCount).toBe(0);
  });

  it('enforces role permissions for Approve All', () => {
    expect(() =>
      requireRole({ id: 'u1', email: 'v@local', name: 'Viewer', role: 'viewer' } as any, [
        'superAdmin',
        'hrAdmin',
        'payrollFinance',
      ])
    ).toThrow(AuthError);
  });
});
