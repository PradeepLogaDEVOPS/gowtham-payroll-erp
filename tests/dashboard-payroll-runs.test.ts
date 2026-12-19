import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import fs from 'fs';
import os from 'os';
import path from 'path';

let testDb: Client;
let dbPath: string;

vi.mock('@/lib/auth/serverAuth', () => ({
  requireAuth: vi.fn().mockResolvedValue({
    id: 'u_admin',
    email: 'admin@test.local',
    role: 'superAdmin',
    assignedClientIds: [],
  }),
  resolveAuthorizedClientIds: vi.fn((_user: any, clientId?: string | null) => {
    if (clientId && clientId !== 'all') return [clientId];
    return null;
  }),
  isGlobalAdmin: vi.fn(() => true),
  handleApiError: vi.fn((err: any) => {
    throw err;
  }),
}));

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: vi.fn(() => false),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));

vi.mock('@/lib/db/sqlite', async () => {
  const actual = await vi.importActual<typeof import('@/lib/db/sqlite')>('@/lib/db/sqlite');
  return {
    ...actual,
    getDatabaseClient: () => testDb,
    queryOne: (stmt: any, c?: any) => actual.queryOne(stmt, c ?? testDb),
    queryAll: (stmt: any, c?: any) => actual.queryAll(stmt, c ?? testDb),
  };
});

import { GET } from '@/app/api/v1/dashboard/stats/route';

describe('Dashboard Payroll Run Count & Status Accuracy (Isolated SQLite)', () => {
  beforeAll(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-dash-runs-'));
    dbPath = path.join(tmpDir, 'test.sqlite');
    testDb = createClient({ url: `file:${dbPath}` });

    await testDb.executeMultiple(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE,
        name TEXT,
        status TEXT DEFAULT 'active'
      );
      INSERT INTO client_companies (id, code, name, status) VALUES
        ('c1', 'CC-001', 'Alpha Corp', 'active'),
        ('c2', 'CC-002', 'Beta Corp', 'active');

      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT,
        name TEXT,
        status TEXT DEFAULT 'active',
        current_client_id TEXT,
        date_of_joining TEXT,
        relieving_date TEXT,
        spot_resignation_date TEXT
      );
      INSERT INTO employees (id, employee_code, name, current_client_id) VALUES
        ('e1', 'A001', 'Alice', 'c1'),
        ('e2', 'A002', 'Bob', 'c1'),
        ('e3', 'B001', 'Charlie', 'c2');

      CREATE TABLE salary_structures (
        id TEXT PRIMARY KEY,
        employee_id TEXT,
        is_active INTEGER DEFAULT 1
      );
      INSERT INTO salary_structures (id, employee_id) VALUES
        ('s1', 'e1'), ('s2', 'e2'), ('s3', 'e3');

      CREATE TABLE daily_attendance (
        id TEXT PRIMARY KEY,
        employee_id TEXT,
        client_id TEXT,
        date TEXT,
        status TEXT,
        working_hours REAL DEFAULT 8,
        ot_hours REAL DEFAULT 0
      );
      INSERT INTO daily_attendance (id, employee_id, client_id, date, status) VALUES
        ('att1', 'e1', 'c1', '2026-10-15', 'P'),
        ('att2', 'e2', 'c1', '2026-10-15', 'P'),
        ('att3', 'e3', 'c2', '2026-10-15', 'P');

      CREATE TABLE payroll_runs (
        id TEXT PRIMARY KEY,
        payroll_period TEXT,
        client_id TEXT,
        status TEXT,
        total_gross_paise INTEGER,
        total_deductions_paise INTEGER,
        total_net_payable_paise INTEGER,
        employee_count INTEGER
      );

      CREATE TABLE payroll_employee_details (
        id TEXT PRIMARY KEY,
        payroll_run_id TEXT,
        employee_id TEXT
      );

      -- 2026-10: 1 locked (c1, 2 employees), 1 draft (c2, 1 employee), 1 cancelled (c2), 1 failed (c1)
      INSERT INTO payroll_runs VALUES
        ('pr_1', '2026-10', 'c1', 'locked', 3000000, 300000, 2700000, 2),
        ('pr_2', '2026-10', 'c2', 'draft', 1500000, 150000, 1350000, 1),
        ('pr_3', '2026-10', 'c2', 'cancelled', 1000000, 100000, 900000, 1),
        ('pr_4', '2026-10', 'c1', 'failed', 0, 0, 0, 0),
        -- 2026-11: 1 finalized (c1)
        ('pr_5', '2026-11', 'c1', 'finalized', 3200000, 320000, 2880000, 2);

      -- Multiple employee rows per run must NOT inflate payroll run count
      INSERT INTO payroll_employee_details VALUES
        ('ped_1', 'pr_1', 'e1'),
        ('ped_2', 'pr_1', 'e2'),
        ('ped_3', 'pr_2', 'e3'),
        ('ped_4', 'pr_5', 'e1'),
        ('ped_5', 'pr_5', 'e2');
    `);
  });

  afterAll(() => {
    try {
      testDb.close();
      fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
    } catch {}
  });

  it('counts runs accurately by period and excludes cancelled/failed from completed runs', async () => {
    const req = new Request('http://localhost:3002/api/v1/dashboard/stats?period=2026-10');
    const res = await GET(req as any);
    const json = await res.json();

    expect(json.ok).toBe(true);
    // 2026-10 active (non-cancelled) runs: pr_1 (locked), pr_2 (draft), pr_4 (failed) = 3
    expect(json.stats.payrollRunCount).toBe(3);
    // Completed runs in 2026-10: only pr_1 (locked) = 1
    expect(json.stats.completedPayrollRuns).toBe(1);
    expect(json.stats.draftPayrollRuns).toBe(1);
    expect(json.stats.failedPayrollRuns).toBe(1);
    expect(json.stats.cancelledPayrollRuns).toBe(1);
    // Total across all periods: pr_1, pr_2, pr_4, pr_5 = 4 active; completed = pr_1, pr_5 = 2
    expect(json.stats.totalPayrollRunsAllPeriods).toBe(4);
    expect(json.stats.totalCompletedRunsAllPeriods).toBe(2);
    // Employee count in 2026-10 runs = 2 + 1 = 3 (not 3 runs!)
    expect(json.stats.payrollEmployeeCount).toBe(3);
  });

  it('filters payroll run counts by company and updates dynamically after new run creation', async () => {
    const reqC1 = new Request('http://localhost:3002/api/v1/dashboard/stats?period=2026-10&clientId=c1');
    const resC1 = await GET(reqC1 as any);
    const jsonC1 = await resC1.json();

    expect(jsonC1.stats.completedPayrollRuns).toBe(1);
    expect(jsonC1.stats.totalCompletedRunsAllPeriods).toBe(2); // pr_1 + pr_5

    // Create a new finalized run in 2026-12 for c2
    await testDb.execute({
      sql: `INSERT INTO payroll_runs VALUES ('pr_6', '2026-12', 'c2', 'finalized', 1600000, 160000, 1440000, 1)`,
      args: [],
    });

    const reqDec = new Request('http://localhost:3002/api/v1/dashboard/stats?period=2026-12');
    const resDec = await GET(reqDec as any);
    const jsonDec = await resDec.json();
    expect(jsonDec.stats.payrollRunCount).toBe(1);
    expect(jsonDec.stats.completedPayrollRuns).toBe(1);
    expect(jsonDec.stats.totalCompletedRunsAllPeriods).toBe(3);
  });
});
