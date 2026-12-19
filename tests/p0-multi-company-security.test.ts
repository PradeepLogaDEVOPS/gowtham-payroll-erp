import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createClient, type Client } from '@libsql/client';

const SCRATCH_DB_PATH = path.resolve(
  'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\p0_security_test.sqlite'
);

// Point sqlite.ts to isolated scratch DB before importing route handlers
process.env.PAYROLL_DB_PATH = SCRATCH_DB_PATH;

let mockUser: any = null;
vi.mock('@/lib/auth/session', () => ({
  sessionService: {
    validateSession: vi.fn(async () => mockUser),
  },
}));

import {
  AuthError,
  requireClientAccess,
  resolveAuthorizedClientIds,
} from '@/lib/auth/serverAuth';
import { GET as getClients } from '@/app/api/v1/clients/route';
import { GET as getPayrollRuns } from '@/app/api/v1/payroll/runs/route';
import { GET as getSalaryEarnings } from '@/app/api/v1/salary/earnings/route';
import {
  GET as getMonthlyInputs,
  POST as postMonthlyInputs,
  DELETE as deleteMonthlyInputs,
} from '@/app/api/v1/salary/monthly-inputs/route';

function makeReq(url: string, method = 'GET', body?: any): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      cookie: '__session=test-token',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe('P0-A: Fail-Closed Multi-Company Access Security', () => {
  let db: Client;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.executeMultiple(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        contact_person TEXT,
        phone TEXT,
        email TEXT,
        address TEXT,
        gstin TEXT,
        contract_start_date TEXT,
        contract_end_date TEXT,
        billing_details TEXT,
        status TEXT DEFAULT 'active',
        employee_id_prefix TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT NOT NULL,
        old_code TEXT,
        current_client_id TEXT NOT NULL,
        name TEXT NOT NULL,
        designation TEXT,
        department TEXT,
        status TEXT DEFAULT 'active',
        date_of_joining TEXT,
        relieving_date TEXT,
        spot_resignation_date TEXT
      );
      CREATE TABLE salary_structures (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        effective_from TEXT NOT NULL,
        basic_paise INTEGER DEFAULT 0,
        da_paise INTEGER DEFAULT 0,
        hra_paise INTEGER DEFAULT 0,
        other_allowance_paise INTEGER DEFAULT 0,
        el_wages_paise INTEGER DEFAULT 0,
        total_actual_earnings_paise INTEGER DEFAULT 0,
        gross_salary_paise INTEGER DEFAULT 0,
        rate_per_day_paise INTEGER DEFAULT 0,
        incentive_rate_per_hour_paise INTEGER DEFAULT 0,
        version INTEGER DEFAULT 1,
        is_active INTEGER DEFAULT 1
      );
      CREATE TABLE salary_component_definitions (
        id TEXT PRIMARY KEY,
        client_id TEXT,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT,
        calc_type TEXT,
        formula_expression TEXT,
        is_overridable INTEGER DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        sort_order INTEGER DEFAULT 0
      );
      CREATE TABLE salary_component_formula_versions (
        id TEXT PRIMARY KEY,
        component_code TEXT NOT NULL,
        version INTEGER DEFAULT 1,
        formula_name TEXT,
        formula_text TEXT,
        formula_definition_json TEXT,
        client_scope TEXT,
        is_active INTEGER DEFAULT 1,
        effective_from TEXT,
        effective_to TEXT,
        created_at TEXT
      );
      CREATE TABLE monthly_salary_inputs (
        id TEXT PRIMARY KEY,
        month TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        client_id TEXT,
        component_code TEXT NOT NULL,
        master_amount_paise INTEGER DEFAULT 0,
        override_amount_paise INTEGER DEFAULT 0,
        remarks TEXT,
        created_by TEXT,
        created_at TEXT,
        updated_at TEXT,
        UNIQUE(month, employee_id, component_code)
      );
      CREATE TABLE monthly_earnings_records (
        id TEXT PRIMARY KEY,
        month TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        client_id TEXT,
        actual_basic_paise INTEGER DEFAULT 0,
        actual_da_paise INTEGER DEFAULT 0,
        actual_hra_paise INTEGER DEFAULT 0,
        actual_other_allowance_paise INTEGER DEFAULT 0,
        actual_el_wages_paise INTEGER DEFAULT 0,
        total_actual_earnings_paise INTEGER DEFAULT 0,
        applicable_working_days REAL DEFAULT 26,
        eligible_paid_days REAL DEFAULT 26,
        earned_basic_paise INTEGER DEFAULT 0,
        earned_da_paise INTEGER DEFAULT 0,
        earned_hra_paise INTEGER DEFAULT 0,
        earned_other_allowance_paise INTEGER DEFAULT 0,
        earned_el_wages_paise INTEGER DEFAULT 0,
        attendance_bonus_paise INTEGER DEFAULT 0,
        incentive_paise INTEGER DEFAULT 0,
        bonus_paise INTEGER DEFAULT 0,
        total_earnings_paise INTEGER DEFAULT 0,
        status TEXT DEFAULT 'draft',
        remarks TEXT,
        rate_per_day_paise INTEGER DEFAULT 0,
        incentive_rate_per_hour_paise INTEGER DEFAULT 0,
        incentive_hours REAL DEFAULT 0,
        formula_versions_json TEXT,
        calculation_details_json TEXT,
        is_bonus_overridden INTEGER DEFAULT 0,
        is_incentive_overridden INTEGER DEFAULT 0,
        is_attendance_bonus_overridden INTEGER DEFAULT 0,
        is_other_allowance_overridden INTEGER DEFAULT 0
      );
      CREATE TABLE daily_attendance (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        client_id TEXT,
        date TEXT NOT NULL,
        status TEXT NOT NULL,
        in_time TEXT,
        out_time TEXT,
        is_next_day INTEGER DEFAULT 0,
        working_hours REAL DEFAULT 8,
        regular_hours REAL DEFAULT 8,
        ot_hours REAL DEFAULT 0,
        approved_ot_hours REAL DEFAULT 0
      );
      CREATE TABLE company_work_calendar_configs (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        month TEXT,
        weekly_off_days_json TEXT,
        is_active INTEGER DEFAULT 1
      );
      CREATE TABLE company_work_calendar_holidays (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        date TEXT NOT NULL,
        name TEXT
      );
      CREATE TABLE payroll_runs (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        payroll_period TEXT NOT NULL,
        status TEXT NOT NULL,
        total_gross_paise INTEGER DEFAULT 0,
        total_earned_gross_paise INTEGER DEFAULT 0,
        total_deductions_paise INTEGER DEFAULT 0,
        total_net_payable_paise INTEGER DEFAULT 0,
        total_employer_cost_paise INTEGER DEFAULT 0,
        employee_count INTEGER DEFAULT 1,
        finalized_by TEXT,
        finalized_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE payroll_employee_details (
        id TEXT PRIMARY KEY,
        payroll_run_id TEXT NOT NULL,
        employee_id TEXT NOT NULL
      );

      INSERT INTO client_companies (id, code, name, status) VALUES
        ('comp_1', 'CC-001', 'Paharpur', 'active'),
        ('comp_2', 'CC-002', 'Gowtham Enterprises', 'active');

      INSERT INTO employees (id, employee_code, current_client_id, name, status) VALUES
        ('emp_1', 'PPE001', 'comp_1', 'Paharpur Emp', 'active'),
        ('emp_2', 'GEE001', 'comp_2', 'Gowtham Emp', 'active');

      INSERT INTO daily_attendance (id, employee_id, client_id, date, status) VALUES
        ('att_1', 'emp_1', 'comp_1', '2026-09-01', 'P'),
        ('att_2', 'emp_2', 'comp_2', '2026-09-01', 'P');

      INSERT INTO payroll_runs (id, client_id, payroll_period, status) VALUES
        ('run_1', 'comp_1', '2026-09', 'finalized'),
        ('run_2', 'comp_2', '2026-09', 'finalized');
    `);
  });

  afterAll(async () => {
    db.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {}
  });

  it('unit: requireClientAccess & resolveAuthorizedClientIds fail closed for empty/undefined assignedClientIds', () => {
    for (const role of ['clientManager', 'hrStaff', 'payrollStaff', 'viewer']) {
      const noClients = { id: 'u1', email: 'u@test', name: 'U', role, assignedClientIds: [] } as any;
      const undefClients = { id: 'u2', email: 'u2@test', name: 'U2', role } as any;
      expect(() => requireClientAccess(noClients, 'comp_1')).toThrow(AuthError);
      expect(() => requireClientAccess(undefClients, 'comp_1')).toThrow(AuthError);
      expect(() => resolveAuthorizedClientIds(noClients, 'comp_1')).toThrow(AuthError);
      expect(() => resolveAuthorizedClientIds(noClients, 'all')).toThrow(AuthError);
    }

    const admin = { id: 'sa', email: 'sa@test', name: 'SA', role: 'superAdmin', assignedClientIds: [] } as any;
    expect(() => requireClientAccess(admin, 'comp_1')).not.toThrow();
    expect(resolveAuthorizedClientIds(admin, 'all')).toBeNull();
  });

  it('returns 403 for non-admin with assignedClientIds=[] across all affected endpoints', async () => {
    mockUser = { id: 'u_empty', email: 'empty@test', name: 'Empty', role: 'payrollStaff', assignedClientIds: [] };

    expect((await getClients(makeReq('http://localhost:3001/api/v1/clients'))).status).toBe(403);
    expect((await getClients(makeReq('http://localhost:3001/api/v1/clients?id=comp_1'))).status).toBe(403);
    expect((await getPayrollRuns(makeReq('http://localhost:3001/api/v1/payroll/runs?clientId=all'))).status).toBe(403);
    expect((await getSalaryEarnings(makeReq('http://localhost:3001/api/v1/salary/earnings?month=2026-09'))).status).toBe(403);
    expect((await getMonthlyInputs(makeReq('http://localhost:3001/api/v1/salary/monthly-inputs?month=2026-09'))).status).toBe(403);
    expect(
      (
        await postMonthlyInputs(
          makeReq('http://localhost:3001/api/v1/salary/monthly-inputs', 'POST', {
            month: '2026-09',
            employeeId: 'emp_1',
            componentCode: 'other_allowance',
            overrideAmount: 500,
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await deleteMonthlyInputs(
          makeReq('http://localhost:3001/api/v1/salary/monthly-inputs?month=2026-09&employeeId=emp_1&componentCode=other_allowance', 'DELETE')
        )
      ).status
    ).toBe(403);
  });

  it('isolates non-admin assigned to comp_1 from comp_2 and preserves superAdmin full access', async () => {
    mockUser = { id: 'u_c1', email: 'c1@test', name: 'C1', role: 'payrollStaff', assignedClientIds: ['comp_1'] };

    // Clients GET returns only comp_1
    const cRes = await getClients(makeReq('http://localhost:3001/api/v1/clients'));
    expect(cRes.status).toBe(200);
    const cBody = await cRes.json();
    expect(cBody.clients.map((c: any) => c.id)).toEqual(['comp_1']);
    expect((await getClients(makeReq('http://localhost:3001/api/v1/clients?id=comp_2'))).status).toBe(403);

    // Payroll runs GET with clientId=all returns only comp_1 runs
    const rRes = await getPayrollRuns(makeReq('http://localhost:3001/api/v1/payroll/runs?clientId=all'));
    expect(rRes.status).toBe(200);
    const rBody = await rRes.json();
    expect(rBody.runs.map((r: any) => r.client_id)).toEqual(['comp_1']);
    expect((await getPayrollRuns(makeReq('http://localhost:3001/api/v1/payroll/runs?clientId=comp_2'))).status).toBe(403);

    // Salary earnings GET without clientId returns only comp_1
    const eRes = await getSalaryEarnings(makeReq('http://localhost:3001/api/v1/salary/earnings?month=2026-09'));
    expect(eRes.status).toBe(200);
    const eBody = await eRes.json();
    expect(eBody.results.every((r: any) => r.clientId === 'comp_1')).toBe(true);

    // Monthly inputs GET/POST/DELETE blocked on comp_2, allowed on comp_1
    const mRes = await getMonthlyInputs(makeReq('http://localhost:3001/api/v1/salary/monthly-inputs?month=2026-09'));
    expect(mRes.status).toBe(200);
    const mBody = await mRes.json();
    expect(mBody.inputs.every((i: any) => i.clientId === 'comp_1')).toBe(true);

    expect(
      (
        await postMonthlyInputs(
          makeReq('http://localhost:3001/api/v1/salary/monthly-inputs', 'POST', {
            month: '2026-09',
            employeeId: 'emp_2',
            componentCode: 'other_allowance',
            overrideAmount: 100,
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await deleteMonthlyInputs(
          makeReq('http://localhost:3001/api/v1/salary/monthly-inputs?month=2026-09&employeeId=emp_2&componentCode=other_allowance', 'DELETE')
        )
      ).status
    ).toBe(403);

    // Super Admin sees both companies
    mockUser = { id: 'sa', email: 'sa@test', name: 'SA', role: 'superAdmin', assignedClientIds: [] };
    const saClients = await (await getClients(makeReq('http://localhost:3001/api/v1/clients'))).json();
    expect(saClients.clients).toHaveLength(2);
    const saRuns = await (await getPayrollRuns(makeReq('http://localhost:3001/api/v1/payroll/runs?clientId=all'))).json();
    expect(saRuns.runs).toHaveLength(2);
  });
});
