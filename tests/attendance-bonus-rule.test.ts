import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { runMigrations } from '../lib/db/migrationRunner';
import {
  calculateAttendanceBonusFromPaidDays,
  FormulaExecutionEngine,
} from '../lib/salary/formulaExecutionEngine';
import { EarningsEngine, invalidateEarningsLedgerCache } from '../lib/salary/earningsEngine';

describe('Mandatory Attendance Bonus Business Rule (Total Paid Days)', () => {
  const testDbFile = path.resolve(__dirname, 'test_attendance_bonus_rule.sqlite');
  let db: Client;
  let formulaEngine: FormulaExecutionEngine;
  let earningsEngine: EarningsEngine;

  const clientId = 'comp_att_bonus_test';
  const testCases = [
    { empId: 'emp_paid_27', code: 'EMP27', paidDays: 27, expectedBonus: 750 },
    { empId: 'emp_paid_26', code: 'EMP26', paidDays: 26, expectedBonus: 500 },
    { empId: 'emp_paid_25', code: 'EMP25', paidDays: 25, expectedBonus: 0 },
    { empId: 'emp_paid_24', code: 'EMP24', paidDays: 24, expectedBonus: 0 },
    { empId: 'emp_paid_0', code: 'EMP00', paidDays: 0, expectedBonus: 0 },
  ];

  beforeAll(async () => {
    if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
    db = createClient({ url: `file:${testDbFile}` });
    await runMigrations(db);
    try {
      await db.execute(`ALTER TABLE monthly_earnings_records ADD COLUMN is_other_allowance_overridden INTEGER DEFAULT 0`);
    } catch {}

    formulaEngine = new FormulaExecutionEngine(db);
    earningsEngine = new EarningsEngine(db);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO client_companies (id, name, code, contact_person, phone, email, status, created_at, updated_at)
            VALUES (?, 'Bonus Test Co', 'BTC', 'Admin', '9999999999', 'btc@ex.com', 'active', ?, ?)`,
      args: [clientId, now, now],
    });

    for (const tc of testCases) {
      await db.execute({
        sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, '2025-01-01', 'Operator', 'Ops', '9999999999', 'active', ?, ?)`,
        args: [tc.empId, tc.code, clientId, `Employee ${tc.code}`, now, now],
      });

      await db.execute({
        sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, version, effective_from, is_active, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise, rate_per_day_paise, incentive_rate_per_hour_paise, created_at, updated_at)
              VALUES (?, ?, ?, 'monthly_fixed', 1495100, 1495100, 1, '2026-10-01', 1, 1000000, 285600, 209500, 0, 0, 1495100, 0, 0, ?, ?)`,
        args: [`sal_${tc.code}`, tc.empId, clientId, now, now],
      });

      // October 2026: 31 calendar days (4 Sundays = WO, remaining 27 days split between P and A)
      let pRemaining = tc.paidDays;
      for (let d = 1; d <= 31; d++) {
        const dt = `2026-10-${String(d).padStart(2, '0')}`;
        const isSun = new Date(2026, 9, d).getDay() === 0;
        let status = 'A';
        if (isSun) {
          status = 'WO';
        } else if (pRemaining > 0) {
          status = 'P';
          pRemaining -= 1;
        }
        await db.execute({
          sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, approved_ot_hours, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
          args: [`att_${tc.code}_${d}`, tc.empId, clientId, dt, status, status === 'P' ? 8 : 0, status === 'P' ? 8 : 0, now, now],
        });
      }
    }
  });

  afterAll(async () => {
    try { db.close(); } catch {}
    try { if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile); } catch {}
  });

  it('1. Pure function verifies 27, 26, 25, 24, 20, 10, and 0 paid days', () => {
    expect(calculateAttendanceBonusFromPaidDays(27)).toBe(750);
    expect(calculateAttendanceBonusFromPaidDays(28)).toBe(750);
    expect(calculateAttendanceBonusFromPaidDays(26)).toBe(500);
    expect(calculateAttendanceBonusFromPaidDays(25)).toBe(0);
    expect(calculateAttendanceBonusFromPaidDays(24)).toBe(0);
    expect(calculateAttendanceBonusFromPaidDays(20)).toBe(0);
    expect(calculateAttendanceBonusFromPaidDays(10)).toBe(0);
    expect(calculateAttendanceBonusFromPaidDays(0)).toBe(0);
  });

  it('1b. Client-side recalculateRowEarnings (Tab D/E) enforces Total Paid Days rule without 500 fallback', async () => {
    const { recalculateRowEarnings } = await import('../lib/salary/tabDRecalculator');
    for (const [paidDays, workingDays, expected] of [
      [27, 27, '750'],
      [26, 26, '500'],
      [25, 25, '0'],
      [20, 20, '0'],
      [10, 10, '0'],
      [0, 0, '0'],
    ] as const) {
      const res = recalculateRowEarnings(
        {
          employeeId: 'e1',
          employeeCode: 'E1',
          employeeName: 'Test',
          designation: 'Op',
          department: 'Ops',
          clientId: 'c1',
          clientName: 'Co',
          periodDays: 30,
          scheduledWorkingDays: 26,
          workingDays,
          presentDays: paidDays,
          publicHolidays: 0,
          absentDays: 0,
          weeklyOffs: 4,
          halfDays: 0,
          payableDays: paidDays,
          otHours: 0,
          eligiblePaidDays: paidDays,
          applicableWorkingDays: workingDays,
          actualBasic: 10000,
          actualDa: 2000,
          actualBasicPlusDa: 12000,
          actualHra: 1000,
          actualOther: 0,
          actualEl: 0,
          totalActual: 13000,
          incentiveHours: '',
          earnedBasic: '10000',
          earnedDa: '2000',
          earnedHra: '1000',
          earnedOther: '0',
          earnedEl: '0',
          attendanceBonus: '500',
          incentive: '0',
          bonus: '0',
          isAttendanceBonusOverridden: false,
          status: 'draft',
          remarks: '',
          isModified: false,
          hasRecord: false,
          hasStructure: true,
          hasAttendance: true,
          warnings: [],
        },
        []
      );
      expect(res.attendanceBonus).toBe(expected);
    }
  });

  it('2. FormulaExecutionEngine and EarningsEngine apply Attendance Bonus and include it in Total Earnings', async () => {
    invalidateEarningsLedgerCache();
    await formulaEngine.executePeriodFormulas({ month: '2026-10', clientId });
    const ledger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-10', clientId });

    const rows = ledger.results.map((r) => ({
      code: r.employeeCode,
      paidDays: r.payableDays,
      earnedSalary: r.totalEarnedSalary,
      attendanceBonus: r.attendanceBonus,
      totalAdditional: r.totalAdditionalEarnings,
      totalEarnings: r.totalEarnings,
    }));
    console.table(rows);

    for (const tc of testCases) {
      const row = ledger.results.find((r) => r.employeeCode === tc.code);
      expect(row).toBeDefined();
      expect(row?.payableDays).toBe(tc.paidDays);
      expect(row?.attendanceBonus).toBe(tc.expectedBonus);
      expect(row?.totalEarnings).toBe((row?.totalEarnedSalary || 0) + (row?.totalAdditionalEarnings || 0));
    }
  });
});
