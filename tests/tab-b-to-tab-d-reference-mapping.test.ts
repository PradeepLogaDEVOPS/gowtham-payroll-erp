import { describe, it, expect, beforeAll } from 'vitest';
import path from 'path';
import { getDatabaseClient } from '../lib/db/sqlite';
import { EarningsEngine } from '../lib/salary/earningsEngine';
import { recalculateRowEarnings } from '../lib/salary/tabDRecalculator';
import { calculateMonthCalendarMetrics } from '../lib/attendance/workCalendarHelper';
import { FormulaExecutionEngine } from '../lib/salary/formulaExecutionEngine';

describe('Salary Master to Monthly Earnings Inputs (Tab B -> Tab D) Reference Mapping', () => {
  const db = getDatabaseClient();
  let earningsEngine: EarningsEngine;

  beforeAll(() => {
    earningsEngine = new EarningsEngine(db);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Target Employees Verification (EMP0001, EMP0002, EMP0003, EMP0004)
  // ─────────────────────────────────────────────────────────────────────────────
  it('should match verified reference rates for EMP0001, EMP0002, EMP0003, and EMP0004', async () => {
    const ledger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-09' });

    // Target employees to check
    const targets = [
      { code: 'EMP0001', name: 'ROJA', expectedRpd: 567, expectedIrph: 61 },
      { code: 'EMP0002', name: 'B CHINNAKANU', expectedRpd: 640, expectedIrph: 72 },
      { code: 'EMP0003', name: 'Y BHAGYALAKSHMI', expectedRpd: 659, expectedIrph: 72 },
      { code: 'EMP0004', name: 'ASHOK SINGH', expectedRpd: 1007, expectedIrph: 88 },
    ];

    for (const target of targets) {
      // 1. Fetch active structure directly from Tab B (salary_structures)
      const res = await db.execute({
        sql: `SELECT e.id, e.employee_code, e.name, 
                     s.rate_per_day_paise, s.incentive_rate_per_hour_paise,
                     s.total_actual_earnings_paise
              FROM employees e
              JOIN salary_structures s ON s.employee_id = e.id AND s.is_active = 1
              WHERE e.employee_code = ?`,
        args: [target.code],
      });

      expect(res.rows.length).toBeGreaterThan(0);
      const tabBRow: any = res.rows[0];
      expect(Number(tabBRow.rate_per_day_paise) / 100).toBe(target.expectedRpd);
      expect(Number(tabBRow.incentive_rate_per_hour_paise) / 100).toBe(target.expectedIrph);

      // 2. Fetch corresponding Tab D row from EarningsEngine ledger
      const tabDRow = ledger.results.find((r) => r.employeeCode === target.code);
      expect(tabDRow).toBeDefined();
      expect(tabDRow?.employeeId).toBe(tabBRow.id);
      expect(tabDRow?.ratePerDay).toBe(target.expectedRpd);
      expect(tabDRow?.incentiveRatePerHour).toBe(target.expectedIrph);
    }
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Full Cohort Audit: 100% Parity across All 156 Active Employees (0 Mismatches)
  // ─────────────────────────────────────────────────────────────────────────────
  it('should have 0 mismatches between Tab B and Tab D for all 156 active employees', async () => {
    // Tab B source of truth
    const res = await db.execute(
      `SELECT e.id as employee_id, e.employee_code, e.name, e.current_client_id,
              COALESCE(s.rate_per_day_paise, 0) as rate_per_day_paise,
              COALESCE(s.incentive_rate_per_hour_paise, 0) as incentive_rate_per_hour_paise
       FROM employees e
       JOIN salary_structures s ON s.employee_id = e.id AND s.is_active = 1
       WHERE e.status = 'active'
       ORDER BY e.employee_code ASC`
    );

    const tabBStructures = res.rows as any[];
    expect(tabBStructures.length).toBe(156);

    // Tab D monthly earnings ledger
    const ledger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-09' });
    expect(ledger.results.length).toBe(156);

    const mismatches: any[] = [];

    for (const b of tabBStructures) {
      const d = ledger.results.find((r) => r.employeeId === b.employee_id);
      if (!d) {
        mismatches.push({
          employeeCode: b.employee_code,
          reason: 'Employee missing in Tab D ledger',
        });
        continue;
      }

      const expectedRpd = Number(b.rate_per_day_paise) / 100;
      const expectedIrph = Number(b.incentive_rate_per_hour_paise) / 100;

      if (d.ratePerDay !== expectedRpd || d.incentiveRatePerHour !== expectedIrph) {
        mismatches.push({
          employeeCode: b.employee_code,
          name: b.name,
          tabB: { rpd: expectedRpd, irph: expectedIrph },
          tabD: { rpd: d.ratePerDay, irph: d.incentiveRatePerHour },
        });
      }
    }

    expect(mismatches).toHaveLength(0);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Reactive Recalculator Invariant (recalculateRowEarnings)
  // ─────────────────────────────────────────────────────────────────────────────
  it('should never overwrite Tab B reference rates during client-side row recalculation', () => {
    const components: any[] = [
      {
        id: 'c1',
        code: 'rate_per_day',
        name: 'Rate Per Day',
        category: 'earning',
        calculationType: 'formula' as const,
        formulaExpression: 'ROUND(total_actual / scheduled_working_days, 0)',
        isActive: true,
      },
      {
        id: 'c2',
        code: 'incentive_rate_per_hour',
        name: 'Incentive Rate Per Hour',
        category: 'earning',
        calculationType: 'formula' as const,
        formulaExpression: 'ROUND((actual_basic + actual_da) / scheduled_working_days / 8, 0)',
        isActive: true,
      },
      {
        id: 'c3',
        code: 'incentive',
        name: 'Incentive Earnings',
        category: 'earning',
        calculationType: 'formula' as const,
        formulaExpression: 'incentive_rate_per_hour * incentive_hours',
        isActive: true,
      },
    ];

    // EMP0001 (ROJA): Tab B rates: RPD 567, IRPH 61 (formula on total actual would yield 486)
    const testRowRoja: any = {
      employeeId: 'emp_001',
      employeeCode: 'EMP0001',
      employeeName: 'ROJA',
      totalActual: 12630,
      scheduledWorkingDays: 26,
      ratePerDay: 567,
      incentiveRatePerHour: 61,
      otHours: 10,
      payableDays: 26,
      actualBasic: 8758,
      actualDa: 3872,
      earnedBasic: '8758',
      earnedDa: '3872',
      bonus: '0',
      incentive: '0',
      attendanceBonus: '0',
    };

    const recalcRoja = recalculateRowEarnings(testRowRoja, components as any);
    // Reference rates must be strictly preserved
    expect(recalcRoja.ratePerDay).toBe(567);
    expect(recalcRoja.incentiveRatePerHour).toBe(61);
    // Incentive must be evaluated using Tab B rate: 61 * 10 = 610
    expect(recalcRoja.incentive).toBe('610');

    // EMP0004 (ASHOK SINGH): Tab B rates: RPD 1007, IRPH 88 (formula on total actual would yield 462)
    const testRowAshok: any = {
      employeeId: 'emp_004',
      employeeCode: 'EMP0004',
      employeeName: 'ASHOK SINGH',
      totalActual: 12000,
      scheduledWorkingDays: 26,
      ratePerDay: 1007,
      incentiveRatePerHour: 88,
      otHours: 15,
      payableDays: 26,
      actualBasic: 12000,
      actualDa: 0,
      earnedBasic: '12000',
      earnedDa: '0',
      bonus: '0',
      incentive: '0',
      attendanceBonus: '0',
    };

    const recalcAshok = recalculateRowEarnings(testRowAshok, components as any);
    expect(recalcAshok.ratePerDay).toBe(1007);
    expect(recalcAshok.incentiveRatePerHour).toBe(88);
    // Incentive evaluated using Tab B rate: 88 * 15 = 1320
    expect(recalcAshok.incentive).toBe('1320');
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. Formula Dependency Execution in FormulaExecutionEngine
  // ─────────────────────────────────────────────────────────────────────────────
  it('should execute formulas with exact employee Tab B reference rates', async () => {
    const formulaEngine = new FormulaExecutionEngine(db);

    // Roja (EMP0001): Tab B IRPH = 61
    const rojaRes = await formulaEngine.evaluateEmployeeFormulas({
      employeeId: 'EMP0001',
      employeeCode: 'EMP0001',
      employeeName: 'ROJA',
      clientId: 'client_01',
      month: '2026-09',
      actualBasic: 8758,
      actualDa: 3872,
      actualBasicPlusDa: 12630,
      actualHra: 0,
      actualOtherAllowance: 0,
      actualElWages: 0,
      totalActual: 12630,
      ratePerDay: 567,
      incentiveRatePerHour: 61,
      incentiveHours: 12,
      calendarDays: 30,
      scheduledWorkingDays: 26,
      scheduledWeeklyOffDays: 4,
      workingDays: 26,
      payableDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 12,
      earnedBasic: 0,
      earnedDa: 0,
      earnedBasicPlusDa: 0,
      earnedHra: 0,
      earnedOtherAllowance: 0,
      earnedElWages: 0,
    });

    // 61 * 12 = 732
    expect(rojaRes.incentive).toBe(732);

    // Ashok Singh (EMP0004): Tab B IRPH = 88
    const ashokRes = await formulaEngine.evaluateEmployeeFormulas({
      employeeId: 'EMP0004',
      employeeCode: 'EMP0004',
      employeeName: 'ASHOK SINGH',
      clientId: 'client_01',
      month: '2026-09',
      actualBasic: 12000,
      actualDa: 0,
      actualBasicPlusDa: 12000,
      actualHra: 0,
      actualOtherAllowance: 0,
      actualElWages: 0,
      totalActual: 12000,
      ratePerDay: 1007,
      incentiveRatePerHour: 88,
      incentiveHours: 10,
      calendarDays: 30,
      scheduledWorkingDays: 26,
      scheduledWeeklyOffDays: 4,
      workingDays: 26,
      payableDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 10,
      earnedBasic: 0,
      earnedDa: 0,
      earnedBasicPlusDa: 0,
      earnedHra: 0,
      earnedOtherAllowance: 0,
      earnedElWages: 0,
    });

    // 88 * 10 = 880
    expect(ashokRes.incentive).toBe(880);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Month & Calendar Mapping (Dynamic Work Calendar + Intact Reference Rates)
  // ─────────────────────────────────────────────────────────────────────────────
  it('should update calendar metrics for different months while maintaining reference rates', async () => {
    // September 2026: 30 days, 4 Sundays, 26 scheduled working days
    const sepMetrics = calculateMonthCalendarMetrics('2026-09', [0]);
    expect(sepMetrics.totalCalendarDays).toBe(30);
    expect(sepMetrics.weeklyOffDays).toBe(4);
    expect(sepMetrics.scheduledWorkingDays).toBe(26);

    const sepLedger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-09' });
    const sepRoja = sepLedger.results.find((r) => r.employeeCode === 'EMP0001');
    expect(sepRoja?.ratePerDay).toBe(567);
    expect(sepRoja?.incentiveRatePerHour).toBe(61);
    expect(sepRoja?.totalCalendarDays).toBe(30);
    expect(sepRoja?.scheduledWorkingDays).toBe(26);

    // October 2026: 31 days, 4 Sundays, 27 scheduled working days
    const octMetrics = calculateMonthCalendarMetrics('2026-10', [0]);
    expect(octMetrics.totalCalendarDays).toBe(31);
    expect(octMetrics.weeklyOffDays).toBe(4);
    expect(octMetrics.scheduledWorkingDays).toBe(27);

    const octLedger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-10' });
    const octRoja = octLedger.results.find((r) => r.employeeCode === 'EMP0001');
    expect(octRoja?.ratePerDay).toBe(567);
    expect(octRoja?.incentiveRatePerHour).toBe(61);
    expect(octRoja?.totalCalendarDays).toBe(31);
    expect(octRoja?.scheduledWorkingDays).toBe(27);

    // November 2026: 30 days, 5 Sundays, 25 scheduled working days
    const novMetrics = calculateMonthCalendarMetrics('2026-11', [0]);
    expect(novMetrics.totalCalendarDays).toBe(30);
    expect(novMetrics.weeklyOffDays).toBe(5);
    expect(novMetrics.scheduledWorkingDays).toBe(25);

    const novLedger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-11' });
    const novRoja = novLedger.results.find((r) => r.employeeCode === 'EMP0001');
    expect(novRoja?.ratePerDay).toBe(567);
    expect(novRoja?.incentiveRatePerHour).toBe(61);
    expect(novRoja?.totalCalendarDays).toBe(30);
    expect(novRoja?.scheduledWorkingDays).toBe(25);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. Cross-Client Data Isolation (Zero Data Leakage)
  // ─────────────────────────────────────────────────────────────────────────────
  it('should isolate client data properly with zero cross-client leakage', async () => {
    const clientsRes = await db.execute(`SELECT id, name FROM client_companies ORDER BY name ASC`);
    expect(clientsRes.rows.length).toBeGreaterThan(0);

    const mainClient: any = clientsRes.rows[0];
    const clientLedger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: mainClient.id,
    });

    for (const r of clientLedger.results) {
      expect(r.clientId).toBe(mainClient.id);
      // Reference rates must match Tab B for this client
      const bRes = await db.execute({
        sql: `SELECT s.rate_per_day_paise, s.incentive_rate_per_hour_paise 
              FROM salary_structures s 
              WHERE s.employee_id = ? AND s.is_active = 1`,
        args: [r.employeeId],
      });
      const bStruct: any = bRes.rows[0];
      expect(r.ratePerDay).toBe(Number(bStruct.rate_per_day_paise) / 100);
      expect(r.incentiveRatePerHour).toBe(Number(bStruct.incentive_rate_per_hour_paise) / 100);
    }
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 7. Non-Inclusion in Totals (Calculation Reference Only)
  // ─────────────────────────────────────────────────────────────────────────────
  it('must NOT include Rate Per Day or Incentive Rate Per Hour in Total Actual or Total Earnings', async () => {
    const ledger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-09' });

    for (const r of ledger.results) {
      // Total Actual = Basic + DA + HRA + Other + EL
      const expectedActual =
        r.actualBasic + r.actualDa + r.actualHra + r.actualOtherAllowance + r.actualElWages;
      expect(r.totalActualEarnings).toBe(expectedActual);

      // Total Earned = Earned Basic + Earned DA + Earned HRA + Earned Other + Earned EL
      const expectedEarned =
        r.earnedBasic + r.earnedDa + r.earnedHra + r.earnedOtherAllowance + r.earnedElWages;
      expect(r.totalEarnedSalary).toBe(expectedEarned);

      // Total Additional = Attendance Bonus + Incentive + Bonus
      const expectedAdditional = r.attendanceBonus + r.incentiveEarnings + r.bonus;
      expect(r.totalAdditionalEarnings).toBe(expectedAdditional);

      // Grand Total = Earned + Additional
      expect(r.totalEarnings).toBe(expectedEarned + expectedAdditional);
    }
  });
});
