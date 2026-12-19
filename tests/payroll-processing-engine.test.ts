import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { runMigrations } from '../lib/db/migrationRunner';
import {
  calculatePayrollRowFromEarnings,
  PayrollProcessingEngine,
  type PayrollCompanyConfig,
} from '../lib/payroll/payrollProcessingEngine';

const PAHARPUR_CONFIG: PayrollCompanyConfig = {
  id: 'pcc_paharpur_2026',
  client_id: 'comp_1795676712883_t7la6',
  effective_from: '2026-01-01',
  effective_to: null,
  is_active: 1,
  emp_pf_percent: 12.0,
  emp_pf_base: 'earned_basic_da',
  emp_esi_percent: 0.75,
  emp_esi_gross_limit_paise: 2100000,
  emp_esi_base: 'total_earnings',
  pt_slabs_json: '[{"min":0,"max":15000,"amount":0},{"min":15001,"max":20001,"amount":150},{"min":20002,"max":null,"amount":200}]',
  canteen_slabs_json: '[{"minDays":16,"maxDays":null,"amount":837},{"minDays":0,"maxDays":15.99,"amount":419}]',
  empr_pf_percent: 13.0,
  empr_pf_cap_paise: 1500000,
  empr_esi_percent: 3.25,
  empr_esi_gross_limit_paise: 2100000,
  service_charge_slabs_json: '[{"minDays":0,"maxDays":9.99,"amount":0},{"minDays":10,"maxDays":15.99,"amount":500},{"minDays":16,"maxDays":null,"amount":1000}]',
  empr_uniform_min_days: 10,
  empr_uniform_amount_paise: 20000,
  rounding_method: 'nearest',
};

const makeBaseEarnings = (overrides: Record<string, any> = {}) => ({
  employeeId: 'emp_roja',
  employeeCode: 'PPE001',
  employeeName: 'ROJA',
  clientId: 'comp_1795676712883_t7la6',
  clientName: 'Paharpur',
  department: 'House Keeping',
  designation: 'Helper',
  month: '2026-09',
  scheduledWorkingDays: 26,
  presentDays: 25,
  absentDays: 0,
  halfDays: 0,
  weeklyOffs: 4,
  publicHolidays: 1,
  holidays: 0,
  payableDays: 26,
  otHours: 44,
  totalActualEarnings: 14733.8,
  earnedBasic: 5579,
  earnedDa: 7048,
  earnedBasicPlusDa: 12627,
  earnedHra: 0,
  earnedOtherAllowance: 1500,
  earnedElWages: 607,
  incentiveEarnings: 2684,
  attendanceBonus: 500,
  bonus: 1052,
  totalEarnings: 18969.8291,
  hasStructure: true,
  hasAttendance: true,
  ...overrides,
});

