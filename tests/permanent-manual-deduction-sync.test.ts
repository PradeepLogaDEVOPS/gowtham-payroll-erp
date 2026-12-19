import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import { PayrollProcessingEngine } from '../lib/payroll/payrollProcessingEngine';
import { PayslipDocument } from '../components/payroll/PayslipPrintSheet';
import { exportPayrollReportExcel } from '../lib/excel/payrollExport';
import { numberToIndianWords } from '../lib/payroll/calculationService';
import type { PayslipRecord } from '../lib/types/domain';

describe('Permanent Fix — Manual Deductions Auto-Flow to Snapshot, Payslips & Reports (Isolated DB)', () => {
  const srcIsoPath = path.resolve(__dirname, 'recovery_rehearsal_20261128.sqlite');
  const testDbPath = path.resolve(__dirname, 'test_permanent_ded_sync_isolated.sqlite');
  const paharpurClientId = 'comp_1795676712883_t7la6';
  const otherClientId = 'comp_1795676828823_nkww6';
  const period = '2026-09';

  let db: Client;
  let engine: PayrollProcessingEngine;
  let ppe004Id = '';
  let ppe001Id = '';

  beforeAll(async () => {
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
    const src = createClient({ url: `file:${srcIsoPath}` });
    await src.execute(`VACUUM INTO '${testDbPath.replace(/\\/g, '/')}'`);
    src.close();

    process.env.PAYROLL_DB_PATH = testDbPath;
    db = createClient({ url: `file:${testDbPath}` });
    engine = new PayrollProcessingEngine(db);

    const now = new Date().toISOString();
    const exp = new Date(Date.now() + 86400000).toISOString();
    await db.execute({
      sql: `INSERT OR REPLACE INTO user_sessions (token, user_id, expires_at, created_at) VALUES ('tok_perm_admin', 'admin-local', ?, ?)`,
      args: [exp, now],
    });

    const e004 = await db.execute({ sql: `SELECT id FROM employees WHERE current_client_id = ? AND employee_code = 'PPE004'`, args: [paharpurClientId] });
    const e001 = await db.execute({ sql: `SELECT id FROM employees WHERE current_client_id = ? AND employee_code = 'PPE001'`, args: [paharpurClientId] });
    ppe004Id = String(e004.rows[0].id);
    ppe001Id = String(e001.rows[0].id);

    // Clear manual deductions for PPE004 and PPE001 in this isolated copy to test fresh entry -> sync
    await db.execute({
      sql: `DELETE FROM payroll_manual_deductions WHERE client_id = ? AND period = ? AND employee_id IN (?, ?)`,
      args: [paharpurClientId, period, ppe004Id, ppe001Id],
    });
    await engine.createOrUpdateDraftPayrollRun({ clientId: paharpurClientId, period, userEmail: 'test@gowtham.local', allowRecalculate: true });
  });

  afterAll(() => {
    delete process.env.PAYROLL_DB_PATH;
    try { db.close(); } catch {}
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
  });

  function makeReq(body: any) {
    return new NextRequest('http://localhost:3000/api/v1/payroll/deductions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: '__session=tok_perm_admin' },
      body: JSON.stringify(body),
    });
  }

  it('1-7. Missing stays pending; Uniform 800, Advance 1000, Room 500, Emp LWF 10 auto-sync without double-counting; edit & zero confirm audit', async () => {
    const { POST } = await import('../app/api/v1/payroll/deductions/route');

    // 7. Missing deduction -> remains Pending
    const preSnap = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    const pre004 = preSnap!.rows.find((r) => r.employeeCode === 'PPE004')!;
    expect(pre004.deductionsComplete).toBe(false);
    expect(pre004.uniform).toBe(0);
    const baseNet = pre004.netPay; // 7337

    // 1. Enter Uniform ₹800 -> automatically syncs snapshot & payslip
    const r1 = await POST(makeReq({
      clientId: paharpurClientId, employeeId: ppe004Id, period,
      uniform: 800, advance: 0, room: 0, lwf: 0, employerLwf: 0,
      reason: 'Uniform issue', approvalStatus: 'approved',
    }));
    expect(r1.status).toBe(200);
    const j1 = await r1.json();
    expect(j1.syncResult.synced).toBe(true);

    const s1 = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    const p1 = s1!.rows.find((r) => r.employeeCode === 'PPE004')!;
    expect(p1.uniform).toBe(800);
    expect(p1.totalDeductions).toBe(1971);
    expect(p1.netPay).toBe(baseNet - 800);

    // 2. Enter Advance ₹1,000 -> net pay decreases by ₹1,000
    const r2 = await POST(makeReq({
      clientId: paharpurClientId, employeeId: ppe004Id, period,
      uniform: 800, advance: 1000, room: 0, lwf: 0, employerLwf: 0,
      reason: 'Advance recovery', approvalStatus: 'approved',
    }));
    expect(r2.status).toBe(200);
    const s2 = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    const p2 = s2!.rows.find((r) => r.employeeCode === 'PPE004')!;
    expect(p2.advance).toBe(1000);
    expect(p2.netPay).toBe(baseNet - 1800);

    // 3. Enter Room ₹500 and Employee LWF ₹10 -> both appear correctly
    const r3 = await POST(makeReq({
      clientId: paharpurClientId, employeeId: ppe004Id, period,
      uniform: 800, advance: 1000, room: 500, lwf: 10, employerLwf: 20,
      reason: 'Room & LWF', approvalStatus: 'approved',
    }));
    expect(r3.status).toBe(200);
    const s3 = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    const p3 = s3!.rows.find((r) => r.employeeCode === 'PPE004')!;
    expect(p3.room).toBe(500);
    expect(p3.lwf).toBe(10);
    expect(p3.emprLwf).toBe(20);
    expect(p3.totalDeductions).toBe(1171 + 800 + 1000 + 500 + 10);
    expect(p3.netPay).toBe(baseNet - 2310);

    // 4 & 5. Edit deduction (Uniform 800 -> 500) & repeated save -> no double-counting, no duplicate rows
    const r4 = await POST(makeReq({
      clientId: paharpurClientId, employeeId: ppe004Id, period,
      uniform: 500, advance: 1000, room: 500, lwf: 10, employerLwf: 20,
      reason: 'Adjusted uniform', approvalStatus: 'approved',
    }));
    expect(r4.status).toBe(200);
    const r4Dup = await POST(makeReq({
      clientId: paharpurClientId, employeeId: ppe004Id, period,
      uniform: 500, advance: 1000, room: 500, lwf: 10, employerLwf: 20,
      rejectDuplicate: true,
    }));
    expect(r4Dup.status).toBe(409);

    const s4 = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    const p4 = s4!.rows.find((r) => r.employeeCode === 'PPE004')!;
    expect(p4.uniform).toBe(500);
    expect(p4.totalDeductions).toBe(1171 + 500 + 1000 + 500 + 10);

    const pmdCnt = await db.execute({ sql: `SELECT COUNT(1) as c FROM payroll_manual_deductions WHERE client_id = ? AND employee_id = ? AND period = ?`, args: [paharpurClientId, ppe004Id, period] });
    expect(Number(pmdCnt.rows[0].c)).toBe(1);

    // 6. Explicit zero confirmation for PPE001 -> zero displayed & audited
    const r6 = await POST(makeReq({
      action: 'confirm_zero_bulk', explicitConfirmation: true,
      clientId: paharpurClientId, period, employeeIds: [ppe001Id],
      reason: 'Explicit zero confirm PPE001',
    }));
    expect(r6.status).toBe(200);
    const s6 = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    const p001 = s6!.rows.find((r) => r.employeeCode === 'PPE001')!;
    expect(p001.deductionsComplete).toBe(true);
    expect(p001.uniform).toBe(0);
  });

  it('8-12. All 8 components sum to Total Deductions, Net Pay = Earnings - Deductions, Report/Payslip parity, isolation, and Validated invalidation + Finalized lock', async () => {
    const snap = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    const rows = snap!.rows;

    // 8 & 9. Sum of 8 components & Net Pay across all 156 employees + Dashboard run totals
    let sumDed = 0;
    let sumNet = 0;
    for (const r of rows) {
      const eightSum = r.empPf + r.empEsi + r.professionalTax + r.canteen + r.uniform + r.advance + r.room + r.lwf;
      expect(eightSum).toBe(r.totalDeductions);
      expect(Math.round(r.totalEarnings - r.totalDeductions)).toBe(r.netPay);
      sumDed += r.totalDeductions;
      sumNet += r.netPay;
    }
    expect(Math.round((snap!.run.total_deductions_paise || 0) / 100)).toBe(sumDed);
    expect(Math.round((snap!.run.total_net_payable_paise || 0) / 100)).toBe(sumNet);

    // 10. Payslip HTML & Excel Report parity for PPE004
    const p004 = rows.find((r) => r.employeeCode === 'PPE004')!;
    const ps: PayslipRecord = {
      id: `ps_${snap!.run.id}_${p004.employeeId}`, payrollRunId: snap!.run.id, payrollPeriod: period,
      employeeId: p004.employeeId, employeeCode: p004.employeeCode, employeeName: p004.employeeName,
      companyId: p004.clientId, companyName: p004.clientName, department: p004.department, designation: p004.designation,
      attendanceSummary: { totalDays: 30, presentDays: p004.presentDays, halfDays: p004.halfDays, paidLeaves: 0, absentDays: p004.absentDays, unpaidLeaves: 0, holidays: p004.holidays, weeklyOffs: p004.weeklyOffs, payableDays: p004.payableDays, otHours: p004.otHours },
      salaryStructureSnapshot: {} as any,
      earnings: [{ code: 'BASIC', name: 'Earned Basic', fixedAmount: p004.earnedBasic, earnedAmount: p004.earnedBasic }],
      deductions: [
        { code: 'PF', name: 'Employee PF (12%)', amount: p004.empPf },
        { code: 'ESI', name: 'Employee ESI (0.75%)', amount: p004.empEsi },
        { code: 'PT', name: 'Professional Tax', amount: p004.professionalTax },
        { code: 'CANTEEN', name: 'Canteen', amount: p004.canteen },
        { code: 'UNIFORM', name: 'Uniform', amount: p004.uniform },
        { code: 'ADVANCE', name: 'Advance', amount: p004.advance },
        { code: 'ROOM', name: 'Room', amount: p004.room },
        { code: 'LWF', name: 'Employee LWF', amount: p004.lwf },
      ],
      employerContributions: [], grossSalary: p004.actualGross, earnedGross: p004.totalEarnings,
      totalDeductions: p004.totalDeductions, netPayable: p004.netPay, netPayableWords: numberToIndianWords(p004.netPay),
      employerCost: p004.totalCtc, status: 'draft', statusLabel: 'draft', isDraftPreview: true,
      generatedAt: new Date().toISOString(), generatedBy: 'test',
    };
    const html = renderToStaticMarkup(React.createElement(PayslipDocument, { payslip: ps, isPrintPage: true }));
    expect(html).toContain('500.00');
    expect(html).toContain('1,000.00');
    expect(html).toContain('10.00');

    const blob = await exportPayrollReportExcel({ type: 'deductions', rows, companyName: 'Paharpur', period });
    const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
    const aoa = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    const xlRow = aoa.find((r) => r[1] === 'PPE004');
    expect(Number(xlRow?.[7])).toBe(p004.uniform);
    expect(Number(xlRow?.[8])).toBe(p004.advance);
    expect(Number(xlRow?.[9])).toBe(p004.room);
    expect(Number(xlRow?.[10])).toBe(p004.lwf);
    expect(Number(xlRow?.[11])).toBe(p004.totalDeductions);

    // 11. Company & period isolation
    const oct = await engine.previewCompanyPayroll({ clientId: paharpurClientId, period: '2026-10' });
    expect(oct.summary.deductionCompletion.deductionsComplete).toBe(0);
    const oth = await engine.previewCompanyPayroll({ clientId: otherClientId, period });
    expect(oth.summary.deductionCompletion.deductionsComplete).toBe(0);

    // 12a. Validated run invalidates back to draft on manual deduction update
    const val = await engine.transitionPayrollRunStatus({
      runId: snap!.run.id, action: 'validate', userId: 'admin-local', userEmail: 'admin@gowtham.local', userRole: 'superAdmin',
    });
    expect(val?.run.workflowStage).toBe('Validated');

    const { POST } = await import('../app/api/v1/payroll/deductions/route');
    const editValidated = await POST(makeReq({
      clientId: paharpurClientId, employeeId: ppe004Id, period,
      uniform: 800, advance: 0, room: 0, lwf: 0, employerLwf: 0,
      reason: 'Restore 800 on validated run', approvalStatus: 'approved',
    }));
    expect(editValidated.status).toBe(200);
    expect((await editValidated.json()).syncResult.invalidatedValidation).toBe(true);
    const afterInv = await engine.getPayrollRunSnapshot({ runId: snap!.run.id });
    expect(afterInv?.run.workflowStage).toBe('draft');

    // 12b. Finalized payroll rejects all deduction changes (409)
    await db.execute({ sql: `UPDATE payroll_runs SET status = 'finalized' WHERE id = ?`, args: [snap!.run.id] });
    const editFin = await POST(makeReq({
      clientId: paharpurClientId, employeeId: ppe004Id, period,
      uniform: 999, advance: 0, room: 0, lwf: 0, employerLwf: 0,
    }));
    expect(editFin.status).toBe(409);

    // 12c. Missing employee snapshots -> workflowStage must be 'Snapshot Missing – Recovery Required' and finalize blocked
    await db.execute({ sql: `UPDATE payroll_runs SET status = 'readyForReview' WHERE id = ?`, args: [snap!.run.id] });
    await db.execute({ sql: `DELETE FROM payroll_employee_details WHERE payroll_run_id = ?`, args: [snap!.run.id] });
    const missingSnap = await engine.getPayrollRunSnapshot({ runId: snap!.run.id });
    expect(missingSnap?.run.snapshotMissing).toBe(true);
    expect(missingSnap?.run.workflowStage).toBe('Snapshot Missing – Recovery Required');
    await expect(
      engine.transitionPayrollRunStatus({
        runId: snap!.run.id, action: 'finalize', userId: 'admin-local', userEmail: 'admin@gowtham.local', userRole: 'superAdmin',
      })
    ).rejects.toThrow();
  });
});
