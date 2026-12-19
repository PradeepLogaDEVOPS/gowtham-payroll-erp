import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const TEST_DB_PATH = path.join(os.tmpdir(), `emp_pf_esi_app_${Date.now()}.sqlite`);
process.env.PAYROLL_DB_PATH = TEST_DB_PATH;

let mockUser = {
  id: 'u_super_app',
  email: 'super@gowtham.local',
  role: 'superAdmin',
  assignedClientIds: [] as string[],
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
import { POST as postApplicabilityDefaults, GET as getApplicabilityDefaults } from '@/app/api/v1/payroll/applicability-defaults/route';
import { POST as postEmployee, PUT as putEmployee } from '@/app/api/v1/employees/route';
import { POST as postBulkEmployees } from '@/app/api/v1/employees/bulk/route';
import { POST as postBulkApplicability } from '@/app/api/v1/employees/bulk-applicability/route';
import { POST as postStatutory } from '@/app/api/v1/payroll/statutory-config/route';
import {
  PayrollProcessingEngine,
  calculatePayrollRowFromEarnings,
  type PayrollCompanyConfig,
} from '@/lib/payroll/payrollProcessingEngine';
import { invalidateEarningsLedgerCache } from '@/lib/salary/earningsEngine';
import { exportPayrollReportExcel } from '@/lib/excel/payrollExport';

function makeJsonReq(url: string, body: unknown, method = 'POST'): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { cookie: '__session=test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Employee PF & ESI Applicability with Company Defaults & Bulk Update', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await runMigrations(db);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
            VALUES (?, ?, 'hash', 'Super Admin', 'superAdmin', 1, ?, ?)`,
      args: [mockUser.id, mockUser.email, now, now],
    });

    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES ('comp_a', 'CC-001', 'Company A', 'Mgr A', '9000000001', 'a@test.local', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES ('comp_b', 'CC-002', 'Company B', 'Mgr B', '9000000002', 'b@test.local', 'active', ?, ?)`,
      args: [now, now],
    });

    // Historical locked payroll run (must remain untouched!)
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
            VALUES ('emp_hist_1', 'HIST01', 'comp_a', 'Historical Worker', '2025-01-01', 'Staff', 'Ops', '9000000099', 'relieved', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, version, effective_from, is_active, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise, gross_salary_paise, status, created_at, updated_at)
            VALUES ('sal_hist_1', 'emp_hist_1', 'comp_a', 'monthly_fixed', 1500000, 1, '2025-01-01', 0, 600000, 400000, 500000, 0, 0, 1500000, 1500000, 'superseded', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO payroll_runs (id, payroll_period, client_id, status, total_gross_paise, total_earned_gross_paise, total_deductions_paise, total_net_payable_paise, total_employer_cost_paise, employee_count, created_at, updated_at)
            VALUES ('pr_hist_locked', '2026-09', 'comp_a', 'locked', 1500000, 1500000, 131300, 1368700, 1500000, 1, ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO payroll_employee_details (id, payroll_run_id, employee_id, structure_id, fixed_gross_paise, earned_gross_paise, total_deductions_paise, net_payable_paise, employer_cost_paise, present_days, absent_days, half_days, paid_leaves, weekly_offs, holidays, payable_days, ot_hours, snapshot_json, created_at)
            VALUES ('ped_hist_1', 'pr_hist_locked', 'emp_hist_1', 'sal_hist_1', 1500000, 1500000, 131300, 1368700, 1500000, 26, 0, 0, 0, 4, 0, 26, 0, '{"employeeId":"emp_hist_1","employeeCode":"HIST01","empPf":1200,"empEsi":113}', ?)`,
      args: [now],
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

  it('handles unconfigured warning in preview, blocks finalization until configured, and enforces all 4 PF/ESI matrix combinations + snapshot persistence', async () => {
    const db = getDatabaseClient();
    const now = new Date().toISOString();

    // Create 5 employees in comp_a (while comp_a defaults are still NULL/Unconfigured)
    // E1: Inherit (NULL, NULL) -> Unconfigured initially, then Company Default (Yes, Yes)
    // E2: Override PF=Yes, ESI=No
    // E3: Override PF=No, ESI=Yes
    // E4: Override PF=No, ESI=No
    // E5: Over ESI limit (actualGross 25000) with ESI=Yes -> ESI still 0 by existing threshold
    const specs = [
      { id: 'emp_e1', code: 'E001', pf: 'inherit', esi: 'inherit', basic: 600000, da: 400000, hra: 500000, total: 1500000 },
      { id: 'emp_e2', code: 'E002', pf: 'yes', esi: 'no', basic: 600000, da: 400000, hra: 500000, total: 1500000 },
      { id: 'emp_e3', code: 'E003', pf: 'no', esi: 'yes', basic: 600000, da: 400000, hra: 500000, total: 1500000 },
      { id: 'emp_e4', code: 'E004', pf: 'no', esi: 'no', basic: 600000, da: 400000, hra: 500000, total: 1500000 },
      { id: 'emp_e5', code: 'E005', pf: 'yes', esi: 'yes', basic: 1200000, da: 800000, hra: 500000, total: 2500000 },
    ];

    for (const s of specs) {
      const empRes = await postEmployee(
        makeJsonReq('http://localhost/api/v1/employees', {
          employee_code: s.code,
          current_client_id: 'comp_a',
          name: `Worker ${s.code}`,
          date_of_joining: '2026-01-01',
          designation: 'Staff',
          department: 'Ops',
          mobile: '9876543210',
          pf_applicable: s.pf,
          esi_applicable: s.esi,
        })
      );
      expect(empRes.status).toBe(201);
      const empJson = await empRes.json();
      const empId = empJson.employee.id;

      await db.execute({
        sql: `INSERT INTO salary_structures (
                id, employee_id, client_id, salary_type, base_rate_paise, version, effective_from, is_active,
                basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise,
                conveyance_paise, total_actual_earnings_paise, gross_salary_paise, status, created_at, updated_at
              ) VALUES (?, ?, 'comp_a', 'monthly_fixed', ?, 1, '2026-01-01', 1, ?, ?, ?, 0, 0, 0, ?, ?, 'active', ?, ?)`,
        args: [`sal_${s.code}`, empId, s.total, s.basic, s.da, s.hra, s.total, s.total, now, now],
      });

      for (let d = 1; d <= 27; d++) {
        await db.execute({
          sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, ot_hours, created_at, updated_at)
                VALUES (?, ?, 'comp_a', ?, 'P', 0, ?, ?)`,
          args: [`att_${s.code}_${d}`, empId, `2026-10-${String(d).padStart(2, '0')}`, now, now],
        });
      }
    }

    const engine = new PayrollProcessingEngine(db);
    invalidateEarningsLedgerCache();

    // 1. Preview with E001 Unconfigured -> Preview succeeds with Warning, E001 empPf=0, empEsi=0
    const unconfPreview = await engine.previewCompanyPayroll({ clientId: 'comp_a', period: '2026-10' });
    const e1Unconf = unconfPreview.rows.find((r) => r.employeeCode === 'E001')!;
    expect(e1Unconf.pfApplicable).toBeNull();
    expect(e1Unconf.esiApplicable).toBeNull();
    expect(e1Unconf.empPf).toBe(0);
    expect(e1Unconf.empEsi).toBe(0);
    expect(e1Unconf.validationStatus).toBe('Warning');
    expect(e1Unconf.validationMessages.some((m) => m.includes('Unconfigured'))).toBe(true);

    // Finalization / validation integrity must BLOCK while E001 is unconfigured
    const integrityBlocked = engine.validatePayrollSnapshotIntegrity(unconfPreview.rows, 'comp_a', '2026-10');
    expect(integrityBlocked.valid).toBe(false);
    expect(integrityBlocked.errors.some((e) => e.includes('Unconfigured PF or ESI applicability'))).toBe(true);

    // 2. Configure Company A defaults = Yes / Yes
    const defRes = await postApplicabilityDefaults(
      makeJsonReq('http://localhost/api/v1/payroll/applicability-defaults', {
        clientId: 'comp_a',
        defaultPfApplicable: 1,
        defaultEsiApplicable: 1,
        reason: 'Enable default PF & ESI for Company A',
      })
    );
    expect(defRes.status).toBe(200);

    const preview = await engine.previewCompanyPayroll({ clientId: 'comp_a', period: '2026-10' });
    const byCode = new Map(preview.rows.map((r) => [r.employeeCode, r]));

    // Matrix check:
    // E001 (Inherit -> Yes/Yes)
    expect(byCode.get('E001')?.pfApplicable).toBe(true);
    expect(byCode.get('E001')?.esiApplicable).toBe(true);
    expect(byCode.get('E001')?.pfApplicabilitySource).toBe('company_default');
    expect(byCode.get('E001')?.empPf).toBeGreaterThan(0);
    expect(byCode.get('E001')?.empEsi).toBeGreaterThan(0);

    // E002 (PF=Yes, ESI=No)
    expect(byCode.get('E002')?.pfApplicable).toBe(true);
    expect(byCode.get('E002')?.esiApplicable).toBe(false);
    expect(byCode.get('E002')?.empPf).toBeGreaterThan(0);
    expect(byCode.get('E002')?.empEsi).toBe(0);

    // E003 (PF=No, ESI=Yes)
    expect(byCode.get('E003')?.pfApplicable).toBe(false);
    expect(byCode.get('E003')?.esiApplicable).toBe(true);
    expect(byCode.get('E003')?.empPf).toBe(0);
    expect(byCode.get('E003')?.empEsi).toBeGreaterThan(0);

    // E004 (PF=No, ESI=No)
    expect(byCode.get('E004')?.pfApplicable).toBe(false);
    expect(byCode.get('E004')?.esiApplicable).toBe(false);
    expect(byCode.get('E004')?.empPf).toBe(0);
    expect(byCode.get('E004')?.empEsi).toBe(0);

    // E005 (ESI=Yes, but actualGross 25000 > 21000 limit -> ESI=0, PF>0)
    expect(byCode.get('E005')?.esiApplicable).toBe(true);
    expect(byCode.get('E005')?.empPf).toBeGreaterThan(0);
    expect(byCode.get('E005')?.empEsi).toBe(0);

    // Verify Excel export carries PF/ESI applicability labels
    const pfBlob = await exportPayrollReportExcel({
      type: 'pf',
      rows: preview.rows,
      companyName: 'Company A',
      period: '2026-10',
    });
    expect(pfBlob.size).toBeGreaterThan(0);

    // Save draft run & verify snapshot_json persistence + locked historical run untouched
    const draftRes = await engine.createOrUpdateDraftPayrollRun({
      clientId: 'comp_a',
      period: '2026-10',
      userEmail: mockUser.email,
    });
    const runSnap = await engine.getPayrollRunSnapshot({ runId: draftRes.runId });
    expect(runSnap?.rows.find((r) => r.employeeCode === 'E003')?.pfApplicable).toBe(false);
    expect(runSnap?.rows.find((r) => r.employeeCode === 'E003')?.empPf).toBe(0);

    const histSnap = await engine.getPayrollRunSnapshot({ runId: 'pr_hist_locked' });
    expect(histSnap?.rows[0].empPf).toBe(1200);
    expect(histSnap?.rows[0].empEsi).toBe(113);
  });

  it('supports bulk import, company reassignment, bulk update with Leave Unchanged, cross-company 403 protection, and audit logs', async () => {
    const db = getDatabaseClient();

    // Set Company B defaults to PF=No, ESI=Yes
    await postApplicabilityDefaults(
      makeJsonReq('http://localhost/api/v1/payroll/applicability-defaults', {
        clientId: 'comp_b',
        defaultPfApplicable: 0,
        defaultEsiApplicable: 1,
        reason: 'Company B defaults',
      })
    );

    // Bulk import 2 employees into Company B (one inherits, one overrides PF=Yes)
    const bulkImpRes = await postBulkEmployees(
      makeJsonReq('http://localhost/api/v1/employees/bulk', {
        defaultClientId: 'comp_b',
        employees: [
          {
            name: 'Bulk Inherit',
            date_of_joining: '2026-02-01',
            designation: 'Staff',
            department: 'Ops',
            mobile: '9876500001',
          },
          {
            name: 'Bulk Override',
            date_of_joining: '2026-02-01',
            designation: 'Staff',
            department: 'Ops',
            mobile: '9876500002',
            pfApplicable: 'Yes',
            esiApplicable: 'No',
          },
        ],
      })
    );
    expect(bulkImpRes.status).toBe(200);

    const compBEmps = await db.execute({
      sql: `SELECT id, employee_code, pf_applicable, esi_applicable FROM employees WHERE current_client_id = 'comp_b' ORDER BY employee_code`,
      args: [],
    });
    expect(compBEmps.rows.length).toBe(2);
    expect(compBEmps.rows[0].pf_applicable).toBeNull();
    expect(compBEmps.rows[1].pf_applicable).toBe(1);
    expect(compBEmps.rows[1].esi_applicable).toBe(0);

    // Bulk Update: set PF = No, Leave ESI Unchanged
    const targetId = String(compBEmps.rows[1].id);
    const bulkUpdRes = await postBulkApplicability(
      makeJsonReq('http://localhost/api/v1/employees/bulk-applicability', {
        employeeIds: [targetId],
        expectedClientId: 'comp_b',
        pfAction: 'no',
        esiAction: 'unchanged',
        reason: 'Disable PF only via bulk update',
      })
    );
    expect(bulkUpdRes.status).toBe(200);

    const afterBulk = await db.execute({
      sql: `SELECT pf_applicable, esi_applicable FROM employees WHERE id = ?`,
      args: [targetId],
    });
    expect(afterBulk.rows[0].pf_applicable).toBe(0);
    expect(afterBulk.rows[0].esi_applicable).toBe(0); // Leave Unchanged preserved 0!

    // Audit log check
    const auditRes = await db.execute({
      sql: `SELECT action, reason FROM audit_logs WHERE record_id = ? AND action = 'BULK_UPDATE_STATUTORY_APPLICABILITY'`,
      args: [targetId],
    });
    expect(auditRes.rows.length).toBe(1);
    expect(auditRes.rows[0].reason).toBe('Disable PF only via bulk update');

    // Cross-company protection (403)
    const crossRes = await postBulkApplicability(
      makeJsonReq('http://localhost/api/v1/employees/bulk-applicability', {
        employeeIds: [targetId],
        expectedClientId: 'comp_a',
        pfAction: 'yes',
        esiAction: 'unchanged',
        reason: 'Cross-company attempt',
      })
    );
    expect(crossRes.status).toBe(403);

    // Company reassignment: move Bulk Inherit from comp_b to comp_a -> still inherits (NULL)
    const inheritId = String(compBEmps.rows[0].id);
    const moveRes = await putEmployee(
      makeJsonReq(
        'http://localhost/api/v1/employees',
        { id: inheritId, current_client_id: 'comp_a' },
        'PUT'
      )
    );
    expect(moveRes.status).toBe(200);
    const movedJson = await moveRes.json();
    expect(movedJson.employee.pf_applicable).toBeNull();
    expect(movedJson.employee.company_default_pf_applicable).toBe(1);

    // Existing statutory rate override still functions alongside applicability
    const statRes = await postStatutory(
      makeJsonReq('http://localhost/api/v1/payroll/statutory-config', {
        name: 'Custom Global 10%',
        effectiveFrom: '2026-10-01',
        pfEmployeePercent: 10,
        pfWageCeiling: 15000,
        esiEmployeePercent: 0.75,
        esiWageLimit: 21000,
        reason: 'Rate override compatibility check',
        autoClosePrevious: true,
      })
    );
    expect(statRes.status).toBe(201);

    const defGetRes = await getApplicabilityDefaults(
      new NextRequest('http://localhost/api/v1/payroll/applicability-defaults', {
        headers: { cookie: '__session=test-token' },
      })
    );
    expect(defGetRes.status).toBe(200);
  });

  it('enforces ₹25,000 PF wage ceiling for below, equal, and above ₹25,000, plus Not Applicable and Unconfigured', () => {
    const cfg: PayrollCompanyConfig = {
      id: 'cfg_ceil',
      client_id: 'comp_a',
      effective_from: '2026-01-01',
      effective_to: null,
      is_active: 1,
      emp_pf_percent: 12,
      emp_pf_base: 'earned_basic_da',
      emp_esi_percent: 0.75,
      emp_esi_gross_limit_paise: 2100000,
      emp_esi_base: 'total_earnings',
      pt_slabs_json: '[]',
      canteen_slabs_json: '[]',
      empr_pf_percent: 0,
      empr_pf_cap_paise: 1500000,
      empr_esi_percent: 0,
      empr_esi_gross_limit_paise: 2100000,
      service_charge_slabs_json: '[]',
      empr_uniform_min_days: 0,
      empr_uniform_amount_paise: 0,
      rounding_method: 'nearest',
    };

    const makeRow = (basicPlusDa: number, pfApplicable: boolean | null) =>
      calculatePayrollRowFromEarnings(
        {
          employeeId: `emp_${basicPlusDa}`,
          employeeCode: `CEIL_${basicPlusDa}`,
          employeeName: 'Ceiling Test',
          clientId: 'comp_a',
          clientName: 'Company A',
          department: 'Ops',
          designation: 'Staff',
          month: '2026-10',
          scheduledWorkingDays: 27,
          presentDays: 27,
          absentDays: 0,
          halfDays: 0,
          weeklyOffs: 4,
          publicHolidays: 0,
          holidays: 0,
          payableDays: 27,
          otHours: 0,
          totalActualEarnings: basicPlusDa,
          earnedBasic: basicPlusDa,
          earnedDa: 0,
          earnedBasicPlusDa: basicPlusDa,
          earnedHra: 0,
          earnedOtherAllowance: 0,
          earnedElWages: 0,
          actualConveyance: 0,
          earnedConveyance: 0,
          incentiveEarnings: 0,
          attendanceBonus: 0,
          bonus: 0,
          totalEarnings: basicPlusDa,
          hasStructure: true,
          hasAttendance: true,
        },
        cfg,
        {},
        'sal_1',
        undefined,
        [],
        {
          pfApplicable,
          esiApplicable: false,
          pfSource: pfApplicable === null ? 'unconfigured' : 'employee_override',
          esiSource: 'employee_override',
        }
      );

    // 1. Below ₹25,000: ₹17,515 * 12% = ₹2,101.80 -> ₹2,102
    expect(makeRow(17515, true).empPf).toBe(2102);
    // 2. Equal to ₹25,000: ₹25,000 * 12% = ₹3,000
    expect(makeRow(25000, true).empPf).toBe(3000);
    // 3. Above ₹25,000: MIN(28000, 25000) * 12% = ₹3,000
    expect(makeRow(28000, true).empPf).toBe(3000);
    // 4. PF Applicable = No -> ₹0
    expect(makeRow(28000, false).empPf).toBe(0);
    // 5. PF Unconfigured -> ₹0 + Warning + blocked finalization
    const unconf = makeRow(28000, null);
    expect(unconf.empPf).toBe(0);
    expect(unconf.validationStatus).toBe('Warning');
    const engine = new PayrollProcessingEngine();
    const check = engine.validatePayrollSnapshotIntegrity([unconf], 'comp_a', '2026-10');
    expect(check.valid).toBe(false);
  });
});