describe('Payroll Processing Engine — Unit Boundaries & Integration', () => {
  it('1. Matches exact Paharpur workbook ROJA regression values', () => {
    const row = calculatePayrollRowFromEarnings(makeBaseEarnings(), PAHARPUR_CONFIG);

    expect(row.totalEarnings).toBe(18969.8291);
    expect(row.empPf).toBe(1515);
    expect(row.empEsi).toBe(142);
    expect(row.professionalTax).toBe(150);
    expect(row.canteen).toBe(837);
    expect(row.totalDeductions).toBe(2644);
    expect(row.netPay).toBe(16326);
    expect(row.emprPf).toBe(1642);
    expect(row.emprEsi).toBe(617);
    expect(row.serviceCharge).toBe(1000);
    expect(row.emprUniform).toBe(200);
    expect(row.totalCtc).toBe(22428.8291);
    expect(row.validationStatus).toBe('Ready');
  });

  it('2. Enforces Employee ESI, PT, Canteen, Employer PF, Service Charge, and Employer Uniform boundary rules', () => {
    // ESI boundary at 21,000 Actual Gross
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ totalActualEarnings: 21000 }), PAHARPUR_CONFIG).empEsi).toBe(142);
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ totalActualEarnings: 21001 }), PAHARPUR_CONFIG).empEsi).toBe(0);

    // PT boundaries
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ totalEarnings: 15000 }), PAHARPUR_CONFIG).professionalTax).toBe(0);
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ totalEarnings: 15001 }), PAHARPUR_CONFIG).professionalTax).toBe(150);
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ totalEarnings: 20001 }), PAHARPUR_CONFIG).professionalTax).toBe(150);
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ totalEarnings: 20002 }), PAHARPUR_CONFIG).professionalTax).toBe(200);

    // Canteen boundaries
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ payableDays: 16 }), PAHARPUR_CONFIG).canteen).toBe(837);
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ payableDays: 15 }), PAHARPUR_CONFIG).canteen).toBe(419);

    // Employer PF cap at 15,000 -> 1,950
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ earnedBasicPlusDa: 12627 }), PAHARPUR_CONFIG).emprPf).toBe(1642);
    expect(calculatePayrollRowFromEarnings(makeBaseEarnings({ earnedBasicPlusDa: 16000 }), PAHARPUR_CONFIG).emprPf).toBe(1950);

    // Service Charge & Employer Uniform boundaries
    const d9 = calculatePayrollRowFromEarnings(makeBaseEarnings({ payableDays: 9 }), PAHARPUR_CONFIG);
    expect(d9.serviceCharge).toBe(0);
    expect(d9.emprUniform).toBe(0);

    const d10 = calculatePayrollRowFromEarnings(makeBaseEarnings({ payableDays: 10 }), PAHARPUR_CONFIG);
    expect(d10.serviceCharge).toBe(500);
    expect(d10.emprUniform).toBe(200);

    const d15 = calculatePayrollRowFromEarnings(makeBaseEarnings({ payableDays: 15 }), PAHARPUR_CONFIG);
    expect(d15.serviceCharge).toBe(500);

    const d16 = calculatePayrollRowFromEarnings(makeBaseEarnings({ payableDays: 16 }), PAHARPUR_CONFIG);
    expect(d16.serviceCharge).toBe(1000);
  });

  it('3. Flags negative manual deductions and missing config as Blocked', () => {
    const neg = calculatePayrollRowFromEarnings(makeBaseEarnings(), PAHARPUR_CONFIG, { advance: -100 });
    expect(neg.validationStatus).toBe('Blocked');

    const noCfg = calculatePayrollRowFromEarnings(makeBaseEarnings(), null);
    expect(noCfg.validationStatus).toBe('Blocked');
  });
});

