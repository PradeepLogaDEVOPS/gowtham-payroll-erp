import { describe, it, expect } from 'vitest';
import {
  recalculateRowEarnings,
  mergeLiveEarningsLedger,
  computeLiveEarningsSummary,
  EmployeeEarnedGridRow,
} from '../lib/salary/tabDRecalculator';
import type { SalaryComponentDefinition } from '../lib/types/domain';
import type { EmployeeEarningsResult } from '../lib/salary/earningsEngine';

describe('Tab D Calculation Synchronization & Visibility Engine', () => {
  const mockComponents: SalaryComponentDefinition[] = [
    {
      id: 'cmp_basic',
      code: 'basic',
      name: 'Basic',
      category: 'earning',
      inputMethod: 'fixed_master',
      isOverridable: false,
      sortOrder: 1,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'cmp_da',
      code: 'da',
      name: 'DA',
      category: 'earning',
      inputMethod: 'recurring',
      isOverridable: false,
      sortOrder: 2,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'cmp_bonus',
      code: 'statutory_bonus',
      name: 'Statutory Bonus (8.33%)',
      category: 'earning',
      inputMethod: 'formula',
      isOverridable: true,
      sortOrder: 6,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      formulaText: 'ROUND(wage_base * (percentage_rate / 100), 0)',
      formulaDefinition: {
        formulaName: 'Statutory Bonus (8.33%)',
        formulaText: 'ROUND(wage_base * (percentage_rate / 100), 0)',
        percentageRate: 8.33,
        bonusConfig: {
          percentageRate: 8.33,
          wageBase: 'earned_basic_da',
          eligibilityConditions: [{ id: 'cond_1', field: 'payable_days', operator: '>=', value: 1 }],
          roundingRule: 'nearest',
          allowOverride: true,
        },
      },
    },
    {
      id: 'cmp_att_bonus',
      code: 'attendance_bonus',
      name: 'Attendance Bonus',
      category: 'earning',
      inputMethod: 'formula',
      isOverridable: true,
      sortOrder: 7,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      formulaText: 'IF(payable_days >= working_days AND working_days > 0, 500, 0)',
    },
    {
      id: 'cmp_incentive',
      code: 'incentive',
      name: 'Incentive',
      category: 'earning',
      inputMethod: 'formula',
      isOverridable: true,
      sortOrder: 8,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      formulaText: 'ot_hours * incentive_rate',
      formulaDefinition: {
        rateMultiplier: 100,
      },
    },
  ];

  const baseRow: EmployeeEarnedGridRow = {
    employeeId: 'emp_001',
    employeeCode: 'PAH001',
    employeeName: 'Ramesh Kumar',
    designation: 'Technician',
    department: 'Maintenance',
    clientId: 'client_paharpur',
    clientName: 'Paharpur Cooling Towers',
    periodDays: 30,
    workingDays: 26,
    presentDays: 26,
    publicHolidays: 0,
    absentDays: 0,
    weeklyOffs: 4,
    halfDays: 0,
    payableDays: 26,
    otHours: 12.5,
    eligiblePaidDays: 26,
    applicableWorkingDays: 26,
    actualBasic: 13000,
    actualDa: 2600,
    actualBasicPlusDa: 15600,
    actualHra: 1300,
    actualOther: 500,
    actualEl: 600,
    totalActual: 18000,
    ratePerDay: 692,
    incentiveRatePerHour: 0,
    incentiveHours: '',
    earnedBasic: '13000',
    earnedDa: '2600',
    earnedHra: '1300',
    earnedOther: '500',
    earnedEl: '600',
    attendanceBonus: '500',
    incentive: '1250',
    bonus: '1299',
    isBonusAutoCalculated: true,
    isIncentiveAutoCalculated: true,
    isAttendanceBonusAutoCalculated: true,
    isBonusOverridden: false,
    isIncentiveOverridden: false,
    isAttendanceBonusOverridden: false,
    status: 'draft',
    remarks: '',
    isModified: false,
    hasRecord: true,
    hasStructure: true,
    hasAttendance: true,
    warnings: [],
  };

  it('1. Recalculates Earned Basic + DA and Statutory Bonus (8.33%) when changing Basic to ₹14,000 and DA to ₹3,000', () => {
    let row: EmployeeEarnedGridRow = { ...baseRow, earnedBasic: '14000', earnedDa: '3000' };
    row = recalculateRowEarnings(row, mockComponents, 'earnedBasic');

    const numBasic = Number(row.earnedBasic);
    const numDa = Number(row.earnedDa);
    const basicPlusDa = numBasic + numDa;

    expect(basicPlusDa).toBe(17000);
    // 17,000 * 8.33% = 1416.1 -> rounded to 1416
    expect(Number(row.bonus)).toBe(1416);
    expect(row.isBonusAutoCalculated).toBe(true);
    expect(row.isBonusOverridden).toBe(false);
  });

  it('2. Recalculates Statutory Bonus immediately when changing Earned Basic ALONE', () => {
    // Starting with DA = 2,600, change Basic to 14,000
    let row: EmployeeEarnedGridRow = { ...baseRow, earnedBasic: '14000', earnedDa: '2600' };
    row = recalculateRowEarnings(row, mockComponents, 'earnedBasic');

    const numBasic = Number(row.earnedBasic);
    const numDa = Number(row.earnedDa);
    const basicPlusDa = numBasic + numDa;

    expect(basicPlusDa).toBe(16600);
    // 16,600 * 8.33% = 1382.78 -> rounded to 1383
    expect(Number(row.bonus)).toBe(1383);
    expect(row.isBonusAutoCalculated).toBe(true);
  });

  it('3. Recalculates Statutory Bonus immediately when changing Earned DA ALONE', () => {
    // Starting with Basic = 13,000, change DA to 3,000
    let row: EmployeeEarnedGridRow = { ...baseRow, earnedBasic: '13000', earnedDa: '3000' };
    row = recalculateRowEarnings(row, mockComponents, 'earnedDa');

    const numBasic = Number(row.earnedBasic);
    const numDa = Number(row.earnedDa);
    const basicPlusDa = numBasic + numDa;

    expect(basicPlusDa).toBe(16000);
    // 16,000 * 8.33% = 1332.8 -> rounded to 1333
    expect(Number(row.bonus)).toBe(1333);
    expect(row.isBonusAutoCalculated).toBe(true);
  });

  it('4. Retains manual bonus override and prevents formula overwrite when Basic/DA changes', () => {
    let row: EmployeeEarnedGridRow = {
      ...baseRow,
      bonus: '2500',
      isBonusOverridden: true,
      isBonusAutoCalculated: false,
    };

    // User changes Basic to 14,000 and DA to 3,000
    row.earnedBasic = '14000';
    row.earnedDa = '3000';
    row = recalculateRowEarnings(row, mockComponents, 'earnedBasic');

    // Bonus must remain 2500 because it was manually overridden
    expect(Number(row.bonus)).toBe(2500);
    expect(row.isBonusOverridden).toBe(true);
    expect(row.isBonusAutoCalculated).toBe(false);
  });

  it('5. Successfully resets manual bonus override to formula calculation on reset action', () => {
    let row: EmployeeEarnedGridRow = {
      ...baseRow,
      earnedBasic: '14000',
      earnedDa: '3000',
      bonus: '2500',
      isBonusOverridden: true,
      isBonusAutoCalculated: false,
    };

    // User clicks reset to auto
    row = recalculateRowEarnings(row, mockComponents, undefined, 'bonus');

    expect(row.isBonusOverridden).toBe(false);
    expect(row.isBonusAutoCalculated).toBe(true);
    // Formula recalculates on 17,000 -> 1416
    expect(Number(row.bonus)).toBe(1416);
  });

  it('6. Recalculates Attendance Bonus and Incentive based on attendance and OT hours', () => {
    let row: EmployeeEarnedGridRow = {
      ...baseRow,
      workingDays: 26,
      payableDays: 26,
      presentDays: 26,
      otHours: 18.75, // Decimal OT precision
    };

    row = recalculateRowEarnings(row, mockComponents);

    // Full attendance bonus: 500
    expect(Number(row.attendanceBonus)).toBe(500);
    // Incentive with default rate multiplier (100): 18.75 * 100 = 1875
    expect(Number(row.incentive)).toBe(1875);

    // With employee-specific master incentive rate per hour: 18.75 * 75 = 1406
    const rowWithRate = recalculateRowEarnings({ ...row, incentiveRatePerHour: 75, incentiveHours: '18.75' }, mockComponents);
    expect(Number(rowWithRate.incentive)).toBe(1406);
  });

  it('7. Synchronizes Tab D edits with Tab E live ledger and KPI summaries', () => {
    const mockServerLedger: EmployeeEarningsResult[] = [
      {
        employeeId: 'emp_001',
        employeeCode: 'PAH001',
        employeeName: 'Ramesh Kumar',
        designation: 'Technician',
        department: 'Maintenance',
        clientId: 'client_paharpur',
        clientName: 'Paharpur Cooling Towers',
        month: '2026-09',
        hasStructure: true,
        hasAttendance: true,
        hasEarnedRecord: true,
        status: 'draft',
        warnings: [],
        totalCalendarDays: 30,
        periodDays: 30,
        workingDays: 26,
        presentDays: 26,
        halfDays: 0,
        absentDays: 0,
        paidLeaves: 0,
        weeklyOffs: 4,
        holidays: 0,
        publicHolidays: 0,
        unpaidLeaves: 0,
        payableDays: 26,
        otHours: 12.5,
        applicableWorkingDays: 26,
        eligiblePaidDays: 26,
        actualBasic: 13000,
        actualDa: 2600,
        actualBasicPlusDa: 15600,
        actualHra: 1300,
        actualOtherAllowance: 500,
        actualElWages: 600,
        totalActualEarnings: 18000,
        ratePerDay: 692,
        incentiveRatePerHour: 75,
        incentiveHours: 0,
        earnedBasic: 13000,
        earnedDa: 2600,
        earnedBasicPlusDa: 15600,
        earnedHra: 1300,
        earnedOtherAllowance: 500,
        earnedElWages: 600,
        totalEarnedSalary: 18000,
        attendanceBonus: 500,
        incentiveEarnings: 1250,
        bonus: 1299,
        totalAdditionalEarnings: 3049,
        totalEarnings: 21049,
      },
    ];

    // Unsaved live edit in Tab D
    const updatedGridRows: EmployeeEarnedGridRow[] = [
      {
        ...baseRow,
        earnedBasic: '14000',
        earnedDa: '3000',
        bonus: '1416',
        isModified: true,
      },
    ];

    const liveLedger = mergeLiveEarningsLedger(mockServerLedger, updatedGridRows);
    expect(liveLedger.length).toBe(1);

    const empE = liveLedger[0];
    expect(empE.earnedBasic).toBe(14000);
    expect(empE.earnedDa).toBe(3000);
    expect(empE.earnedBasicPlusDa).toBe(17000);
    expect(empE.bonus).toBe(1416);
    expect(empE.totalEarnedSalary).toBe(14000 + 3000 + 1300 + 500 + 600); // 19400
    expect(empE.totalAdditionalEarnings).toBe(500 + 1250 + 1416); // 3166
    expect(empE.totalEarnings).toBe(19400 + 3166); // 22566

    // Live KPI card summary
    const summary = computeLiveEarningsSummary(liveLedger);
    expect(summary.totalActual).toBe(18000);
    expect(summary.totalEarned).toBe(19400);
    expect(summary.totalAdditional).toBe(3166);
    expect(summary.totalEarnings).toBe(22566);
  });

  it('8. Base Statutory Bonus: Earned Basic = ₹13,000, Earned DA = ₹2,600 -> Bonus = ₹1,299 (nearest whole rupee)', () => {
    let row: EmployeeEarnedGridRow = { ...baseRow, earnedBasic: '13000', earnedDa: '2600' };
    row = recalculateRowEarnings(row, mockComponents, 'earnedBasic');

    const numBasic = Number(row.earnedBasic);
    const numDa = Number(row.earnedDa);
    const basicPlusDa = numBasic + numDa;

    expect(basicPlusDa).toBe(15600);
    // 15,600 * 8.33% = 1299.48 -> rounded to 1299
    expect(Number(row.bonus)).toBe(1299);
    expect(row.isBonusAutoCalculated).toBe(true);
  });

  it('9. Recalculates bonus when attendance/payableDays is 0 or pending but earned wages are entered in Tab D', () => {
    let row: EmployeeEarnedGridRow = {
      ...baseRow,
      payableDays: 0,
      eligiblePaidDays: 0,
      workingDays: 26,
      earnedBasic: '13000',
      earnedDa: '2600',
    };
    row = recalculateRowEarnings(row, mockComponents, 'earnedBasic');

    // 15,600 * 8.33% = 1299
    expect(Number(row.bonus)).toBe(1299);
    expect(row.isBonusAutoCalculated).toBe(true);
  });

  it('10. Simplified formula configuration: only Earned Basic included in wage base', () => {
    const basicOnlyComponents: SalaryComponentDefinition[] = mockComponents.map((c) => {
      if (c.code === 'statutory_bonus') {
        return {
          ...c,
          formulaDefinition: {
            ...c.formulaDefinition,
            bonusConfig: {
              ...c.formulaDefinition?.bonusConfig!,
              wageBase: 'earned_basic',
              percentageRate: 8.33,
              roundingRule: 'nearest',
            },
          },
        };
      }
      return c;
    });

    let row: EmployeeEarnedGridRow = { ...baseRow, earnedBasic: '13000', earnedDa: '2600' };
    row = recalculateRowEarnings(row, basicOnlyComponents, 'earnedBasic');

    // Only Earned Basic: 13,000 * 8.33% = 1082.9 -> rounded to 1083
    expect(Number(row.bonus)).toBe(1083);
    expect(row.isBonusAutoCalculated).toBe(true);
  });

  it('11. Simplified formula configuration: 10% rate on Earned Basic + DA', () => {
    const tenPercentComponents: SalaryComponentDefinition[] = mockComponents.map((c) => {
      if (c.code === 'statutory_bonus') {
        return {
          ...c,
          formulaDefinition: {
            ...c.formulaDefinition,
            bonusConfig: {
              ...c.formulaDefinition?.bonusConfig!,
              wageBase: 'earned_basic_da',
              percentageRate: 10,
              roundingRule: 'nearest',
            },
          },
        };
      }
      return c;
    });

    let row: EmployeeEarnedGridRow = { ...baseRow, earnedBasic: '13000', earnedDa: '2600' };
    row = recalculateRowEarnings(row, tenPercentComponents, 'earnedBasic');

    // 15,600 * 10% = 1560
    expect(Number(row.bonus)).toBe(1560);
    expect(row.isBonusAutoCalculated).toBe(true);
  });
});
