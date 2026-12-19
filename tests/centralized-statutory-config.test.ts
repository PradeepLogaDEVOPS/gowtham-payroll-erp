import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const TEST_DB_PATH = path.join(os.tmpdir(), `central_stat_cfg_${Date.now()}.sqlite`);
process.env.PAYROLL_DB_PATH = TEST_DB_PATH;

let mockUser: any = {
  id: 'u_super',
  email: 'admin@gowtham.local',
  role: 'superAdmin',
  assignedClientIds: [],
  isActive: true,
};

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
import { runMigrations } from '@/lib/db/migrationRunner';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';
import { invalidateEarningsLedgerCache } from '@/lib/salary/earningsEngine';
import { POST as postStatutory } from '@/app/api/v1/payroll/statutory-config/route';
import { POST as postDeductions } from '@/app/api/v1/payroll/deductions/route';

function makeJsonReq(url: string, body: unknown, method = 'POST'): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { cookie: '__session=test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Centralized Statutory Configuration, Validation & Scale Benchmarks', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await runMigrations(db);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
            VALUES (?, ?, 'hash', 'Admin', 'superAdmin', 1, ?, ?)`,
      args: ['u_super', 'admin@gowtham.local', now, now],
    });

    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES
              ('comp_cc1', 'CC-001', 'Ammega Pattravakkam', 'Contact 1', '9000000001', 'c1@test.local', 'active', ?, ?),
              ('comp_cc2', 'CC-002', 'Ammega Poonamalae', 'Contact 2', '9000000002', 'c2@test.local', 'active', ?, ?)`,
      args: [now, now, now, now],
    });

    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
            VALUES ('emp_cc2_1', 'AMPON001', 'comp_cc2', 'B. DEENA', '2025-01-01', 'Worker', 'Despatch', '9000000001', 'active', ?, ?)`,
      args: [now, now],
    });
  });

  afterAll(() => {
    try {
      getDatabaseClient()?.close();
    } catch {}
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(TEST_DB_PATH + suffix)) fs.unlinkSync(TEST_DB_PATH + suffix);
      } catch {}
    }
  });

  it('enforces RBAC, effective-date statutory resolution, overlap rejection, and audit logging', async () => {
    // Non-authorized role cannot edit statutory config
    mockUser = { id: 'u_hr', email: 'hr@test.local', role: 'hrAdmin', assignedClientIds: ['comp_cc2'], isActive: true };
    const denied = await postStatutory(
      makeJsonReq('http://localhost/api/v1/payroll/statutory-config', {
        name: 'Unauthorized',
        effectiveFrom: '2026-01-01',
        pfWageCeiling: 15000,
        pfEmployeePercent: 12,
        emprEpfPercent: 3.67,
        emprEpsPercent: 8.33,
        emprEdliPercent: 0.5,
        emprAdminPercent: 0.5,
        esiWageLimit: 21000,
        esiEmployeePercent: 0.75,
        esiEmployerPercent: 3.25,
        reason: 'Test',
      })
    );
    expect(denied.status).toBe(403);

    // SuperAdmin creates historical (Jan-Sep 16) and revised (Sep 17+) statutory configs
    mockUser = { id: 'u_super', email: 'admin@gowtham.local', role: 'superAdmin', assignedClientIds: [], isActive: true };
    const resV1 = await postStatutory(
      makeJsonReq('http://localhost/api/v1/payroll/statutory-config', {
        name: 'Statutory Pre-Sep17 2026',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-09-16',
        pfWageCeiling: 15000,
        pfEmployeePercent: 12,
        emprEpfPercent: 3.67,
        emprEpsPercent: 8.33,
        emprEpsCap: 15000,
        emprEdliPercent: 0.5,
        emprAdminPercent: 0.5,
        esiWageLimit: 21000,
        esiEmployeePercent: 0.75,
        esiEmployerPercent: 3.25,
        reason: 'Pre-revision statutory ceiling',
      })
    );
    expect(resV1.status).toBe(201);

    // Overlapping date range rejected with 409
    const resOverlap = await postStatutory(
      makeJsonReq('http://localhost/api/v1/payroll/statutory-config', {
        name: 'Overlap',
        effectiveFrom: '2026-06-01',
        pfWageCeiling: 25000,
        pfEmployeePercent: 12,
        emprEpfPercent: 3.67,
        emprEpsPercent: 8.33,
        emprEdliPercent: 0.5,
        emprAdminPercent: 0.5,
        esiWageLimit: 21000,
        esiEmployeePercent: 0.75,
        esiEmployerPercent: 3.25,
        reason: 'Overlap test',
      })
    );
    expect(resOverlap.status).toBe(409);

    // Non-overlapping Sep 17+ statutory ceiling ₹25,000 succeeds
    const resV2 = await postStatutory(
      makeJsonReq('http://localhost/api/v1/payroll/statutory-config', {
        name: 'Statutory S.O. 5109(E) Sep 2026',
        effectiveFrom: '2026-09-17',
        pfWageCeiling: 25000,
        pfEmployeePercent: 12,
        emprEpfPercent: 3.67,
        emprEpsPercent: 8.33,
        emprEpsCap: 25000,
        emprEdliPercent: 0.5,
        emprAdminPercent: 0.5,
        esiWageLimit: 21000,
        esiEmployeePercent: 0.75,
        esiEmployerPercent: 3.25,
        reason: 'Gazette S.O. 5109(E)',
      })
    );
    expect(resV2.status).toBe(201);

    // Verify audit logs written
    const db = getDatabaseClient();
    const audits = await db.execute({ sql: `SELECT COUNT(*) as c FROM audit_logs WHERE module = 'payroll_statutory_config'`, args: [] });
    expect(Number(audits.rows[0].c)).toBe(2);

    // Verify CC-002 resolves central statutory config WITHOUT needing payroll_company_configs
    const engine = new PayrollProcessingEngine(db);
    const previewCentral = await engine.previewCompanyPayroll({ clientId: 'comp_cc2', period: '2026-10' });
    expect(previewCentral.configSnapshot.central?.pf_wage_ceiling_paise).toBe(2500000);
    expect(previewCentral.configSnapshot.source).toBe('central');

    // Add salary structure + attendance + 9 manual deduction/contribution fields for emp_cc2_1
    const now = new Date().toISOString();
    await db.execute({
      sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, basic_paise, da_paise, hra_paise, total_actual_earnings_paise, effective_from, effective_from_date, status, is_active, version, created_at, updated_at)
            VALUES ('sal_cc2_1', 'emp_cc2_1', 'comp_cc2', 'monthly_fixed', 2000000, 2000000, 1200000, 400000, 400000, 2000000, '2026-01-01', '2026-01-01', 'active', 1, 1, ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, created_at, updated_at)
            VALUES ('att_cc2_1', 'emp_cc2_1', 'comp_cc2', '2026-10-01', 'P', 8, 8, 0, ?, ?)`,
      args: [now, now],
    });

    const resDed = await postDeductions(
      makeJsonReq('http://localhost/api/v1/payroll/deductions', {
        clientId: 'comp_cc2',
        employeeId: 'emp_cc2_1',
        period: '2026-10',
        professionalTax: 200,
        canteen: 350,
        uniform: 100,
        advance: 500,
        room: 250,
        lwf: 20,
        employerLwf: 40,
        serviceCharge: 600,
        employerUniform: 150,
        reason: 'Manual entry test',
      })
    );
    expect(resDed.status).toBe(200);

    invalidateEarningsLedgerCache();
    const previewManual = await engine.previewCompanyPayroll({ clientId: 'comp_cc2', period: '2026-10' });
    const row = previewManual.rows[0];
    expect(row.validationMessages).toEqual([]);
    expect(row.validationStatus).toBe('Ready');
    expect(row.professionalTax).toBe(200);
    expect(row.canteen).toBe(350);
    expect(row.uniform).toBe(100);
    expect(row.advance).toBe(500);
    expect(row.room).toBe(250);
    expect(row.lwf).toBe(20);
    expect(row.serviceCharge).toBe(600);
    expect(row.emprUniform).toBe(150);
    expect(row.empPf).toBeGreaterThan(0);
    expect(row.empEsi).toBeGreaterThan(0);
    expect(row.emprPf).toBe(0);
    expect(row.emprEsi).toBe(0);

    // Verify missing manual deduction rows default all 9 fields to ₹0 and do NOT block payroll
    await db.execute({ sql: `DELETE FROM payroll_manual_deductions WHERE employee_id = 'emp_cc2_1'`, args: [] });
    invalidateEarningsLedgerCache();
    const previewDefaultZero = await engine.previewCompanyPayroll({ clientId: 'comp_cc2', period: '2026-10' });
    const rowZero = previewDefaultZero.rows[0];
    expect(rowZero.validationStatus).not.toBe('Blocked');
    expect(rowZero.professionalTax).toBe(0);
    expect(rowZero.canteen).toBe(0);
    expect(rowZero.uniform).toBe(0);
    expect(rowZero.advance).toBe(0);
    expect(rowZero.room).toBe(0);
    expect(rowZero.lwf).toBe(0);
    expect(rowZero.serviceCharge).toBe(0);
    expect(rowZero.emprUniform).toBe(0);
    expect(rowZero.empPf).toBeGreaterThan(0);
    expect(rowZero.empEsi).toBeGreaterThan(0);
    expect(rowZero.emprPf).toBe(0);
    expect(rowZero.emprEsi).toBe(0);

    // Historical period (2026-08) resolves ₹15,000 ceiling
    const snapAug = await engine.getEffectiveConfigSnapshot('comp_cc2', '2026-08');
    expect(snapAug.central?.pf_wage_ceiling_paise).toBe(1500000);

    // Period with 0 rows in payroll_configurations & payroll_company_configs (2025-12) uses built-in PF/ESI fallback without blocking
    await db.execute({
      sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, created_at, updated_at)
            VALUES ('att_cc2_dec', 'emp_cc2_1', 'comp_cc2', '2025-12-01', 'P', 8, 8, 0, ?, ?)`,
      args: [now, now],
    });
    invalidateEarningsLedgerCache();
    const previewBuiltIn = await engine.previewCompanyPayroll({ clientId: 'comp_cc2', period: '2025-12' });
    expect(previewBuiltIn.configSnapshot.source).toBe('built_in');
    expect(previewBuiltIn.config?.emp_pf_percent).toBe(12);
    expect(previewBuiltIn.config?.emp_pf_base).toBe('earned_basic_da');
    expect(previewBuiltIn.config?.emp_esi_percent).toBe(0.75);
    expect(previewBuiltIn.config?.emp_esi_gross_limit_paise).toBe(2100000);
    expect(previewBuiltIn.config?.empr_pf_percent).toBe(0);
    expect(previewBuiltIn.config?.empr_esi_percent).toBe(0);
    expect(previewBuiltIn.rows[0].validationStatus).not.toBe('Blocked');
    expect(previewBuiltIn.rows[0].empPf).toBeGreaterThan(0);
    expect(previewBuiltIn.rows[0].empEsi).toBeGreaterThan(0);
  });

  it('benchmarks 100, 500, 872, and 1000 employees with zero per-employee configuration queries', async () => {
    const db = getDatabaseClient();
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT OR REPLACE INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES ('comp_bench', 'CC-099', 'Benchmark Co', 'Mgr', '9000000099', 'b@test.local', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT OR REPLACE INTO payroll_company_configs (
              id, client_id, effective_from, is_active,
              pt_slabs_json, canteen_slabs_json, service_charge_slabs_json,
              empr_uniform_min_days, empr_uniform_amount_paise, rounding_method, created_at, updated_at
            ) VALUES ('pcc_bench', 'comp_bench', '2026-01-01', 1, '[{"min":0,"max":null,"amount":200}]', '[{"minDays":0,"maxDays":null,"amount":400}]', '[{"minDays":0,"maxDays":null,"amount":500}]', 10, 20000, 'nearest', ?, ?)`,
      args: [now, now],
    });

    const engine = new PayrollProcessingEngine(db);
    const sizes = [100, 500, 872, 1000];
    let currentInserted = 0;

    for (const targetSize of sizes) {
      for (let i = currentInserted; i < targetSize; i++) {
        const empId = `bench_emp_${i}`;
        const code = `B${String(i).padStart(4, '0')}`;
        const salId = `bench_sal_${i}`;
        await db.execute({
          sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
                VALUES (?, ?, 'comp_bench', ?, '2026-01-01', 'Tech', 'Ops', '9000000000', 'active', ?, ?)`,
          args: [empId, code, `Worker ${i}`, now, now],
        });
        await db.execute({
          sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, basic_paise, da_paise, hra_paise, total_actual_earnings_paise, effective_from, effective_from_date, status, is_active, version, created_at, updated_at)
                VALUES (?, ?, 'comp_bench', 'monthly_fixed', 2000000, 2000000, 1400000, 400000, 200000, 2000000, '2026-01-01', '2026-01-01', 'active', 1, 1, ?, ?)`,
          args: [salId, empId, now, now],
        });
      }
      currentInserted = targetSize;

      // Spy on db.execute to count queries touching payroll_configurations / payroll_company_configs
      let configQueryCount = 0;
      const origExecute = db.execute.bind(db);
      const spy = vi.spyOn(db, 'execute').mockImplementation(async (stmt: any) => {
        const sql = typeof stmt === 'string' ? stmt : stmt?.sql || '';
        if (sql.includes('payroll_configurations') || sql.includes('payroll_company_configs')) {
          configQueryCount += 1;
        }
        return origExecute(stmt);
      });

      const t0 = performance.now();
      const result = await engine.previewCompanyPayroll({ clientId: 'comp_bench', period: '2026-10' });
      const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
      spy.mockRestore();

      expect(result.rows.length).toBe(targetSize);
      // Exactly 1 central config query + 1 company config query = 2 total (0 per-employee!)
      expect(configQueryCount).toBe(2);
      console.log(`[BENCHMARK] employees=${targetSize} duration_ms=${elapsedMs} config_queries=${configQueryCount}`);
    }
  }, 60000);
});