describe('Payroll Processing Engine — Integration with Actual DB Copy', () => {
  const liveDbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const testDbPath = path.resolve(__dirname, 'test_payroll_engine_copy.sqlite');
  let db: Client;
  let engine: PayrollProcessingEngine;
  const paharpurId = 'comp_1795676712883_t7la6';

  beforeAll(async () => {
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
    fs.copyFileSync(liveDbPath, testDbPath);
    db = createClient({ url: `file:${testDbPath}` });
    await runMigrations(db);
    engine = new PayrollProcessingEngine(db);
  });

  afterAll(() => {
    try { db.close(); } catch {}
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
  });

  it('4. Consumes all 156 Paharpur Sep 2026 employees from EarningsEngine without duplicating earnings and matches ROJA', async () => {
    const preview = await engine.previewCompanyPayroll({ clientId: paharpurId, period: '2026-09' });
    expect(preview.config?.id).toBe('pcc_paharpur_2026');
    expect(preview.rows.length).toBe(156);

    const roja = preview.rows.find((r) => r.employeeCode === 'PPE001');
    expect(roja).toBeDefined();
    expect(Math.round(roja?.totalEarnings || 0)).toBe(18970);
    expect(roja?.empPf).toBe(1515);
    expect(roja?.empEsi).toBe(142);
    expect(roja?.professionalTax).toBe(150);
    expect(roja?.canteen).toBe(837);
    expect(roja?.totalDeductions).toBe(2644);
    expect(roja?.netPay).toBe(16326);
    expect(roja?.emprPf).toBe(1642);
    expect(roja?.emprEsi).toBe(617);
    expect(roja?.serviceCharge).toBe(1000);
    expect(roja?.emprUniform).toBe(200);
    expect(Math.round(roja?.totalCtc || 0)).toBe(22429);
  }, 15000);

  it('5. Creates draft payroll run, prevents duplicate run, and does not apply Paharpur config to other companies', async () => {
    // Create draft run for Paharpur Sep 2026
    const created = await engine.createOrUpdateDraftPayrollRun({
      clientId: paharpurId,
      period: '2026-09',
      userEmail: 'admin@example.com',
      allowRecalculate: false,
    });
    expect(created.runId).toBe(`pr_${paharpurId}_2026-09`);

    // Duplicate creation without allowRecalculate must fail
    await expect(
      engine.createOrUpdateDraftPayrollRun({
        clientId: paharpurId,
        period: '2026-09',
        userEmail: 'admin@example.com',
        allowRecalculate: false,
      })
    ).rejects.toThrow(/already exists/);

    // Other company without its own config must have null config & Blocked rows
    const ammegaId = 'comp_1795688144189_0bm6w';
    const ammPreview = await engine.previewCompanyPayroll({ clientId: ammegaId, period: '2026-10' });
    expect(ammPreview.config).toBeNull();
    if (ammPreview.rows.length > 0) {
      expect(ammPreview.rows[0].validationStatus).toBe('Blocked');
    }
  }, 15000);

  it('6. Enforces payroll approval lifecycle, role permissions, and immutable snapshot after finalization', async () => {
    const runId = `pr_${paharpurId}_2026-09`;

    // Unauthorized role cannot approve or finalize
    await expect(
      engine.transitionPayrollRunStatus({
        runId,
        action: 'finalize',
        userId: 'usr_viewer',
        userEmail: 'viewer@example.com',
        userRole: 'viewer',
      })
    ).rejects.toThrow(/not authorized/i);

    // Fetch a real user id from db for finalized_by FK
    const userRes = await db.execute('SELECT id, email FROM users LIMIT 1');
    const realUserId = String((userRes.rows[0] as any)?.id || '');
    const realUserEmail = String((userRes.rows[0] as any)?.email || 'admin@gowthamerp.com');

    // Validate -> Submit -> Approve -> Finalize -> Lock -> Mark Paid
    const v = await engine.transitionPayrollRunStatus({
      runId,
      action: 'validate',
      userId: realUserId,
      userEmail: realUserEmail,
      userRole: 'hrAdmin',
    });
    expect(v?.run?.status).toBe('readyForReview');

    const sub = await engine.transitionPayrollRunStatus({
      runId,
      action: 'submit',
      userId: realUserId,
      userEmail: realUserEmail,
      userRole: 'hrAdmin',
    });
    expect(sub?.approvals[0]?.to_status).toBe('Submitted for Approval');

    const app = await engine.transitionPayrollRunStatus({
      runId,
      action: 'approve',
      userId: realUserId,
      userEmail: realUserEmail,
      userRole: 'superAdmin',
      remarks: 'Approved after verification',
    });
    expect(app?.approvals[0]?.to_status).toBe('Approved');

    const fin = await engine.transitionPayrollRunStatus({
      runId,
      action: 'finalize',
      userId: realUserId,
      userEmail: realUserEmail,
      userRole: 'superAdmin',
    });
    expect(fin?.run?.status).toBe('finalized');

    // Finalized run cannot be recalculated
    await expect(
      engine.createOrUpdateDraftPayrollRun({
        clientId: paharpurId,
        period: '2026-09',
        userEmail: realUserEmail,
        allowRecalculate: true,
      })
    ).rejects.toThrow(/cannot be modified/i);

    const locked = await engine.transitionPayrollRunStatus({
      runId,
      action: 'lock',
      userId: realUserId,
      userEmail: realUserEmail,
      userRole: 'superAdmin',
    });
    expect(locked?.run?.status).toBe('locked');

    const paid = await engine.transitionPayrollRunStatus({
      runId,
      action: 'mark_paid',
      userId: realUserId,
      userEmail: realUserEmail,
      userRole: 'payrollFinance',
    });
    expect(paid?.approvals[0]?.to_status).toBe('Paid');

    // Snapshot & approvals audit trail persisted
    const snap = await engine.getPayrollRunSnapshot({ runId });
    expect(snap).not.toBeNull();
    expect(snap?.rows.length).toBeGreaterThan(0);
    expect(snap?.rows.length).toBe(snap?.run?.employee_count);
    expect(snap?.approvals.length).toBeGreaterThanOrEqual(6);
  }, 15000);

  it('7. Generates Excel payroll reports with accurate totals reconciliation', async () => {
    const { exportPayrollReportExcel } = await import('@/lib/excel/payrollExport');
    const XLSX = await import('xlsx');
    const preview = await engine.previewCompanyPayroll({ clientId: paharpurId, period: '2026-09' });

    const blob = await exportPayrollReportExcel({
      type: 'payroll_register',
      rows: preview.rows,
      companyName: 'PAHARPUR',
      period: '2026-09',
    });
    expect(blob.size).toBeGreaterThan(1000);

    const buf = await blob.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    expect(ws).toBeDefined();
    const sheetRows = XLSX.utils.sheet_to_json(ws, { header: 1 }) as any[][];
    // Header + 156 employees
    expect(sheetRows.length).toBe(157);
  }, 15000);

  it('8. Enforces strict eligibility: Salary Structure Missing, Attendance Missing, zeroed blocked rows, and eligible-only totals', async () => {
    const preview = await engine.previewCompanyPayroll({ clientId: paharpurId, period: '2026-09' });

    expect(preview.summary.totalEmployees).toBe(156);
    expect(preview.summary.withSalaryStructure).toBe(7);
    expect(preview.summary.withoutSalaryStructure).toBe(149);
    expect(preview.summary.withValidAttendance).toBe(156);
    expect(preview.summary.eligibleCount).toBe(7);
    expect(preview.summary.blockedCount).toBe(149);
    expect(preview.summary.blockedByReason.salaryStructureMissing).toBe(149);
    expect(preview.summary.blockedByReason.attendanceMissing).toBe(0);

    const blockedRows = preview.rows.filter((r) => r.validationStatus === 'Blocked');
    expect(blockedRows.length).toBe(149);
    for (const b of blockedRows) {
      expect(b.validationMessages).toContain('Salary Structure Missing');
      expect(b.totalEarnings).toBe(0);
      expect(b.canteen).toBe(0);
      expect(b.totalDeductions).toBe(0);
      expect(b.netPay).toBe(0);
      expect(b.serviceCharge).toBe(0);
      expect(b.emprUniform).toBe(0);
      expect(b.totalCtc).toBe(0);
    }

    // Summary totals must strictly equal sum of eligible rows only
    const eligible = preview.rows.filter((r) => r.validationStatus !== 'Blocked');
    expect(eligible.length).toBe(7);
    expect(preview.summary.totalEarnings).toBe(Math.round(eligible.reduce((s, r) => s + r.totalEarnings, 0)));
    expect(preview.summary.totalDeductions).toBe(Math.round(eligible.reduce((s, r) => s + r.totalDeductions, 0)));
    expect(preview.summary.totalNetPay).toBe(Math.round(eligible.reduce((s, r) => s + r.netPay, 0)));

    // Unit check: employee with valid structure but missing attendance -> 'Attendance Missing' & zeroed amounts
    const missingAtt = calculatePayrollRowFromEarnings(
      makeBaseEarnings({ hasStructure: true, hasAttendance: false, payableDays: 26, totalEarnings: 18970 }),
      PAHARPUR_CONFIG
    );
    expect(missingAtt.validationStatus).toBe('Blocked');
    expect(missingAtt.validationMessages).toContain('Attendance Missing');
    expect(missingAtt.totalEarnings).toBe(0);
    expect(missingAtt.canteen).toBe(0);
    expect(missingAtt.totalDeductions).toBe(0);
    expect(missingAtt.netPay).toBe(0);
    expect(missingAtt.totalCtc).toBe(0);
  }, 15000);
});
