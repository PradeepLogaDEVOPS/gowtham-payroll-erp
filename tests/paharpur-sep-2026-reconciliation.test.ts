import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as XLSX from 'xlsx';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { EarningsEngine, invalidateEarningsLedgerCache } from '../lib/salary/earningsEngine';
import { FormulaExecutionEngine } from '../lib/salary/formulaExecutionEngine';
import { runMigrations } from '../lib/db/migrationRunner';

describe('Paharpur September 2026 — Component-by-Component Reconciliation vs Source Workbook', () => {
  const liveDbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const testDbPath = path.resolve(__dirname, 'test_paharpur_sep_reconcile.sqlite');
  const xlsxPath = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');
  let db: Client;
  let earningsEngine: EarningsEngine;

  const targetOldCodes = ['GE3P0007', 'GE3P0294', 'GE3P0400', 'GE3P0194', 'GE3P0220'];
  const paharpurClientId = 'comp_1795676712883_t7la6';

  beforeAll(async () => {
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
    const srcDb = createClient({ url: `file:${liveDbPath}` });
    await srcDb.execute(`VACUUM INTO '${testDbPath.replace(/\\/g, '/')}'`);
    srcDb.close();
    db = createClient({ url: `file:${testDbPath}` });
    await runMigrations(db);
    earningsEngine = new EarningsEngine(db);
  });

  afterAll(async () => {
    try { db.close(); } catch {}
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
  });

  it('matches Attendance Bonus, Incentive Hours, Incentive Earnings, and Total Earnings for all 5 target employees', async () => {
    const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
    const paysheet = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Paysheet'], { header: 1, defval: '' });

    const excelByCode = new Map<string, any>();
    for (let r = 2; r < paysheet.length; r++) {
      const row = paysheet[r];
      const code = String(row[1] || '').trim().toUpperCase();
      if (targetOldCodes.includes(code)) {
        excelByCode.set(code, {
          oldCode: code,
          name: String(row[2] || '').trim(),
          paidDays: Math.round(Number(row[20] || 0) * 100) / 100,
          incentiveHours: Math.round(Number(row[21] || 0) * 100) / 100,
          earnedBasicDa: Math.round(Number(row[24] || 0)),
          earnedOtherAllowance: Math.round(Number(row[25] || 0)),
          elWages: Math.round(Number(row[26] || 0)),
          incentiveEarnings: Math.round(Number(row[27] || 0)),
          attendanceBonus: Math.round(Number(row[28] || 0)),
          bonus833: Math.round(Number(row[29] || 0)),
          totalEarnings: Math.round(Number(row[30] || 0)),
        });
      }
    }

    invalidateEarningsLedgerCache();
    const ledger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: paharpurClientId,
    });

    // Map old_code -> employee_code
    const empRows = await db.execute({
      sql: `SELECT employee_code, old_code FROM employees WHERE current_client_id = ?`,
      args: [paharpurClientId],
    });
    const erpCodeByOld = new Map(
      empRows.rows.map((r) => [String(r.old_code || '').trim().toUpperCase(), String(r.employee_code)])
    );

    const comparison: any[] = [];
    for (const oldCode of targetOldCodes) {
      const ex = excelByCode.get(oldCode);
      const erpCode = erpCodeByOld.get(oldCode);
      const erp = ledger.results.find((r) => r.employeeCode === erpCode);

      expect(ex).toBeDefined();
      expect(erp).toBeDefined();

      comparison.push({
        name: ex.name,
        paidDays_XL: ex.paidDays,
        paidDays_ERP: erp!.payableDays,
        incHrs_XL: ex.incentiveHours,
        incHrs_ERP: erp!.incentiveHours,
        incEarn_XL: ex.incentiveEarnings,
        incEarn_ERP: erp!.incentiveEarnings,
        attBonus_XL: ex.attendanceBonus,
        attBonus_ERP: erp!.attendanceBonus,
        basicDa_XL: ex.earnedBasicDa,
        basicDa_ERP: erp!.earnedBasicPlusDa,
        otherAll_XL: ex.earnedOtherAllowance,
        otherAll_ERP: erp!.earnedOtherAllowance,
        bonus833_XL: ex.bonus833,
        bonus833_ERP: erp!.bonus,
        total_XL: ex.totalEarnings,
        total_ERP: erp!.totalEarnings,
        diff_Total: erp!.totalEarnings - ex.totalEarnings,
      });

      expect(erp!.incentiveHours).toBe(ex.incentiveHours);
      expect(erp!.incentiveEarnings).toBe(ex.incentiveEarnings);
      expect(erp!.attendanceBonus).toBe(ex.attendanceBonus);
      expect(Math.round(erp!.totalEarnings)).toBe(ex.totalEarnings);
    }

    console.table(comparison);
  }, 15000);

  it('reconciles all 156 employees and aggregate totals (Bonus 8.33% = ₹1,50,914, Grand Total = ₹24,58,078) without affecting other companies', async () => {
    const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
    const paysheet = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Paysheet'], { header: 1, defval: '' });

    const empRows = await db.execute({
      sql: `SELECT employee_code, old_code FROM employees WHERE current_client_id = ?`,
      args: [paharpurClientId],
    });
    const erpCodeByOld = new Map(
      empRows.rows.map((r) => [String(r.old_code || '').trim().toUpperCase(), String(r.employee_code)])
    );

    invalidateEarningsLedgerCache();
    const ledger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: paharpurClientId,
    });
    expect(ledger.results.length).toBe(156);

    let sumBasicDa = 0;
    let sumOther = 0;
    let sumEl = 0;
    let sumInc = 0;
    let sumAtt = 0;
    let sumBonus = 0;
    let sumTotal = 0;
    let matchedCount = 0;

    for (let r = 2; r < paysheet.length; r++) {
      const row = paysheet[r];
      const oldCode = String(row[1] || '').trim().toUpperCase();
      if (!oldCode.startsWith('GE')) continue;
      const erpCode = erpCodeByOld.get(oldCode);
      const erp = ledger.results.find((x) => x.employeeCode === erpCode);
      expect(erp).toBeDefined();
      matchedCount++;

      const xlBonus = Number(row[29] || 0);
      const xlTotal = Number(row[30] || 0);
      expect(erp!.earnedBasicPlusDa).toBe(Math.round(Number(row[24] || 0)));
      expect(erp!.earnedOtherAllowance).toBe(Math.round(Number(row[25] || 0)));
      expect(erp!.earnedElWages).toBe(Math.round(Number(row[26] || 0)));
      expect(erp!.incentiveEarnings).toBe(Math.round(Number(row[27] || 0)));
      expect(erp!.attendanceBonus).toBe(Math.round(Number(row[28] || 0)));
      expect(Math.abs(erp!.bonus - xlBonus)).toBeLessThan(0.01);
      expect(Math.abs(erp!.totalEarnings - xlTotal)).toBeLessThan(0.01);

      // Verify Basic+DA is not double-counted
      const expectedRowTotal =
        erp!.earnedBasic +
        erp!.earnedDa +
        erp!.earnedHra +
        erp!.earnedOtherAllowance +
        erp!.earnedElWages +
        erp!.incentiveEarnings +
        erp!.attendanceBonus +
        erp!.bonus;
      expect(Math.abs(erp!.totalEarnings - expectedRowTotal)).toBeLessThan(0.0001);

      sumBasicDa += erp!.earnedBasicPlusDa;
      sumOther += erp!.earnedOtherAllowance;
      sumEl += erp!.earnedElWages;
      sumInc += erp!.incentiveEarnings;
      sumAtt += erp!.attendanceBonus;
      sumBonus += erp!.bonus;
      sumTotal += erp!.totalEarnings;
    }

    expect(matchedCount).toBe(156);
    expect(sumBasicDa).toBe(1811692);
    expect(sumOther).toBe(115404);
    expect(sumEl).toBe(87080);
    expect(sumInc).toBe(264988);
    expect(sumAtt).toBe(28000);
    expect(Math.round(sumBonus)).toBe(150914);
    expect(Math.round(sumTotal)).toBe(2458078);
    expect(ledger.summary.totalEarnings).toBe(2458078);

    // Verify other companies and prior months are unaffected (still use v7 roundingRule = 'nearest')
    const fee = new FormulaExecutionEngine(db);
    const ammegaBonus = await fee.getActiveFormula('statutory_bonus', '2026-09', 'comp_1795688144189_0bm6w');
    expect(ammegaBonus?.version).toBe(7);
    expect(ammegaBonus?.bonusConfig?.roundingRule).toBe('nearest');

    const paharpurAug = await fee.getActiveFormula('statutory_bonus', '2026-08', paharpurClientId);
    expect(paharpurAug?.version).toBe(7);

    const paharpurSep = await fee.getActiveFormula('statutory_bonus', '2026-09', paharpurClientId);
    expect(paharpurSep?.version).toBe(8);
    expect(paharpurSep?.bonusConfig?.roundingRule).toBe('none');
  }, 15000);
});
