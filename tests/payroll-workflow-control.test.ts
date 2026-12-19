import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as XLSX from 'xlsx';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { PayrollProcessingEngine } from '../lib/payroll/payrollProcessingEngine';
import { runMigrations } from '../lib/db/migrationRunner';

describe('Enterprise Payroll Workflow, Explicit Deduction Completion, PF/ESI & State Machine (Isolated DB)', () => {
  const fixtureDbPath = 'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\recovery_rehearsal_final_20261128.sqlite';
  const testDbPath = path.resolve(__dirname, 'test_payroll_workflow_isolated.sqlite');
  const xlsxPath = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');
  const paharpurClientId = 'comp_1795676712883_t7la6';
  const period = '2026-09';

  let db: Client;
  let engine: PayrollProcessingEngine;
  let adminUserId = 'usr_admin';

  beforeAll(async () => {
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    }

    fs.copyFileSync(fixtureDbPath, testDbPath);
    process.env.PAYROLL_DB_PATH = testDbPath;

    db = createClient({ url: `file:${testDbPath}` });
    await runMigrations(db);
    const uRes = await db.execute(`SELECT id FROM users WHERE role = 'superAdmin' LIMIT 1`);
    if (uRes.rows[0]?.id) adminUserId = String(uRes.rows[0].id);

    // Prepare isolated pre-confirmation Approved snapshot state for Test 1 & Test 3
    const runId = `pr_${paharpurClientId}_${period}`;
    await db.execute({ sql: `DELETE FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`, args: [paharpurClientId, period] });
    await db.execute({ sql: `UPDATE payroll_runs SET status = 'readyForReview' WHERE id = ?`, args: [runId] });
    await db.execute({
      sql: `INSERT INTO payroll_approvals (id, payroll_run_id, action, from_status, to_status, calculation_version, performed_by, performed_at, remarks)
            VALUES ('papp_iso_test_approve', ?, 'approve', 'Submitted for Approval', 'Approved', 1, 'admin@gowtham.local', ?, 'Isolated fixture Approved state')`,
      args: [runId, new Date(Date.now() + 1000).toISOString()],
    });

    engine = new PayrollProcessingEngine(db);
  });

  afterAll(async () => {
    delete process.env.PAYROLL_DB_PATH;
    try {
      db.close();
    } catch {}
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    }
  });

  it('1. Preserves historical Paharpur Sep 2026 snapshot & detects incomplete manual deductions', async () => {
    const existing = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    expect(existing).not.toBeNull();
    expect(existing!.rows.length).toBe(156);
    expect(existing!.run.workflowStage).toBe('Approved');

    const preview = await engine.previewCompanyPayroll({ clientId: paharpurClientId, period });
    expect(preview.rows.length).toBe(156);
    expect(preview.summary.deductionCompletion.totalEmployees).toBe(156);
    expect(preview.summary.deductionCompletion.earningsComplete).toBe(156);
    // Only 1 employee had an existing manual deduction row in the historical DB (without is_confirmed=1 until migrated/confirmed)
    expect(preview.summary.deductionCompletion.pendingConfirmations).toBeGreaterThanOrEqual(155);
  });

  it('2. Reconciles all 156 Paharpur Sep 2026 PF (12%), ESI (0.75%), PT, Employer PF/ESI against source Excel', async () => {
    const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
    const paysheet = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Paysheet'], { header: 1, defval: '' });
    const xlByGe3p = new Map<string, any>();
    for (let i = 2; i < paysheet.length; i++) {
      const r = paysheet[i];
      const ge3p = String(r[1] || '').trim().toUpperCase();
      if (!ge3p.startsWith('GE3P')) continue;
      xlByGe3p.set(ge3p, {
        empPf: Number(r[31] || 0),
        empEsi: Number(r[32] || 0),
        pt: Number(r[33] || 0),
        canteen: Number(r[34] || 0),
        uniform: Number(r[35] || 0),
        advance: Number(r[36] || 0),
        room: Number(r[37] || 0),
        lwf: Number(r[38] || 0),
        totalDed: Number(r[39] || 0),
        netPay: Number(r[40] || 0),
        emprPf: Number(r[41] || 0),
        emprEsi: Number(r[42] || 0),
      });
    }
    expect(xlByGe3p.size).toBe(156);

    const empRes = await db.execute({
      sql: `SELECT id, employee_code, old_code FROM employees WHERE current_client_id = ?`,
      args: [paharpurClientId],
    });
    const oldCodeById = new Map(empRes.rows.map((r: any) => [String(r.id), String(r.old_code || '').toUpperCase()]));

    const preview = await engine.previewCompanyPayroll({ clientId: paharpurClientId, period });
    let sumPf = 0;
    let sumEsi = 0;
    let sumPt = 0;
    let sumEmprPf = 0;
    let sumEmprEsi = 0;

    for (const row of preview.rows) {
      const ge3p = oldCodeById.get(row.employeeId) || '';
      const xl = xlByGe3p.get(ge3p);
      expect(xl).toBeDefined();
      expect(row.empPf).toBe(xl.empPf);
      expect(row.empEsi).toBe(xl.empEsi);
      expect(row.professionalTax).toBe(xl.pt);
      expect(row.emprPf).toBe(xl.emprPf);
      expect(row.emprEsi).toBe(xl.emprEsi);
      sumPf += row.empPf;
      sumEsi += row.empEsi;
      sumPt += row.professionalTax;
      sumEmprPf += row.emprPf;
      sumEmprEsi += row.emprEsi;
    }

    expect(sumPf).toBe(217389);
    expect(sumEsi).toBe(17533);
    expect(sumPt).toBe(15850);
    expect(sumEmprPf).toBe(234743);
    expect(sumEmprEsi).toBe(75979);
  });

  it('3. Blocks validation/submission when manual deductions are incomplete, then passes after Excel deductions + explicit zero confirmation + canteen override', async () => {
    // Reset test run in isolated DB to Draft so we can test the full state machine cleanly
    const runId = `pr_${paharpurClientId}_${period}`;
    await db.execute({ sql: `DELETE FROM payroll_approvals WHERE payroll_run_id = ?`, args: [runId] });
    await db.execute({ sql: `UPDATE payroll_runs SET status = 'draft' WHERE id = ?`, args: [runId] });
    await db.execute({
      sql: `INSERT INTO payroll_approvals (id, payroll_run_id, action, from_status, to_status, calculation_version, performed_by, performed_at, remarks)
            VALUES ('papp_test_init', ?, 'started', NULL, 'draft', 1, 'test@gowtham.local', '2026-11-28T00:00:00Z', 'Isolated test reset')`,
      args: [runId],
    });

    // 3a. Earnings complete, deductions incomplete -> validate yields Validation Required, submit blocked
    const valFail = await engine.transitionPayrollRunStatus({
      runId,
      action: 'validate',
      userId: 'usr_admin',
      userEmail: 'admin@gowtham.local',
      userRole: 'superAdmin',
    });
    expect(valFail?.run.workflowStage).toBe('Validation Required');

    await expect(
      engine.transitionPayrollRunStatus({
        runId,
        action: 'submit',
        userId: 'usr_admin',
        userEmail: 'admin@gowtham.local',
        userRole: 'superAdmin',
      })
    ).rejects.toThrow(/Validated/);

    // 3b. Import exact Excel manual deductions + canteen override for PPE038 + explicit zero confirmation for remaining employees in isolated DB
    const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
    const paysheet = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Paysheet'], { header: 1, defval: '' });
    const xlByGe3p = new Map<string, any>();
    for (let i = 2; i < paysheet.length; i++) {
      const r = paysheet[i];
      const ge3p = String(r[1] || '').trim().toUpperCase();
      if (!ge3p.startsWith('GE3P')) continue;
      xlByGe3p.set(ge3p, {
        canteen: Number(r[34] || 0),
        uniform: Number(r[35] || 0),
        advance: Number(r[36] || 0),
        room: Number(r[37] || 0),
        lwf: Number(r[38] || 0),
        totalDed: Number(r[39] || 0),
        netPay: Number(r[40] || 0),
      });
    }

    const emps = await db.execute({
      sql: `SELECT id, employee_code, old_code FROM employees WHERE current_client_id = ? AND status != 'archived'`,
      args: [paharpurClientId],
    });

    const now = new Date().toISOString();
    for (const emp of emps.rows as any[]) {
      const xl = xlByGe3p.get(String(emp.old_code || '').toUpperCase());
      const canteenOverridePaise = emp.employee_code === 'PPE038' ? 0 : null;
      await db.execute({
        sql: `INSERT INTO payroll_manual_deductions (
                id, client_id, employee_id, period,
                uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                canteen_override_paise, canteen_override_reason,
                reason, entered_by, approval_status, approved_by, approved_at,
                is_confirmed, confirmed_by, confirmed_at, source, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'Test import', 'admin@gowtham.local', 'approved', 'admin@gowtham.local', ?, 1, 'admin@gowtham.local', ?, 'excel_import', ?, ?)
              ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
                uniform_paise = excluded.uniform_paise,
                advance_paise = excluded.advance_paise,
                room_paise = excluded.room_paise,
                lwf_paise = excluded.lwf_paise,
                canteen_override_paise = excluded.canteen_override_paise,
                canteen_override_reason = excluded.canteen_override_reason,
                is_confirmed = 1,
                confirmed_by = excluded.confirmed_by,
                confirmed_at = excluded.confirmed_at,
                approval_status = 'approved',
                updated_at = excluded.updated_at`,
        args: [
          `pmd_${paharpurClientId}_${emp.id}_${period}`,
          paharpurClientId,
          emp.id,
          period,
          Math.round(xl.uniform * 100),
          Math.round(xl.advance * 100),
          Math.round(xl.room * 100),
          Math.round(xl.lwf * 100),
          canteenOverridePaise,
          canteenOverridePaise !== null ? 'Authorized exemption per Sep 2026 paysheet' : null,
          now,
          now,
          now,
          now,
        ],
      });
    }

    // Now preview should be 156/156 complete and match Excel Total Deductions (445,095) and Net Pay (20,12,997)
    const completePreview = await engine.previewCompanyPayroll({ clientId: paharpurClientId, period });
    expect(completePreview.summary.deductionCompletion.deductionsComplete).toBe(156);
    expect(completePreview.summary.deductionCompletion.pendingConfirmations).toBe(0);
    expect(completePreview.summary.totalDeductions).toBe(445095);
    expect(completePreview.summary.totalNetPay).toBe(2012997);

    // 3c. Validate -> Validated
    const validated = await engine.transitionPayrollRunStatus({
      runId,
      action: 'validate',
      userId: 'usr_admin',
      userEmail: 'admin@gowtham.local',
      userRole: 'superAdmin',
    });
    expect(validated?.run.workflowStage).toBe('Validated');

    // Finalize before submit/approve -> blocked
    await expect(
      engine.transitionPayrollRunStatus({
        runId,
        action: 'finalize',
        userId: 'usr_admin',
        userEmail: 'admin@gowtham.local',
        userRole: 'superAdmin',
      })
    ).rejects.toThrow(/Approved/);

    // 3d. Submit -> Submitted for Approval
    const submitted = await engine.transitionPayrollRunStatus({
      runId,
      action: 'submit',
      userId: 'usr_hr',
      userEmail: 'hr@gowtham.local',
      userRole: 'hrAdmin',
    });
    expect(submitted?.run.workflowStage).toBe('Submitted for Approval');

    // Unauthorized role (hrAdmin) trying to approve -> blocked
    await expect(
      engine.transitionPayrollRunStatus({
        runId,
        action: 'approve',
        userId: 'usr_hr',
        userEmail: 'hr@gowtham.local',
        userRole: 'hrAdmin',
      })
    ).rejects.toThrow(/not authorized/);

    // 3e. Reject -> Rejected, then re-validate & re-submit
    const rejected = await engine.transitionPayrollRunStatus({
      runId,
      action: 'reject',
      userId: 'usr_fin',
      userEmail: 'finance@gowtham.local',
      userRole: 'payrollFinance',
      remarks: 'Verify PPE038 canteen exemption',
    });
    expect(rejected?.run.workflowStage).toBe('Rejected');

    await engine.transitionPayrollRunStatus({
      runId,
      action: 'validate',
      userId: 'usr_hr',
      userEmail: 'hr@gowtham.local',
      userRole: 'hrAdmin',
    });
    await engine.transitionPayrollRunStatus({
      runId,
      action: 'submit',
      userId: 'usr_hr',
      userEmail: 'hr@gowtham.local',
      userRole: 'hrAdmin',
    });

    // 3f. Approve (payrollFinance) -> Approved
    const approved = await engine.transitionPayrollRunStatus({
      runId,
      action: 'approve',
      userId: 'usr_fin',
      userEmail: 'finance@gowtham.local',
      userRole: 'payrollFinance',
      remarks: 'Approved after verification',
    });
    expect(approved?.run.workflowStage).toBe('Approved');

    // 3g. Finalize -> Finalized (immutable snapshot)
    const finalized = await engine.transitionPayrollRunStatus({
      runId,
      action: 'finalize',
      userId: adminUserId,
      userEmail: 'finance@gowtham.local',
      userRole: 'payrollFinance',
    });
    expect(finalized?.run.status).toBe('finalized');
    expect(finalized?.run.workflowStage).toBe('Finalized');
    expect(finalized?.rows.length).toBe(156);

    // Verify approval & rejection history preserved (not overwritten)
    const approvalStages = (finalized?.approvals || []).map((a: any) => a.to_status);
    expect(approvalStages).toContain('Rejected');
    expect(approvalStages).toContain('Approved');
    expect(approvalStages).toContain('Finalized');

    // Verify all 8 deduction components & netPay in finalized snapshot reconcile identically with run aggregates
    const snapSum = (finalized?.rows || []).reduce(
      (acc: any, r: any) => {
        const dedSum = r.empPf + r.empEsi + r.professionalTax + r.canteen + r.uniform + r.advance + r.room + r.lwf;
        expect(dedSum).toBe(r.totalDeductions);
        expect(Math.round(r.totalEarnings - r.totalDeductions)).toBe(r.netPay);
        acc.ded += r.totalDeductions;
        acc.net += r.netPay;
        return acc;
      },
      { ded: 0, net: 0 }
    );
    expect(snapSum.ded).toBe(445095);
    expect(snapSum.net).toBe(2012997);
    expect(Math.round((finalized?.run.total_deductions_paise || 0) / 100)).toBe(445095);
    expect(Math.round((finalized?.run.total_net_payable_paise || 0) / 100)).toBe(2012997);

    // Verify PPE001..PPE005 regression rows including PPE004 Uniform ₹800 end-to-end
    const byCode = new Map((finalized?.rows || []).map((r: any) => [r.employeeCode, r]));
    const ppe004 = byCode.get('PPE004');
    expect(Math.round(ppe004.totalEarnings * 100) / 100).toBe(8507.89);
    expect(ppe004.empPf).toBe(688);
    expect(ppe004.empEsi).toBe(64);
    expect(ppe004.professionalTax).toBe(0);
    expect(ppe004.canteen).toBe(419);
    expect(ppe004.uniform).toBe(800);
    expect(ppe004.advance).toBe(0);
    expect(ppe004.room).toBe(0);
    expect(ppe004.lwf).toBe(0);
    expect(ppe004.totalDeductions).toBe(1971);
    expect(ppe004.netPay).toBe(6537);

    for (const code of ['PPE001', 'PPE002', 'PPE003', 'PPE005']) {
      const r = byCode.get(code);
      expect(r).toBeDefined();
      expect(r.deductionsComplete).toBe(true);
      expect(Math.round(r.totalEarnings - r.totalDeductions)).toBe(r.netPay);
    }

    // Recalculate draft after finalization -> blocked
    await expect(
      engine.createOrUpdateDraftPayrollRun({
        clientId: paharpurClientId,
        period,
        userEmail: 'admin@gowtham.local',
        allowRecalculate: true,
      })
    ).rejects.toThrow(/already finalized/);
  });

  it('4. Enforces company and period isolation for manual deductions', async () => {
    // Another period (2026-10) must NOT inherit 2026-09 manual deductions
    const octPreview = await engine.previewCompanyPayroll({ clientId: paharpurClientId, period: '2026-10' });
    for (const r of octPreview.rows) {
      expect(r.deductionsComplete).toBe(false);
      expect(r.uniform).toBe(0);
      expect(r.advance).toBe(0);
      expect(r.room).toBe(0);
    }
  });
});
