import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import { PayrollProcessingEngine } from '../lib/payroll/payrollProcessingEngine';

describe('Isolated September 2026 Payroll Recovery Rehearsal (Step 3 & 4)', () => {
  const recDbPath = path.resolve(__dirname, 'recovery_rehearsal_20261128.sqlite');
  const paharpurClientId = 'comp_1795676712883_t7la6';
  const period = '2026-09';
  let db: Client;
  let engine: PayrollProcessingEngine;

  beforeAll(() => {
    process.env.PAYROLL_DB_PATH = recDbPath;
    db = createClient({ url: `file:${recDbPath}` });
    engine = new PayrollProcessingEngine(db);
  });

  afterAll(() => {
    delete process.env.PAYROLL_DB_PATH;
    try { db.close(); } catch {}
  });

  it('reconstructs all 156 Paharpur Sep 2026 draft records and reconciles against reference totals', async () => {
    const res = await engine.createOrUpdateDraftPayrollRun({
      clientId: paharpurClientId,
      period,
      userEmail: 'recovery-rehearsal@gowtham.local',
      allowRecalculate: true,
    });

    expect(res.rows.length).toBe(156);
    expect(res.summary.totalEmployees).toBe(156);
    expect(res.summary.withSalaryStructure).toBe(156);
    expect(res.summary.withValidAttendance).toBe(156);

    const actualGrossSum = Math.round(res.rows.reduce((s, r) => s + r.actualGross, 0) * 100) / 100;
    const earnedGrossSum = Math.round(res.rows.reduce((s, r) => s + r.totalEarnings, 0) * 100) / 100;
    const dedSum = res.summary.totalDeductions;
    const netSum = res.summary.totalNetPay;

    console.log('Reconstructed Aggregates:', {
      employeeCount: res.rows.length,
      actualGrossSum,
      earnedGrossSum,
      dedSum,
      netSum,
      diffActualGross: Math.round((actualGrossSum - 2551480.2) * 100) / 100,
      diffEarnedGross: Math.round((earnedGrossSum - 2458077.94) * 100) / 100,
      diffDed: dedSum - 367132,
      diffNet: netSum - 2090960,
    });

    for (const code of ['PPE001', 'PPE002', 'PPE004', 'PPE005']) {
      const r = res.rows.find((x) => x.employeeCode === code)!;
      console.log(`Target ${code} (${r.employeeName}):`, {
        paidDays: r.payableDays,
        otHours: r.otHours,
        earnedBasicPlusDa: r.earnedBasicPlusDa,
        bonus833: r.bonus833,
        totalEarnings: r.totalEarnings,
        empPf: r.empPf,
        empEsi: r.empEsi,
        pt: r.professionalTax,
        canteen: r.canteen,
        uniform: r.uniform,
        totalDeductions: r.totalDeductions,
        netPay: r.netPay,
      });
    }

    expect(actualGrossSum).toBe(2551480.2);
    expect(earnedGrossSum).toBe(2458077.94);
    expect(dedSum).toBe(367132);
    expect(netSum).toBe(2090960);
  });
});
