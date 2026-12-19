import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import * as XLSX from 'xlsx';
import path from 'path';
import fs from 'fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PayrollProcessingEngine } from '../lib/payroll/payrollProcessingEngine';
import { PayslipDocument } from '../components/payroll/PayslipPrintSheet';
import { exportPayrollReportExcel } from '../lib/excel/payrollExport';
import { numberToIndianWords } from '../lib/payroll/calculationService';
import { getDatabasePath } from '../lib/db/sqlite';
import type { PayslipRecord } from '../lib/types/domain';

describe('Phase 3 — September 2026 Manual Deduction Recovery & Safety Audit (Isolated Recovery DB)', () => {
  const recDbPath = path.resolve(__dirname, 'recovery_rehearsal_20261128.sqlite');
  const forensicDbPath = path.resolve(__dirname, '../backups/forensic_gowtham_erp_20261128_1509.sqlite');
  const xlsxPath = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');
  const paharpurClientId = 'comp_1795676712883_t7la6';
  const otherClientId = 'comp_1795676828823_nkww6';
  const period = '2026-09';

  let db: Client;
  let forensicDb: Client;
  let engine: PayrollProcessingEngine;

  beforeAll(async () => {
    process.env.PAYROLL_DB_PATH = recDbPath;
    db = createClient({ url: `file:${recDbPath}` });
    forensicDb = createClient({ url: `file:${forensicDbPath}` });

    // Apply migration 016 ONLY to isolated recovery DB for canteen_override_paise, is_confirmed, source
    const mig16 = fs.readFileSync(path.resolve(__dirname, '../migrations/016_payroll_workflow_deduction_control.sql'), 'utf8');
    for (const stmt of mig16.split(';').map((s) => s.trim()).filter(Boolean)) {
      const clean = stmt.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').trim();
      if (clean) {
        try {
          await db.execute(clean);
        } catch (err: any) {
          const msg = String(err?.message || '').toLowerCase();
          if (!msg.includes('duplicate column name') && !msg.includes('already exists')) throw err;
        }
      }
    }
    engine = new PayrollProcessingEngine(db);
  });

  afterAll(() => {
    delete process.env.PAYROLL_DB_PATH;
    try { db.close(); } catch {}
    try { forensicDb.close(); } catch {}
  });

  it('1. Enforces Vitest live-DB safety guard when PAYROLL_DB_PATH is unset', () => {
    const saved = process.env.PAYROLL_DB_PATH;
    delete process.env.PAYROLL_DB_PATH;
    try {
      expect(() => getDatabasePath()).toThrow(/Safety guard/);
    } finally {
      process.env.PAYROLL_DB_PATH = saved;
    }
  });

  it('2. Recovers verified Sep 2026 Excel manual deductions + PPE038 canteen override, recalculates Draft, and reconciles all 156 employees', async () => {
    const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
    const paysheet = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Paysheet'], { header: 1, defval: '' });

    const xlByGe3p = new Map<string, any>();
    for (let i = 2; i < paysheet.length; i++) {
      const r = paysheet[i];
      const ge3p = String(r[1] || '').trim().toUpperCase();
      if (!ge3p.startsWith('GE3P')) continue;
      xlByGe3p.set(ge3p, {
        ge3p,
        name: String(r[2] || '').trim(),
        totalEarnings: Number(r[30] || 0),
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
        emprLwf: Number(r[43] || 0),
      });
    }
    expect(xlByGe3p.size).toBe(156);

    const emps = (await db.execute({
      sql: `SELECT id, employee_code, old_code, name FROM employees WHERE current_client_id = ? AND status != 'archived' ORDER BY employee_code`,
      args: [paharpurClientId],
    })).rows as any[];
    expect(emps.length).toBe(156);

    // Inspect forensic DB manual deductions for comparison
    const forensicPmd = (await forensicDb.execute({
      sql: `SELECT employee_id, uniform_paise, advance_paise, room_paise, lwf_paise, reason FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`,
      args: [paharpurClientId, period],
    })).rows as any[];
    const forensicMap = new Map(forensicPmd.map((m) => [String(m.employee_id), m]));

    // Before recovery: verify missing deductions are NOT silently treated as confirmed zero
    const prePreview = await engine.previewCompanyPayroll({ clientId: paharpurClientId, period });
    expect(prePreview.summary.deductionCompletion.deductionsComplete).toBe(0);
    expect(prePreview.summary.deductionCompletion.pendingConfirmations).toBe(156);

    // Safe deduction recovery on isolated recovery DB (preserve any existing confirmed record, insert with audit_logs)
    const now = new Date().toISOString();
    let uniformNonZero = 0;
    let advanceNonZero = 0;
    let roomNonZero = 0;
    let explicitZeroCount = 0;
    let canteenOverrideCount = 0;
    const conflictsWithForensic: any[] = [];

    const tx = await db.transaction('write');
    try {
      for (const emp of emps) {
        const ge3p = String(emp.old_code || '').toUpperCase();
        const xl = xlByGe3p.get(ge3p);
        expect(xl).toBeDefined();

        const f = forensicMap.get(String(emp.id));
        if (f && (Number(f.uniform_paise) !== Math.round(xl.uniform * 100) || Number(f.advance_paise) !== Math.round(xl.advance * 100) || Number(f.room_paise) !== Math.round(xl.room * 100))) {
          conflictsWithForensic.push({
            code: emp.employee_code,
            ge3p,
            forensic: { uniform: f.uniform_paise / 100, advance: f.advance_paise / 100, room: f.room_paise / 100 },
            excel: { uniform: xl.uniform, advance: xl.advance, room: xl.room },
          });
        }

        const isZero = xl.uniform === 0 && xl.advance === 0 && xl.room === 0 && xl.lwf === 0;
        if (xl.uniform > 0) uniformNonZero++;
        if (xl.advance > 0) advanceNonZero++;
        if (xl.room > 0) roomNonZero++;
        if (isZero) explicitZeroCount++;

        const canteenOverridePaise = emp.employee_code === 'PPE038' ? 0 : null;
        if (canteenOverridePaise !== null) canteenOverrideCount++;

        const pmdId = `pmd_${paharpurClientId}_${emp.id}_${period}`;
        const srcTag = isZero ? 'zero_confirmed' : 'excel_import';
        const reason =
          emp.employee_code === 'PPE038'
            ? 'Verified Sep 2026 Excel: Canteen exempt (₹0)'
            : isZero
              ? 'Verified Sep 2026 Excel: Explicit zero manual deductions'
              : 'Verified Sep 2026 Excel manual deduction import';

        // Never overwrite an already confirmed manual deduction silently (INSERT OR IGNORE)
        const ins = await tx.execute({
          sql: `INSERT OR IGNORE INTO payroll_manual_deductions (
                  id, client_id, employee_id, period,
                  uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                  canteen_override_paise, canteen_override_reason,
                  reason, entered_by, approval_status, approved_by, approved_at,
                  is_confirmed, confirmed_by, confirmed_at, source, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'recovery@gowtham.local', 'approved', 'recovery@gowtham.local', ?, 1, 'recovery@gowtham.local', ?, ?, ?, ?)`,
          args: [
            pmdId,
            paharpurClientId,
            emp.id,
            period,
            Math.round(xl.uniform * 100),
            Math.round(xl.advance * 100),
            Math.round(xl.room * 100),
            Math.round(xl.lwf * 100),
            canteenOverridePaise,
            canteenOverridePaise !== null ? 'Sep 2026 Excel Canteen exemption' : null,
            reason,
            now,
            now,
            srcTag,
            now,
            now,
          ],
        });

        if (ins.rowsAffected > 0) {
          await tx.execute({
            sql: `INSERT INTO audit_logs (
                    id, user_id, user_email, action, module, record_id, client_id,
                    previous_value_json, new_value_json, reason, ip_address, timestamp
                  ) VALUES (?, 'recovery', 'recovery@gowtham.local', ?, 'payroll_deductions', ?, ?, NULL, ?, ?, NULL, ?)`,
            args: [
              `aud_rec_${emp.employee_code}_${Date.now()}`,
              isZero ? 'CONFIRM_ZERO_DEDUCTIONS' : 'RECOVER_MANUAL_DEDUCTIONS',
              pmdId,
              paharpurClientId,
              JSON.stringify({ employeeCode: emp.employee_code, period, uniform: xl.uniform, advance: xl.advance, room: xl.room, lwf: xl.lwf, canteenOverride: canteenOverridePaise !== null ? 0 : null, source: srcTag }),
              reason,
              now,
            ],
          });
        }
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }

    console.log('Recovery Summary:', {
      totalRecovered: emps.length,
      uniformNonZero,
      advanceNonZero,
      roomNonZero,
      explicitZeroCount,
      canteenOverrideCount,
      forensicConflictsCount: conflictsWithForensic.length,
      sampleForensicConflicts: conflictsWithForensic.slice(0, 5),
    });

    // Duplicate prevention: unique index rejects duplicate insert for same (client_id, employee_id, period)
    await expect(
      db.execute({
        sql: `INSERT INTO payroll_manual_deductions (id, client_id, employee_id, period, entered_by, created_at, updated_at)
              VALUES ('dup_test_id', ?, ?, ?, 'test', ?, ?)`,
        args: [paharpurClientId, emps[0].id, period, now, now],
      })
    ).rejects.toThrow(/UNIQUE constraint failed/);

    // Recalculate Draft Payroll Run (stay in Draft — do NOT approve or finalize!)
    const draft = await engine.createOrUpdateDraftPayrollRun({
      clientId: paharpurClientId,
      period,
      userEmail: 'recovery@gowtham.local',
      allowRecalculate: true,
    });
    expect(draft.rows.length).toBe(156);
    expect(draft.summary.deductionCompletion.deductionsComplete).toBe(156);
    expect(draft.summary.deductionCompletion.pendingConfirmations).toBe(0);

    // Employee-wise reconciliation of all 156 rows against Excel
    const mismatches: any[] = [];
    const agg = {
      earnedGross: 0, empPf: 0, empEsi: 0, pt: 0, canteen: 0, uniform: 0, advance: 0, room: 0, lwf: 0,
      totalDed: 0, netPay: 0, emprPf: 0, emprEsi: 0, sc: 0, emprUniform: 0, totalCtc: 0,
    };
    const oldById = new Map(emps.map((e) => [String(e.id), String(e.old_code || '').toUpperCase()]));

    for (const r of draft.rows) {
      const xl = xlByGe3p.get(oldById.get(r.employeeId) || '');
      if (
        r.empPf !== xl.empPf ||
        r.empEsi !== xl.empEsi ||
        r.professionalTax !== xl.pt ||
        r.canteen !== xl.canteen ||
        r.uniform !== xl.uniform ||
        r.advance !== xl.advance ||
        r.room !== xl.room ||
        r.lwf !== xl.lwf ||
        r.totalDeductions !== xl.totalDed ||
        r.netPay !== xl.netPay ||
        r.emprPf !== xl.emprPf ||
        r.emprEsi !== xl.emprEsi
      ) {
        mismatches.push({ code: r.employeeCode, r, xl });
      }
      agg.earnedGross += r.totalEarnings;
      agg.empPf += r.empPf;
      agg.empEsi += r.empEsi;
      agg.pt += r.professionalTax;
      agg.canteen += r.canteen;
      agg.uniform += r.uniform;
      agg.advance += r.advance;
      agg.room += r.room;
      agg.lwf += r.lwf;
      agg.totalDed += r.totalDeductions;
      agg.netPay += r.netPay;
      agg.emprPf += r.emprPf;
      agg.emprEsi += r.emprEsi;
      agg.sc += r.serviceCharge;
      agg.emprUniform += r.emprUniform;
      agg.totalCtc += r.totalCtc;
    }

    expect(mismatches).toEqual([]);
    expect(Math.round(agg.earnedGross * 100) / 100).toBe(2458077.94);
    expect(agg.empPf).toBe(217389);
    expect(agg.empEsi).toBe(17533);
    expect(agg.pt).toBe(15850);
    expect(agg.canteen).toBe(115523);
    expect(agg.uniform).toBe(16800);
    expect(agg.advance).toBe(22500);
    expect(agg.room).toBe(39500);
    expect(agg.lwf).toBe(0);
    expect(agg.totalDed).toBe(445095);
    expect(agg.netPay).toBe(2012997);
    expect(agg.emprPf).toBe(234743);
    expect(agg.emprEsi).toBe(75979);
    expect(agg.sc).toBe(130500);
    expect(agg.emprUniform).toBe(27800);
    expect(Math.round(agg.totalCtc * 100) / 100).toBe(2927099.94);

    // Verify PPE004 Draft Payslip HTML & Excel Report parity
    const snap = await engine.getPayrollRunSnapshot({ clientId: paharpurClientId, period });
    expect(snap).not.toBeNull();
    const ppe004 = snap!.rows.find((x) => x.employeeCode === 'PPE004')!;
    expect(Math.round(ppe004.totalEarnings * 100) / 100).toBe(8507.89);
    expect(ppe004.empPf).toBe(688);
    expect(ppe004.empEsi).toBe(64);
    expect(ppe004.professionalTax).toBe(0);
    expect(ppe004.canteen).toBe(419);
    expect(ppe004.uniform).toBe(800);
    expect(ppe004.totalDeductions).toBe(1971);
    expect(ppe004.netPay).toBe(6537);

    const ppe004Payslip: PayslipRecord = {
      id: `ps_${snap!.run.id}_${ppe004.employeeId}`,
      payrollRunId: snap!.run.id,
      payrollPeriod: period,
      employeeId: ppe004.employeeId,
      employeeCode: ppe004.employeeCode,
      employeeName: ppe004.employeeName,
      companyId: ppe004.clientId,
      companyName: ppe004.clientName,
      department: ppe004.department,
      designation: ppe004.designation,
      attendanceSummary: {
        totalDays: 30, presentDays: ppe004.presentDays, halfDays: ppe004.halfDays, paidLeaves: 0,
        absentDays: ppe004.absentDays, unpaidLeaves: 0, holidays: ppe004.holidays, weeklyOffs: ppe004.weeklyOffs,
        payableDays: ppe004.payableDays, otHours: ppe004.otHours,
      },
      salaryStructureSnapshot: {} as any,
      earnings: [{ code: 'BASIC', name: 'Earned Basic', fixedAmount: ppe004.earnedBasic, earnedAmount: ppe004.earnedBasic }],
      deductions: [
        { code: 'PF', name: 'Employee PF (12%)', amount: ppe004.empPf, isStatutory: true },
        { code: 'ESI', name: 'Employee ESI (0.75%)', amount: ppe004.empEsi, isStatutory: true },
        { code: 'PT', name: 'Professional Tax', amount: ppe004.professionalTax, isStatutory: true },
        { code: 'CANTEEN', name: 'Canteen', amount: ppe004.canteen },
        { code: 'UNIFORM', name: 'Uniform', amount: ppe004.uniform },
        { code: 'ADVANCE', name: 'Advance', amount: ppe004.advance },
        { code: 'ROOM', name: 'Room', amount: ppe004.room },
        { code: 'LWF', name: 'Employee LWF', amount: ppe004.lwf, isStatutory: true },
      ],
      employerContributions: [],
      grossSalary: ppe004.actualGross,
      earnedGross: ppe004.totalEarnings,
      totalDeductions: ppe004.totalDeductions,
      netPayable: ppe004.netPay,
      netPayableWords: numberToIndianWords(ppe004.netPay),
      employerCost: ppe004.totalCtc,
      status: 'draft',
      statusLabel: 'draft',
      isDraftPreview: true,
      generatedAt: now,
      generatedBy: 'test',
    };
    const html = renderToStaticMarkup(React.createElement(PayslipDocument, { payslip: ppe004Payslip, isPrintPage: true }));
    expect(html).toContain('DRAFT — PRE-FINALIZATION PREVIEW (NOT AN OFFICIAL PAYSLIP)');
    expect(html).toContain('Uniform');
    expect(html).toContain('800.00');
    expect(html).toContain('1,971.00');
    expect(html).toContain('6,537.00');

    // Excel export parity from saved snapshot
    const blob = await exportPayrollReportExcel({ type: 'deductions', rows: snap!.rows, companyName: 'Paharpur', period });
    const wbOut = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
    const aoa = XLSX.utils.sheet_to_json<any[]>(wbOut.Sheets[wbOut.SheetNames[0]], { header: 1 });
    expect(aoa.length).toBe(157);
    const xlPpe004 = aoa.find((row) => row[1] === 'PPE004');
    expect(Number(xlPpe004?.[7])).toBe(800);
    expect(Number(xlPpe004?.[11])).toBe(1971);

    // Company & period isolation check: 2026-10 and other client remain 0 confirmed
    const octPreview = await engine.previewCompanyPayroll({ clientId: paharpurClientId, period: '2026-10' });
    expect(octPreview.summary.deductionCompletion.deductionsComplete).toBe(0);
    const otherPreview = await engine.previewCompanyPayroll({ clientId: otherClientId, period });
    expect(otherPreview.summary.deductionCompletion.deductionsComplete).toBe(0);

    // Finalization blocked while in Draft (not Approved)
    await expect(
      engine.transitionPayrollRunStatus({
        runId: snap!.run.id,
        action: 'finalize',
        userId: 'admin-local',
        userEmail: 'admin@gowtham.local',
        userRole: 'superAdmin',
      })
    ).rejects.toThrow(/Approved/);
  });
});
