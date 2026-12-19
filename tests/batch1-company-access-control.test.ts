import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const TEST_DB_PATH = path.join(os.tmpdir(), `batch1_security_${Date.now()}.sqlite`);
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
import { GET as getAttendance, DELETE as deleteAttendance } from '@/app/api/v1/attendance/route';
import { GET as getAttendanceSummary } from '@/app/api/v1/attendance/summary/route';
import { GET as getSalary } from '@/app/api/v1/salary/route';
import { GET as getEmployees } from '@/app/api/v1/employees/route';
import { GET as getDashboardStats } from '@/app/api/v1/dashboard/stats/route';

function makeReq(url: string, method = 'GET'): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { cookie: '__session=test-token' },
  });
}

describe('Batch 1: Company-Level Access Control & Dashboard AutoPeriod', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await initDatabase(db);

    await db.executeMultiple(`
      INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at) VALUES
        ('comp_1', 'CC-001', 'Paharpur', 'Contact 1', '9000000001', 'c1@test.local', 'active', '2026-01-01', '2026-01-01'),
        ('comp_2', 'CC-002', 'Ammega', 'Contact 2', '9000000002', 'c2@test.local', 'active', '2026-01-01', '2026-01-01');

      INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at) VALUES
        ('emp_1', 'PPE001', 'comp_1', 'Paharpur Worker', '2026-01-01', 'Tech', 'Ops', '9000000001', 'active', '2026-01-01', '2026-01-01'),
        ('emp_2', 'AM001', 'comp_2', 'Ammega Worker', '2026-01-01', 'Tech', 'Ops', '9000000002', 'active', '2026-01-01', '2026-01-01');

      INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, created_at, updated_at) VALUES
        ('att_1', 'emp_1', 'comp_1', '2026-10-10', 'P', 8, 8, 0, '2026-10-10', '2026-10-10'),
        ('att_2', 'emp_2', 'comp_2', '2026-10-10', 'P', 8, 8, 0, '2026-10-10', '2026-10-10');

      INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, basic_paise, total_actual_earnings_paise, effective_from, effective_from_date, status, is_active, version, created_at, updated_at) VALUES
        ('sal_1', 'emp_1', 'comp_1', 'monthly_fixed', 1500000, 1500000, 1000000, 1500000, '2026-01-01', '2026-01-01', 'active', 1, 1, '2026-01-01', '2026-01-01'),
        ('sal_2', 'emp_2', 'comp_2', 'monthly_fixed', 1800000, 1800000, 1200000, 1800000, '2026-01-01', '2026-01-01', 'active', 1, 1, '2026-01-01', '2026-01-01');

      INSERT INTO payroll_runs (id, client_id, payroll_period, status, employee_count, total_gross_paise, total_deductions_paise, total_net_payable_paise, created_at, updated_at) VALUES
        ('run_1', 'comp_1', '2026-10', 'finalized', 1, 1500000, 100000, 1400000, '2026-10-31', '2026-10-31');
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

  it('denies non-admin with empty assignedClientIds (403 fail-closed) across attendance, salary, and employees', async () => {
    mockUser = { id: 'u0', email: 'u0@test.local', displayName: 'Empty', role: 'hrAdmin', isActive: true, assignedClientIds: [] };

    expect((await getAttendance(makeReq('http://localhost/api/v1/attendance?month=2026-10'))).status).toBe(403);
    expect((await getAttendance(makeReq('http://localhost/api/v1/attendance?month=2026-10&limit=10&offset=0'))).status).toBe(403);
    expect((await deleteAttendance(makeReq('http://localhost/api/v1/attendance?id=att_2', 'DELETE'))).status).toBe(403);
    expect((await getAttendanceSummary(makeReq('http://localhost/api/v1/attendance/summary?month=2026-10'))).status).toBe(403);
    expect((await getSalary(makeReq('http://localhost/api/v1/salary'))).status).toBe(403);
    expect((await getSalary(makeReq('http://localhost/api/v1/salary?kpis=true'))).status).toBe(403);
    expect((await getSalary(makeReq('http://localhost/api/v1/salary?id=sal_2'))).status).toBe(403);
    expect((await getSalary(makeReq('http://localhost/api/v1/salary?employeeId=emp_2'))).status).toBe(403);
    expect((await getEmployees(makeReq('http://localhost/api/v1/employees'))).status).toBe(403);
    expect((await getEmployees(makeReq('http://localhost/api/v1/employees?codesOnly=true'))).status).toBe(403);
    expect((await getEmployees(makeReq('http://localhost/api/v1/employees?nextCode=true'))).status).toBe(403);
  });

  it('scopes non-admin assigned to comp_1 away from comp_2 across attendance, salary, and employees', async () => {
    mockUser = { id: 'u1', email: 'u1@test.local', displayName: 'C1', role: 'hrAdmin', isActive: true, assignedClientIds: ['comp_1'] };

    // Attendance GET without clientId returns only comp_1
    const attAll = await getAttendance(makeReq('http://localhost/api/v1/attendance?month=2026-10'));
    expect(attAll.status).toBe(200);
    const attBody = await attAll.json();
    expect(attBody.records.map((r: any) => r.client_id)).toEqual(['comp_1']);
    expect((await getAttendance(makeReq('http://localhost/api/v1/attendance?clientId=comp_2&month=2026-10'))).status).toBe(403);
    expect((await deleteAttendance(makeReq('http://localhost/api/v1/attendance?id=att_2', 'DELETE'))).status).toBe(403);

    // Attendance summary without clientId returns only comp_1
    const sumAll = await getAttendanceSummary(makeReq('http://localhost/api/v1/attendance/summary?month=2026-10&view=all'));
    expect(sumAll.status).toBe(200);
    const sumBody = await sumAll.json();
    expect(sumBody.employeesSummary.map((e: any) => e.clientId)).toEqual(['comp_1']);
    expect((await getAttendanceSummary(makeReq('http://localhost/api/v1/attendance/summary?clientId=comp_2&month=2026-10'))).status).toBe(403);

    // Salary GET scoped to comp_1; comp_2 blocked
    const salAll = await getSalary(makeReq('http://localhost/api/v1/salary'));
    expect(salAll.status).toBe(200);
    const salBody = await salAll.json();
    expect(salBody.structures.map((s: any) => s.client_id)).toEqual(['comp_1']);
    const salKpi = await (await getSalary(makeReq('http://localhost/api/v1/salary?kpis=true'))).json();
    expect(salKpi.kpis.totalConfigured).toBe(1);
    expect((await getSalary(makeReq('http://localhost/api/v1/salary?id=sal_2'))).status).toBe(403);
    expect((await getSalary(makeReq('http://localhost/api/v1/salary?employeeId=emp_2'))).status).toBe(403);
    expect((await getSalary(makeReq('http://localhost/api/v1/salary?id=sal_1'))).status).toBe(200);

    // Employees GET scoped to comp_1; comp_2 blocked
    const empList = await (await getEmployees(makeReq('http://localhost/api/v1/employees'))).json();
    expect(empList.employees.map((e: any) => e.current_client_id)).toEqual(['comp_1']);
    const empCodes = await (await getEmployees(makeReq('http://localhost/api/v1/employees?codesOnly=true'))).json();
    expect(empCodes.employeeCodes).toEqual(['PPE001']);
    expect((await getEmployees(makeReq('http://localhost/api/v1/employees?nextCode=true&clientId=comp_2'))).status).toBe(403);
  });

  it('auto-resolves dashboard period in a single request when autoPeriod=1', async () => {
    mockUser = { id: 'sa', email: 'sa@test.local', displayName: 'SA', role: 'superAdmin', isActive: true, assignedClientIds: [] };

    const res = await getDashboardStats(makeReq('http://localhost/api/v1/dashboard/stats?period=2026-12&autoPeriod=1'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.stats.period).toBe('2026-10');
    expect(json.stats.payrollRunCount).toBe(1);
    expect(json.stats.totalGross).toBe(1500000);
  });
});
