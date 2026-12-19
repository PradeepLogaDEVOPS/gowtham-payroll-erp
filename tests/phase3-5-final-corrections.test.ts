import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import * as XLSX from 'xlsx';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import { exportPayrollReportExcel } from '../lib/excel/payrollExport';
import { PayslipDocument } from '../components/payroll/PayslipPrintSheet';
import { numberToIndianWords } from '../lib/payroll/calculationService';
import type { ProcessedPayrollEmployeeRow } from '../lib/payroll/payrollProcessingEngine';
import type { PayslipRecord } from '../lib/types/domain';

describe('Phase 3-5 Final Corrections — Authorization, 409 Conflicts, 8-Component Payslip & Parity (No Transitions)', () => {
  const liveDbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const testDbPath = path.resolve(__dirname, 'test_final_corrections_isolated.sqlite');
  const paharpurClientId = 'comp_1795676712883_t7la6';
  const otherClientId = 'comp_1795676828823_nkww6';
  let db: Client;

  beforeAll(async () => {
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
    const src = createClient({ url: `file:${liveDbPath}` });
    await src.execute(`VACUUM INTO '${testDbPath.replace(/\\/g, '/')}'`);
    src.close();

    process.env.PAYROLL_DB_PATH = testDbPath;
    db = createClient({ url: `file:${testDbPath}` });

    const migSql = fs.readFileSync(path.resolve(__dirname, '../migrations/016_payroll_workflow_deduction_control.sql'), 'utf8');
    for (const stmt of migSql.split(';').map((s) => s.trim()).filter(Boolean)) {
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

    const now = new Date().toISOString();
    const exp = new Date(Date.now() + 86400000).toISOString();
    const users = [
      { id: 'usr_fix_hr', email: 'fix.hr@gowtham.local', name: 'HR User', role: 'hrAdmin', token: 'tok_fix_hr', cid: paharpurClientId },
      { id: 'usr_fix_ops', email: 'fix.ops@gowtham.local', name: 'Ops User', role: 'operations', token: 'tok_fix_ops', cid: paharpurClientId },
      { id: 'usr_fix_fin', email: 'fix.fin@gowtham.local', name: 'Finance User', role: 'payrollFinance', token: 'tok_fix_fin', cid: paharpurClientId },
      { id: 'usr_fix_noacc', email: 'fix.noacc@gowtham.local', name: 'Other Co Finance', role: 'payrollFinance', token: 'tok_fix_noacc', cid: otherClientId },
    ];
    for (const u of users) {
      await db.execute({
        sql: `INSERT OR REPLACE INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at) VALUES (?, ?, 'x', ?, ?, 1, ?, ?)`,
        args: [u.id, u.email, u.name, u.role, now, now],
      });
      await db.execute({
        sql: `INSERT OR REPLACE INTO user_client_access (id, user_id, client_id, created_at) VALUES (?, ?, ?, ?)`,
        args: [`uca_${u.id}`, u.id, u.cid, now],
      });
      await db.execute({
        sql: `INSERT OR REPLACE INTO user_sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`,
        args: [u.token, u.id, exp, now],
      });
    }
    await db.execute({
      sql: `INSERT OR REPLACE INTO user_sessions (token, user_id, expires_at, created_at) VALUES ('tok_fix_admin', 'admin-local', ?, ?)`,
      args: [exp, now],
    });
  });

  afterAll(async () => {
    delete process.env.PAYROLL_DB_PATH;
    try { db.close(); } catch {}
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
  });

  function makeReq(url: string, method: string, token: string, body?: any) {
    return new NextRequest(`http://localhost:3000${url}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Cookie: `__session=${token}`,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  it('1. Restricts Confirm Remaining Zero to superAdmin and payrollFinance (403 for hrAdmin & operations) with mandatory explicitConfirmation & audit logs', async () => {
    const { POST } = await import('../app/api/v1/payroll/deductions/route');
    const period = '2026-11'; // non-payroll fixture period (no payroll run or transitions)

    // HR Admin -> 403
    const hrRes = await POST(makeReq('/api/v1/payroll/deductions', 'POST', 'tok_fix_hr', {
      action: 'confirm_zero_bulk', explicitConfirmation: true, clientId: paharpurClientId, period,
    }));
    expect(hrRes.status).toBe(403);

    // Operations -> 403
    const opsRes = await POST(makeReq('/api/v1/payroll/deductions', 'POST', 'tok_fix_ops', {
      action: 'confirm_zero_bulk', explicitConfirmation: true, clientId: paharpurClientId, period,
    }));
    expect(opsRes.status).toBe(403);

    // Finance without company access -> 403
    const noAccRes = await POST(makeReq('/api/v1/payroll/deductions', 'POST', 'tok_fix_noacc', {
      action: 'confirm_zero_bulk', explicitConfirmation: true, clientId: paharpurClientId, period,
    }));
    expect(noAccRes.status).toBe(403);

    // Missing explicitConfirmation -> 400
    const noExpRes = await POST(makeReq('/api/v1/payroll/deductions', 'POST', 'tok_fix_fin', {
      action: 'confirm_zero_bulk', clientId: paharpurClientId, period,
    }));
    expect(noExpRes.status).toBe(400);

    const audBefore = Number((await db.execute(`SELECT COUNT(1) as cnt FROM audit_logs WHERE action = 'CONFIRM_ZERO_DEDUCTIONS' AND client_id = '${paharpurClientId}'`)).rows[0].cnt);

    // Authorized payrollFinance -> 200 + 156 audit_logs
    const okRes = await POST(makeReq('/api/v1/payroll/deductions', 'POST', 'tok_fix_fin', {
      action: 'confirm_zero_bulk', explicitConfirmation: true, clientId: paharpurClientId, period,
    }));
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.confirmedCount).toBe(156);

    const audAfter = Number((await db.execute(`SELECT COUNT(1) as cnt FROM audit_logs WHERE action = 'CONFIRM_ZERO_DEDUCTIONS' AND client_id = '${paharpurClientId}'`)).rows[0].cnt);
    expect(audAfter - audBefore).toBe(156);
  });

  it('2. Returns HTTP 409 (not 500) for locked/finalized payroll conflicts using a mocked finalized fixture run', async () => {
    const mockRunId = `pr_${paharpurClientId}_2026-12`;
    const now = new Date().toISOString();
    // Insert a synthetic finalized fixture run directly (no workflow transitions executed)
    await db.execute({
      sql: `INSERT INTO payroll_runs (id, payroll_period, client_id, status, total_gross_paise, total_earned_gross_paise, total_deductions_paise, total_net_payable_paise, total_employer_cost_paise, employee_count, finalized_by, finalized_at, created_at, updated_at)
            VALUES (?, '2026-12', ?, 'finalized', 10000, 10000, 1000, 9000, 11000, 1, 'admin-local', ?, ?, ?)`,
      args: [mockRunId, paharpurClientId, now, now, now],
    });

    const empRow = await db.execute({ sql: `SELECT id FROM employees WHERE current_client_id = ? LIMIT 1`, args: [paharpurClientId] });
    const empId = String(empRow.rows[0].id);

    const { POST: dedPost } = await import('../app/api/v1/payroll/deductions/route');
    const { POST: procPost, PATCH: procPatch } = await import('../app/api/v1/payroll/process/route');
    const { POST: runsPost } = await import('../app/api/v1/payroll/runs/route');

    const r1 = await dedPost(makeReq('/api/v1/payroll/deductions', 'POST', 'tok_fix_admin', {
      clientId: paharpurClientId, employeeId: empId, period: '2026-12', uniform: 100,
    }));
    expect(r1.status).toBe(409);

    const r2 = await procPost(makeReq('/api/v1/payroll/process', 'POST', 'tok_fix_admin', {
      clientId: paharpurClientId, period: '2026-12', allowRecalculate: true,
    }));
    expect(r2.status).toBe(409);
    expect((await r2.json()).errorCode).toBe('PAYROLL_LOCKED_CONFLICT');

    const r3 = await runsPost(makeReq('/api/v1/payroll/runs', 'POST', 'tok_fix_admin', {
      id: mockRunId, payrollPeriod: '2026-12', clientId: paharpurClientId, status: 'draft', details: [],
    }));
    expect(r3.status).toBe(409);

    const r4 = await procPatch(makeReq('/api/v1/payroll/process', 'PATCH', 'tok_fix_admin', {
      runId: mockRunId, action: 'validate',
    }));
    expect(r4.status).toBe(409);

    const r5 = await procPatch(makeReq('/api/v1/payroll/process', 'PATCH', 'tok_fix_admin', {
      runId: mockRunId, action: 'reject', remarks: 'attempt reject on finalized',
    }));
    expect(r5.status).toBe(409);
  });

  it('3. Renders all 8 deduction components (including ₹0) in Payslip modal/PDF HTML and verifies Excel report parity against saved snapshot', async () => {
    const details = await db.execute({
      sql: `SELECT snapshot_json FROM payroll_employee_details WHERE payroll_run_id = 'pr_comp_1795676712883_t7la6_2026-09' ORDER BY id`,
    });
    const rows: ProcessedPayrollEmployeeRow[] = details.rows.map((r: any) => JSON.parse(String(r.snapshot_json)));
    expect(rows.length).toBe(156);

    const toPayslip = (r: ProcessedPayrollEmployeeRow): PayslipRecord => ({
      id: `ps_test_${r.employeeId}`,
      payrollRunId: 'pr_comp_1795676712883_t7la6_2026-09',
      payrollPeriod: r.period,
      employeeId: r.employeeId,
      employeeCode: r.employeeCode,
      employeeName: r.employeeName,
      companyId: r.clientId,
      companyName: r.clientName,
      department: r.department,
      designation: r.designation,
      attendanceSummary: {
        totalDays: 30, presentDays: r.presentDays, halfDays: r.halfDays, paidLeaves: 0,
        absentDays: r.absentDays, unpaidLeaves: 0, holidays: r.holidays, weeklyOffs: r.weeklyOffs,
        payableDays: r.payableDays, otHours: r.otHours,
      },
      salaryStructureSnapshot: {} as any,
      earnings: [
        { code: 'BASIC', name: 'Earned Basic', fixedAmount: r.earnedBasic, earnedAmount: r.earnedBasic },
        { code: 'DA', name: 'Earned DA', fixedAmount: r.earnedDa, earnedAmount: r.earnedDa },
      ],
      deductions: [
        { code: 'PF', name: 'Employee PF (12%)', amount: r.empPf, isStatutory: true },
        { code: 'ESI', name: 'Employee ESI (0.75%)', amount: r.empEsi, isStatutory: true },
        { code: 'PT', name: 'Professional Tax', amount: r.professionalTax, isStatutory: true },
        { code: 'CANTEEN', name: 'Canteen', amount: r.canteen },
        { code: 'UNIFORM', name: 'Uniform', amount: r.uniform },
        { code: 'ADVANCE', name: 'Advance', amount: r.advance },
        { code: 'ROOM', name: 'Room', amount: r.room },
        { code: 'LWF', name: 'Employee LWF', amount: r.lwf, isStatutory: true },
      ],
      employerContributions: [
        { code: 'EMPR_PF', name: 'Employer PF (13%)', amount: r.emprPf },
        { code: 'EMPR_ESI', name: 'Employer ESI (3.25%)', amount: r.emprEsi },
      ],
      grossSalary: r.actualGross,
      earnedGross: r.totalEarnings,
      totalDeductions: r.totalDeductions,
      netPayable: r.netPay,
      netPayableWords: numberToIndianWords(r.netPay),
      employerCost: r.totalCtc,
      status: 'draft',
      statusLabel: 'Approved',
      isDraftPreview: true,
      generatedAt: new Date().toISOString(),
      generatedBy: 'test',
    });

    for (const code of ['PPE001', 'PPE004', 'PPE005']) {
      const r = rows.find((x) => x.employeeCode === code)!;
      const html = renderToStaticMarkup(React.createElement(PayslipDocument, { payslip: toPayslip(r), isPrintPage: true }));
      expect(html).toContain('DRAFT — PRE-FINALIZATION PREVIEW (NOT AN OFFICIAL PAYSLIP)');
      for (const label of ['Employee PF (12%)', 'Employee ESI (0.75%)', 'Professional Tax', 'Canteen', 'Uniform', 'Advance', 'Room', 'Employee LWF']) {
        expect(html).toContain(label);
      }
      expect(html).toContain('₹0.00');
    }

    // Export Deduction Report Excel from saved snapshot and parse it back to verify 0-diff parity
    const blob = await exportPayrollReportExcel({ type: 'deductions', rows, companyName: 'Paharpur', period: '2026-09' });
    const ab = await blob.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(ab), { type: 'array' });
    const aoa = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    expect(aoa.length).toBe(157); // 1 header + 156 employees

    let repSumDed = 0;
    for (let i = 0; i < rows.length; i++) {
      const xlRow = aoa[i + 1];
      const r = rows[i];
      expect(xlRow[1]).toBe(r.employeeCode);
      expect(Number(xlRow[3])).toBe(r.empPf);
      expect(Number(xlRow[4])).toBe(r.empEsi);
      expect(Number(xlRow[5])).toBe(r.professionalTax);
      expect(Number(xlRow[6])).toBe(r.canteen);
      expect(Number(xlRow[7])).toBe(r.uniform);
      expect(Number(xlRow[8])).toBe(r.advance);
      expect(Number(xlRow[9])).toBe(r.room);
      expect(Number(xlRow[10])).toBe(r.lwf);
      expect(Number(xlRow[11])).toBe(r.totalDeductions);
      repSumDed += Number(xlRow[11]);
    }
    const snapSumDed = rows.reduce((s, r) => s + r.totalDeductions, 0);
    expect(repSumDed - snapSumDed).toBe(0);
  });
});
