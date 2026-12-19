import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Client } from '@libsql/client';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const TEST_DB_PATH = path.join(os.tmpdir(), `batch4_parallel_reads_${Date.now()}.sqlite`);
process.env.PAYROLL_DB_PATH = TEST_DB_PATH;

let mockUser: any = null;
vi.mock('@/lib/auth/session', () => ({
  sessionService: {
    validateSession: vi.fn(async () => mockUser),
  },
}));
vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));

import { getDatabaseClient } from '@/lib/db/sqlite';
import { initDatabase } from '@/lib/db/schema';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { EmployeeRepository } from '@/lib/db/repositories/employeeRepository';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { ClientRepository } from '@/lib/db/repositories/clientRepository';
import { GET as getDashboardStats } from '@/app/api/v1/dashboard/stats/route';
import { GET as getAttendanceSummary } from '@/app/api/v1/attendance/summary/route';

function makeReq(url: string): NextRequest {
  return new NextRequest(url, {
    method: 'GET',
    headers: { cookie: '__session=test-token' },
  });
}

describe('Batch 4: Parallel Independent Read Queries & Regression Guarantees', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await initDatabase(db);

    await db.executeMultiple(`
      INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at) VALUES
        ('comp_1', 'CC-001', 'Paharpur', 'Contact 1', '9000000001', 'c1@test.local', 'active', '2026-01-01', '2026-01-01'),
        ('comp_2', 'CC-002', 'Ammega', 'Contact 2', '9000000002', 'c2@test.local', 'active', '2026-01-01', '2026-01-01');

      INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at) VALUES
        ('emp_1', 'PPE001', 'comp_1', 'Alpha Worker', '2026-01-01', 'Tech', 'Ops', '9000000001', 'active', '2026-01-01', '2026-01-01'),
        ('emp_2', 'PPE002', 'comp_1', 'Beta Worker', '2026-01-01', 'Tech', 'Ops', '9000000002', 'active', '2026-01-01', '2026-01-01'),
        ('emp_3', 'PPE003', 'comp_1', 'Gamma Worker', '2026-01-01', 'Tech', 'Ops', '9000000003', 'active', '2026-01-01', '2026-01-01'),
        ('emp_4', 'AM001', 'comp_2', 'Delta Worker', '2026-01-01', 'Tech', 'Ops', '9000000004', 'active', '2026-01-01', '2026-01-01'),
        ('emp_5', 'AM002', 'comp_2', 'Epsilon Worker', '2026-01-01', 'Tech', 'Ops', '9000000005', 'active', '2026-01-01', '2026-01-01');

      INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, created_at, updated_at) VALUES
        ('att_1', 'emp_1', 'comp_1', '2026-10-01', 'P', 8, 8, 0, '2026-10-01', '2026-10-01'),
        ('att_2', 'emp_1', 'comp_1', '2026-10-02', 'HD', 4, 4, 0, '2026-10-02', '2026-10-02'),
        ('att_3', 'emp_2', 'comp_1', '2026-10-01', 'A', 0, 0, 0, '2026-10-01', '2026-10-01'),
        ('att_4', 'emp_3', 'comp_1', '2026-10-01', 'P', 8, 8, 0, '2026-10-01', '2026-10-01'),
        ('att_5', 'emp_4', 'comp_2', '2026-10-01', 'L', 8, 8, 0, '2026-10-01', '2026-10-01'),
        ('att_6', 'emp_5', 'comp_2', '2026-10-01', 'CHD', 4, 4, 0, '2026-10-01', '2026-10-01');

      INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, basic_paise, total_actual_earnings_paise, effective_from, effective_from_date, status, is_active, version, created_at, updated_at) VALUES
        ('sal_1', 'emp_1', 'comp_1', 'monthly_fixed', 1500000, 1500000, 1000000, 1500000, '2026-01-01', '2026-01-01', 'active', 1, 1, '2026-01-01', '2026-01-01'),
        ('sal_2', 'emp_2', 'comp_1', 'monthly_fixed', 1600000, 1600000, 1100000, 1600000, '2026-01-01', '2026-01-01', 'active', 1, 1, '2026-01-01', '2026-01-01'),
        ('sal_3', 'emp_3', 'comp_1', 'monthly_fixed', 1700000, 1700000, 1200000, 1700000, '2026-01-01', '2026-01-01', 'active', 1, 1, '2026-01-01', '2026-01-01'),
        ('sal_4', 'emp_4', 'comp_2', 'monthly_fixed', 1800000, 1800000, 1200000, 1800000, '2026-01-01', '2026-01-01', 'active', 1, 1, '2026-01-01', '2026-01-01'),
        ('sal_5', 'emp_5', 'comp_2', 'monthly_fixed', 1900000, 1900000, 1300000, 1900000, '2026-01-01', '2026-01-01', 'active', 1, 1, '2026-01-01', '2026-01-01');

      INSERT INTO payroll_runs (id, client_id, payroll_period, status, employee_count, total_gross_paise, total_deductions_paise, total_net_payable_paise, created_at, updated_at) VALUES
        ('run_1', 'comp_1', '2026-10', 'finalized', 3, 4800000, 300000, 4500000, '2026-10-31', '2026-10-31'),
        ('run_2', 'comp_2', '2026-10', 'draft', 2, 3700000, 200000, 3500000, '2026-10-31', '2026-10-31');
    `);
  });

  afterAll(() => {
    try {
      const db = getDatabaseClient();
      db.close();
    } catch {}
    for (const f of [TEST_DB_PATH, `${TEST_DB_PATH}-wal`, `${TEST_DB_PATH}-shm`]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    }
  });

  it('executes independent repository reads concurrently via Promise.all', async () => {
    const db = getDatabaseClient();
    const origExecute = db.execute.bind(db);

    let inFlight = 0;
    let maxInFlight = 0;
    const spyClient = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'execute') {
          return async (stmt: any) => {
            inFlight += 1;
            if (inFlight > maxInFlight) maxInFlight = inFlight;
            await new Promise((r) => setTimeout(r, 15));
            try {
              return await origExecute(stmt);
            } finally {
              inFlight -= 1;
            }
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    }) as Client;

    // Reset and measure SalaryRepository.getKPIs
    inFlight = 0;
    maxInFlight = 0;
    const kpis = await new SalaryRepository(spyClient).getKPIs();
    expect(maxInFlight).toBeGreaterThanOrEqual(2);
    expect(kpis.totalActiveEmployees).toBe(5);
    expect(kpis.totalConfigured).toBe(5);

    // Reset and measure AttendanceRepository.getAttendanceDashboardStats
    inFlight = 0;
    maxInFlight = 0;
    const dashStats = await new AttendanceRepository(spyClient).getAttendanceDashboardStats({
      month: '2026-10',
      date: '2026-10-01',
    });
    expect(maxInFlight).toBeGreaterThanOrEqual(2);
    expect(dashStats.totalActiveEmployees).toBe(5);

    // Reset and measure ClientRepository.findById
    inFlight = 0;
    maxInFlight = 0;
    const client = await new ClientRepository(spyClient).findById('comp_1');
    expect(maxInFlight).toBe(2);
    expect(client?.active_employee_count).toBe(3);
    expect(client?.employee_count).toBe(3);
  });

  it('propagates failure cleanly when any parallel query rejects', async () => {
    const db = getDatabaseClient();
    const origExecute = db.execute.bind(db);

    const failingClient = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'execute') {
          return async (stmt: any) => {
            const sql = typeof stmt === 'string' ? stmt : stmt?.sql || '';
            if (sql.includes('FROM salary_structures')) {
              throw new Error('Simulated parallel salary_structures read failure');
            }
            if (sql.includes('FROM daily_attendance')) {
              throw new Error('Simulated parallel daily_attendance read failure');
            }
            return origExecute(stmt);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    }) as Client;

    await expect(new SalaryRepository(failingClient).getKPIs()).rejects.toThrow(
      'Simulated parallel salary_structures read failure'
    );

    await expect(
      new AttendanceRepository(failingClient).getAttendanceDashboardStats({
        month: '2026-10',
        date: '2026-10-01',
      })
    ).rejects.toThrow('Simulated parallel daily_attendance read failure');

    await expect(
      new AttendanceRepository(failingClient).listDailyRecordsPaginated({
        month: '2026-10',
        limit: 10,
        offset: 0,
      })
    ).rejects.toThrow('Simulated parallel daily_attendance read failure');
  });

  it('preserves deterministic ordering and pagination across parallel count + data queries', async () => {
    const db = getDatabaseClient();
    const empRepo = new EmployeeRepository(db);
    const attRepo = new AttendanceRepository(db);
    const salRepo = new SalaryRepository(db);

    const empPage1 = await empRepo.list({ limit: 2, offset: 0, sortBy: 'code' });
    const empPage2 = await empRepo.list({ limit: 2, offset: 2, sortBy: 'code' });
    const empPage3 = await empRepo.list({ limit: 2, offset: 4, sortBy: 'code' });
    expect(empPage1.total).toBe(5);
    expect(empPage2.total).toBe(5);
    expect([...empPage1.employees, ...empPage2.employees, ...empPage3.employees].map((e) => e.name)).toEqual([
      'Delta Worker',
      'Epsilon Worker',
      'Alpha Worker',
      'Beta Worker',
      'Gamma Worker',
    ]);

    const attAll = await attRepo.listDailyRecordsPaginated({ month: '2026-10', limit: 10, offset: 0 });
    const attP1 = await attRepo.listDailyRecordsPaginated({ month: '2026-10', limit: 3, offset: 0 });
    const attP2 = await attRepo.listDailyRecordsPaginated({ month: '2026-10', limit: 3, offset: 3 });
    expect(attAll.total).toBe(6);
    expect(attP1.total).toBe(6);
    expect([...attP1.records, ...attP2.records].map((r) => r.id)).toEqual(attAll.records.map((r) => r.id));

    const salP1 = await salRepo.listStructures({ limit: 3, offset: 0 });
    const salP2 = await salRepo.listStructures({ limit: 3, offset: 3 });
    const salAll = await salRepo.listStructures({ limit: 10, offset: 0 });
    expect(salAll.total).toBe(5);
    expect([...salP1.structures, ...salP2.structures].map((s) => s.id)).toEqual(salAll.structures.map((s) => s.id));
  });

  it('enforces company-level isolation and autoPeriod dependency ordering in parallelized APIs & repos', async () => {
    const db = getDatabaseClient();
    const empRepo = new EmployeeRepository(db);
    const salRepo = new SalaryRepository(db);
    const attRepo = new AttendanceRepository(db);

    // Repository isolation
    const scopedEmps = await empRepo.list({ allowedClientIds: ['comp_1'] });
    expect(scopedEmps.total).toBe(3);
    expect(scopedEmps.employees.every((e) => e.current_client_id === 'comp_1')).toBe(true);

    const emptyEmps = await empRepo.list({ allowedClientIds: [] });
    expect(emptyEmps.total).toBe(0);
    expect(emptyEmps.employees).toEqual([]);

    const scopedSals = await salRepo.listStructures({ allowedClientIds: ['comp_2'] });
    expect(scopedSals.total).toBe(2);
    expect(scopedSals.structures.every((s) => s.client_id === 'comp_2')).toBe(true);

    const scopedKpis = await salRepo.getKPIs(undefined, ['comp_2']);
    expect(scopedKpis.totalActiveEmployees).toBe(2);
    expect(scopedKpis.totalConfigured).toBe(2);

    const scopedAtt = await attRepo.getComprehensiveMonthlySummary({
      month: '2026-10',
      allowedClientIds: ['comp_2'],
    });
    expect(scopedAtt).toHaveLength(2);
    expect(scopedAtt.every((e) => e.clientId === 'comp_2')).toBe(true);

    // Route isolation: empty allowedClientIds fails closed (403)
    mockUser = { id: 'u_empty', email: 'empty@test.local', displayName: 'Empty', role: 'hrAdmin', isActive: true, assignedClientIds: [] };
    expect((await getDashboardStats(makeReq('http://localhost/api/v1/dashboard/stats?clientId=comp_1&period=2026-10'))).status).toBe(403);
    expect((await getAttendanceSummary(makeReq('http://localhost/api/v1/attendance/summary?month=2026-10&view=all'))).status).toBe(403);

    // Route isolation: comp_1 scoped manager cannot request comp_2
    mockUser = { id: 'u_c1', email: 'c1@test.local', displayName: 'Paharpur Mgr', role: 'hrAdmin', isActive: true, assignedClientIds: ['comp_1'] };
    expect((await getDashboardStats(makeReq('http://localhost/api/v1/dashboard/stats?clientId=comp_2&period=2026-10'))).status).toBe(403);
    expect((await getAttendanceSummary(makeReq('http://localhost/api/v1/attendance/summary?clientId=comp_2&month=2026-10&view=all'))).status).toBe(403);

    // Authorized comp_1 request with autoPeriod=1 sequentially resolves 2026-10 before fetching Group 2 stats
    const dashRes = await getDashboardStats(makeReq('http://localhost/api/v1/dashboard/stats?clientId=comp_1&autoPeriod=1&period=2026-12'));
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json();
    expect(dashJson.stats.period).toBe('2026-10');
    expect(dashJson.stats.activeEmployees).toBe(3);
    expect(dashJson.stats.totalClients).toBe(1);

    const attRes = await getAttendanceSummary(makeReq('http://localhost/api/v1/attendance/summary?month=2026-10&view=all'));
    expect(attRes.status).toBe(200);
    const attJson = await attRes.json();
    expect(attJson.dashboardStats.totalActiveEmployees).toBe(3);
    expect(attJson.employeesSummary).toHaveLength(3);
  });

  it('keeps transaction-dependent writes sequential and atomic', async () => {
    const db = getDatabaseClient();

    // Verify failing write inside a transaction rolls back earlier statement in the same tx
    const tx = await db.transaction('write');
    try {
      await tx.execute({
        sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
              VALUES ('comp_tx_tmp', 'CC-TX', 'Temp Co', 'C', '999', 'tx@local', 'active', '2026-01-01', '2026-01-01')`,
        args: [],
      });
      // Force FK violation referencing non-existent client
      await tx.execute({
        sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
              VALUES ('emp_tx_bad', 'TXBAD', 'non_existent_client', 'Bad', '2026-01-01', 'Tech', 'Ops', '999', 'active', '2026-01-01', '2026-01-01')`,
        args: [],
      });
      await tx.commit();
      expect.unreachable('Expected FK failure to abort transaction');
    } catch {
      await tx.rollback();
    } finally {
      tx.close();
    }

    const res = await db.execute("SELECT COUNT(*) as cnt FROM client_companies WHERE id = 'comp_tx_tmp'");
    expect(Number(res.rows[0]?.cnt)).toBe(0);
  });
});
