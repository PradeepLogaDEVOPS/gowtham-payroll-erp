import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createClient, type Client } from '@libsql/client';
import { initDatabase } from '@/lib/db/schema';
import { FormulaExecutionEngine } from '@/lib/salary/formulaExecutionEngine';
import { recalculateRowEarnings } from '@/lib/salary/tabDRecalculator';
import { calculatePayrollRowFromEarnings } from '@/lib/payroll/payrollProcessingEngine';

let tmpDir: string;
let db: Client;

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'incentive-unified-'));
  const dbPath = path.join(tmpDir, 'disposable.sqlite');
  db = createClient({ url: `file:${dbPath}` });
  await initDatabase(db);
});

afterAll(() => {
  try { db?.close(); } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
});

describe('Unified Incentive Earnings Calculation (+10, 0, -5, -16 hours)', () => {
  const baseCtx = {
    employeeId: 'emp_k',
    employeeCode: 'PPE041',
    employeeName: 'K Sireesha',
    clientId: 'comp_paharpur',
    month: '2026-11',
    actualBasic: 8079,
    actualDa: 10555,
    actualBasicPlusDa: 18634,
    actualHra: 0,
    actualOtherAllowance: 2500,
    actualElWages: 896,
    totalActual: 22030,
    earnedBasic: 8079,
    earnedDa: 10555,
    earnedBasicPlusDa: 18634,
    earnedHra: 0,
    earnedOtherAllowance: 2500,
    earnedElWages: 896,
    incentiveRatePerHour: 90,
    calendarDays: 30,
    scheduledWorkingDays: 26,
    scheduledWeeklyOffDays: 4,
    workingDays: 26,
    payableDays: 26,
    presentDays: 25,
    publicHolidays: 1,
    absentDays: 0,
    weeklyOffs: 4,
    halfDays: 0,
  };

  it('evaluates +10, 0, -5, and -16 incentive hours consistently in FormulaExecutionEngine without clamping', async () => {
    const engine = new FormulaExecutionEngine(db);
    await engine.preloadActiveFormulas('2026-11');

    const cases: Array<[number, number]> = [
      [10, 900],
      [0, 0],
      [-5, -450],
      [-16, -1440],
    ];

    for (const [hrs, expected] of cases) {
      const res = await engine.evaluateEmployeeFormulas({
        ...baseCtx,
        otHours: hrs,
        incentiveHours: hrs,
      });
      expect(res.incentive).toBe(expected);
      expect(res.earnedBasic).toBe(8079);
      expect(res.earnedDa).toBe(10555);
      expect(res.earnedElWages).toBe(896);
    }
  });

  it('preserves signed +10, 0, -5, and -16 hours in Tab D recalculateRowEarnings and Payroll Processing', () => {
    const comps: any[] = [
      { code: 'incentive', inputMethod: 'formula', formulaText: 'ROUND(incentive_rate_per_hour * incentive_hours, 0)' },
    ];
    const cfg: any = {
      id: 'cfg', client_id: 'comp_paharpur', effective_from: '2026-01-01', effective_to: null, is_active: 1,
      emp_pf_percent: 12, emp_pf_base: 'earned_basic_da', emp_esi_percent: 0.75, emp_esi_gross_limit_paise: 2100000,
      emp_esi_base: 'total_earnings', pt_slabs_json: '[]', canteen_slabs_json: '[]',
      empr_pf_percent: 0, empr_pf_cap_paise: 0, empr_esi_percent: 0, empr_esi_gross_limit_paise: 0,
      service_charge_slabs_json: '[]', empr_uniform_min_days: 0, empr_uniform_amount_paise: 0, rounding_method: 'nearest',
    };

    for (const [hrs, expected] of [[10, 900], [0, 0], [-5, -450], [-16, -1440]] as Array<[number, number]>) {
      const row = recalculateRowEarnings(
        {
          employeeId: 'emp_k', employeeCode: 'PPE041', employeeName: 'K Sireesha', clientId: 'comp_paharpur',
          designation: 'Helper', department: 'Ops', totalCalendarDays: 30, scheduledWeeklyOffDays: 4,
          scheduledWorkingDays: 26, periodDays: 30, workingDays: 26, presentDays: 25, publicHolidays: 1,
          absentDays: 0, weeklyOffs: 4, halfDays: 0, payableDays: 26, otHours: hrs, incentiveHours: hrs,
          eligiblePaidDays: 26, applicableWorkingDays: 26, actualBasic: 8079, actualDa: 10555,
          actualBasicPlusDa: 18634, actualHra: 0, actualOtherAllowance: 2500, actualElWages: 896,
          totalActual: 22030, ratePerDay: 847, incentiveRatePerHour: 90,
          earnedBasic: '8079', earnedDa: '10555', earnedHra: '0', earnedOther: '2500', earnedEl: '896',
          attendanceBonus: '750', incentive: '0', bonus: '1552',
        } as any,
        comps
      );
      expect(row.incentive).toBe(String(expected));

      const pay = calculatePayrollRowFromEarnings(
        {
          employeeId: 'emp_k', employeeCode: 'PPE041', employeeName: 'K Sireesha', clientId: 'comp_paharpur',
          clientName: 'Paharpur',
          department: 'Ops', designation: 'Helper', month: '2026-11',
          scheduledWorkingDays: 26, presentDays: 25, absentDays: 0, halfDays: 0, weeklyOffs: 4,
          publicHolidays: 1, holidays: 0, payableDays: 26, otHours: hrs, totalActualEarnings: 22030,
          earnedBasic: 8079, earnedDa: 10555, earnedBasicPlusDa: 18634, earnedHra: 0,
          earnedOtherAllowance: 2500, earnedElWages: 896, earnedConveyance: 0, actualConveyance: 0,
          actualVariableTransport: 0, actualWashingAllowance: 0, earnedVariableTransport: 0,
          earnedWashingAllowance: 0, configuredComponents: [],
          incentiveEarnings: expected, attendanceBonus: 750, bonus: 1552,
          totalEarnings: 8079 + 10555 + 2500 + 896 + 750 + 1552 + expected,
          hasStructure: true, hasAttendance: true,
        },
        cfg, {}, 'ss_1', undefined, undefined,
        { pfApplicable: true, esiApplicable: false, pfSource: 'employee_override' as any, esiSource: 'employee_override' as any }
      );
      expect(pay.incentiveEarnings).toBe(expected);
      expect(pay.totalEarnings).toBe(24332 + expected);
      expect(pay.payableDays).toBe(26);
    }
  });
});
