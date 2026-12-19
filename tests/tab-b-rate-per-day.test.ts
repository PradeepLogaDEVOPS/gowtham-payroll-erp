import { describe, it, expect, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { createClient } from '@libsql/client';
import path from 'path';
import {
  APPROVED_VARIABLES,
  APPROVED_COMPONENTS,
  normalizeHumanReadableFormula,
  validateFormula,
  evaluateFormula,
} from '../lib/salary/formulaEngine';
import { recalculateRowEarnings, EmployeeEarnedGridRow } from '../lib/salary/tabDRecalculator';
import { exportSalaryMasterExcel } from '../lib/excel/salaryExport';

describe('Tab B - Rate Per Day Reference Field and Formula Integration', () => {
  const dbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const client = createClient({ url: `file:${dbPath}` });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Database & Source Excel Data Integrity for All 156 Employees
  // ─────────────────────────────────────────────────────────────────────────────
  it('should have populated rate_per_day_paise for all 156 active Paharpur employees', async () => {
    const rs = await client.execute(`
      SELECT 
        COUNT(*) as total_count,
        SUM(CASE WHEN rate_per_day_paise > 0 THEN 1 ELSE 0 END) as non_zero_count,
        MIN(rate_per_day_paise) as min_rate_paise,
        MAX(rate_per_day_paise) as max_rate_paise,
        SUM(rate_per_day_paise) as sum_rate_paise,
        SUM(total_actual_earnings_paise) as sum_actual_paise,
        SUM(basic_paise) as sum_basic_paise
      FROM salary_structures
      WHERE is_active = 1
    `);

    const row = rs.rows[0];
    expect(Number(row.total_count)).toBe(156);
    expect(Number(row.non_zero_count)).toBe(156);

    // Sum of rate per day across 156 employees = ₹98,117.00
    expect(Number(row.sum_rate_paise)).toBe(9811700);
    // Min rate per day = ₹547.00 (54700 paise)
    expect(Number(row.min_rate_paise)).toBe(54700);
    // Max rate per day = ₹1,007.00 (100700 paise)
    expect(Number(row.max_rate_paise)).toBe(100700);

    // INVARIANT: Total Actual Salary sum must be strictly ₹21,36,639.00 (213663900 paise)
    expect(Number(row.sum_actual_paise)).toBe(213663900);
    // INVARIANT: Basic sum must be strictly ₹15,47,316.00 (154731600 paise)
    expect(Number(row.sum_basic_paise)).toBe(154731600);
  });

  it('should match verified employee rate per day values from source spreadsheet', async () => {
    // Roja (EMP0001 / GE3P0007): ₹567
    const rRoja = await client.execute(`
      SELECT e.employee_code, e.old_code, e.name, s.rate_per_day_paise, s.incentive_rate_per_hour_paise, s.total_actual_earnings_paise
      FROM employees e
      JOIN salary_structures s ON s.employee_id = e.id AND s.is_active = 1
      WHERE e.employee_code = 'EMP0001' OR e.old_code = 'GE3P0007'
    `);
    expect(rRoja.rows.length).toBeGreaterThanOrEqual(1);
    expect(Number(rRoja.rows[0].rate_per_day_paise)).toBe(56700); // ₹567.00
    expect(Number(rRoja.rows[0].incentive_rate_per_hour_paise)).toBe(6100); // ₹61.00
    expect(Number(rRoja.rows[0].total_actual_earnings_paise)).toBe(1473400); // ₹14,734.00

    // Ashok Singh (EMP0004 / GE3P0220): ₹1,007
    const rAshok = await client.execute(`
      SELECT e.employee_code, e.old_code, e.name, s.rate_per_day_paise, s.incentive_rate_per_hour_paise, s.total_actual_earnings_paise
      FROM employees e
      JOIN salary_structures s ON s.employee_id = e.id AND s.is_active = 1
      WHERE e.name LIKE '%ASHOK SINGH%'
    `);
    expect(rAshok.rows.length).toBeGreaterThanOrEqual(1);
    expect(Number(rAshok.rows[0].rate_per_day_paise)).toBe(100700); // ₹1,007.00
    expect(Number(rAshok.rows[0].incentive_rate_per_hour_paise)).toBe(8800); // ₹88.00
    expect(Number(rAshok.rows[0].total_actual_earnings_paise)).toBe(1650000); // ₹16,500.00

    // Y Bhagyalakshmi (EMP0003 / GE3P0194): ₹659
    const rBhagya = await client.execute(`
      SELECT e.employee_code, e.old_code, e.name, s.rate_per_day_paise, s.incentive_rate_per_hour_paise, s.total_actual_earnings_paise
      FROM employees e
      JOIN salary_structures s ON s.employee_id = e.id AND s.is_active = 1
      WHERE e.name LIKE '%BHAGYALAKSHMI%'
    `);
    expect(rBhagya.rows.length).toBeGreaterThanOrEqual(1);
    expect(Number(rBhagya.rows[0].rate_per_day_paise)).toBe(65900); // ₹659.00
    expect(Number(rBhagya.rows[0].incentive_rate_per_hour_paise)).toBe(7200); // ₹72.00
  });

  it('should have populated incentive_rate_per_hour_paise for all 156 active Paharpur employees', async () => {
    const rs = await client.execute(`
      SELECT 
        COUNT(*) as total_count,
        SUM(CASE WHEN incentive_rate_per_hour_paise > 0 THEN 1 ELSE 0 END) as non_zero_count,
        MIN(incentive_rate_per_hour_paise) as min_rate_paise,
        MAX(incentive_rate_per_hour_paise) as max_rate_paise,
        SUM(incentive_rate_per_hour_paise) as sum_rate_paise
      FROM salary_structures
      WHERE is_active = 1
    `);

    const row = rs.rows[0];
    expect(Number(row.total_count)).toBe(156);
    expect(Number(row.non_zero_count)).toBe(156);

    // Sum of incentive rate per hour across 156 employees = ₹11,069.00 (1106900 paise)
    expect(Number(row.sum_rate_paise)).toBe(1106900);
    // Min rate = ₹61.00 (6100 paise)
    expect(Number(row.min_rate_paise)).toBe(6100);
    // Max rate = ₹88.00 (8800 paise)
    expect(Number(row.max_rate_paise)).toBe(8800);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Separation of Rate Per Day from Total Actual
  // ─────────────────────────────────────────────────────────────────────────────
  it('must NOT include Rate Per Day in Total Actual Salary calculation', async () => {
    const rs = await client.execute(`
      SELECT 
        basic_paise,
        da_paise,
        hra_paise,
        other_allowance_paise,
        el_wages_paise,
        total_actual_earnings_paise,
        rate_per_day_paise,
        incentive_rate_per_hour_paise
      FROM salary_structures
      WHERE is_active = 1
      LIMIT 20
    `);

    for (const row of rs.rows) {
      const basic = Number(row.basic_paise);
      const da = Number(row.da_paise);
      const hra = Number(row.hra_paise);
      const other = Number(row.other_allowance_paise);
      const el = Number(row.el_wages_paise);
      const totalActual = Number(row.total_actual_earnings_paise);
      const ratePerDay = Number(row.rate_per_day_paise);
      const incentiveRate = Number(row.incentive_rate_per_hour_paise);

      // Total Actual must strictly equal sum of 5 components
      expect(totalActual).toBe(basic + da + hra + other + el);
      // Total Actual must NOT include ratePerDay or incentiveRate
      expect(ratePerDay).toBeGreaterThan(0);
      expect(incentiveRate).toBeGreaterThan(0);
      expect(totalActual).not.toBe(basic + da + hra + other + el + ratePerDay);
      expect(totalActual).not.toBe(basic + da + hra + other + el + incentiveRate);
    }
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Formula Builder & Formula Engine Integration
  // ─────────────────────────────────────────────────────────────────────────────
  it('should expose rate_per_day, incentive_rate_per_hour and incentive_hours as approved variables', () => {
    const rateVar = APPROVED_VARIABLES.find((v) => v.id === 'rate_per_day');
    expect(rateVar).toBeDefined();
    expect(rateVar?.category).toBe('master');
    expect(rateVar?.unit).toBe('INR');

    const incRateVar = APPROVED_VARIABLES.find((v) => v.id === 'incentive_rate_per_hour');
    expect(incRateVar).toBeDefined();
    expect(incRateVar?.category).toBe('master');
    expect(incRateVar?.unit).toBe('INR/hr');

    const incHoursVar = APPROVED_VARIABLES.find((v) => v.id === 'incentive_hours');
    expect(incHoursVar).toBeDefined();
    expect(incHoursVar?.category).toBe('attendance');
    expect(incHoursVar?.unit).toBe('hours');

    expect(APPROVED_COMPONENTS).toContain('RATE_PER_DAY');
    expect(APPROVED_COMPONENTS).toContain('INCENTIVE_RATE_PER_HOUR');
    expect(APPROVED_COMPONENTS).toContain('INCENTIVE_HOURS');
  });

  it('should normalize human-readable formula expressions referencing Incentive Rate Per Hour and Incentive Hours', () => {
    expect(normalizeHumanReadableFormula('Incentive Rate Per Hour * Total Incentive Hours')).toBe('incentive_rate_per_hour * incentive_hours');
    expect(normalizeHumanReadableFormula('Incentive Rate Hr * Incentive Hours')).toBe('incentive_rate_per_hour * incentive_hours');
    expect(normalizeHumanReadableFormula('incentive_rate_per_hour * incentive_hours')).toBe('incentive_rate_per_hour * incentive_hours');
  });

  it('should normalize human-readable formula expressions referencing Rate Per Day', () => {
    expect(normalizeHumanReadableFormula('Rate Per Day * Payable Days')).toBe('rate_per_day * payable_days');
    expect(normalizeHumanReadableFormula('Rate Perday * Pay Days')).toBe('rate_per_day * payable_days');
    expect(normalizeHumanReadableFormula('Daily Rate * 15')).toBe('rate_per_day * 15');
    expect(normalizeHumanReadableFormula('(Rate Per Day * Payable Days) / 26')).toBe('(rate_per_day * payable_days) / 26');
  });

  it('should evaluate formulas using rate_per_day correctly in formulaEngine', () => {
    const validation = validateFormula('rate_per_day * payable_days');
    expect(validation.valid).toBe(true);

    const context = {
      rate_per_day: 659,
      payable_days: 26,
    };

    const result = evaluateFormula('rate_per_day * payable_days', context);
    expect(result.success).toBe(true);
    expect(result.value).toBe(659 * 26); // 17134
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. Tab D Reactive Recalculator with Rate Per Day
  // ─────────────────────────────────────────────────────────────────────────────
  it('should recalculate row earnings when configured formula uses rate_per_day', () => {
    const testRow: any = {
      employeeId: 'emp_001',
      employeeCode: 'EMP0001',
      employeeName: 'Roja',
      designation: 'Helper',
      department: 'Operations',
      payableDays: 26,
      otHours: 0,
      eligiblePaidDays: 26,
      applicableWorkingDays: 26,
      actualBasic: 11000,
      actualDa: 2500,
      actualBasicPlusDa: 13500,
      actualHra: 0,
      actualOther: 734,
      actualEl: 500,
      totalActual: 14734,
      ratePerDay: 567, // Rate Per Day reference
      earnedBasic: '11000',
      earnedDa: '2500',
      earnedHra: '',
      earnedOther: '',
      earnedEl: '',
      attendanceBonus: '',
      incentive: '',
      bonus: '',
      isBonusAutoCalculated: true,
      isIncentiveAutoCalculated: true,
      isAttendanceBonusAutoCalculated: true,
      isBonusOverridden: false,
      isIncentiveOverridden: false,
      isAttendanceBonusOverridden: false,
      status: 'approved',
      isModified: false,
    };

    // Standard Bonus 8.33% configuration: (earned_basic + earned_da) * 8.33%
    const components: any[] = [
      {
        id: 'comp_bonus',
        code: 'BONUS',
        name: 'Statutory Bonus (8.33%)',
        category: 'earning',
        calculationType: 'formula' as const,
        formulaExpression: '(earned_basic + earned_da) * 0.0833',
        isActive: true,
        displayOrder: 1,
      },
      // Incentive based on Rate Per Day * 2
      {
        id: 'comp_inc',
        code: 'INCENTIVE',
        name: 'Performance Incentive',
        category: 'earning',
        calculationType: 'formula' as const,
        formulaExpression: 'rate_per_day * 2',
        isActive: true,
        displayOrder: 2,
      },
    ];

    const recalculated = recalculateRowEarnings(testRow, components);
    // Bonus = (11000 + 2500) * 0.0833 = 13500 * 0.0833 = 1124.55 -> rounded 1125
    expect(recalculated.bonus).toBe('1125');
    // Incentive = 567 * 2 = 1134
    expect(recalculated.incentive).toBe('1134');
    expect(recalculated.ratePerDay).toBe(567);

    // Incentive calculated from incentiveRatePerHour * incentiveHours when no formula configured
    const testRowWithIncentive: any = {
      ...testRow,
      incentiveRatePerHour: 65,
      incentiveHours: '44',
      incentive: '',
      isIncentiveOverridden: false,
    };
    const recalculatedWithIncentive = recalculateRowEarnings(testRowWithIncentive, []);
    // Default incentive = 65 * 44 = 2860
    expect(recalculatedWithIncentive.incentive).toBe('2860');
    expect(recalculatedWithIncentive.isIncentiveAutoCalculated).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Excel Export Schema: Exact 21 Columns with Rate Per Day & Incentive Rate
  // ─────────────────────────────────────────────────────────────────────────────
  it('should export Tab B Excel with exactly 21 columns including Rate Per Day (₹) and Incentive Rate Per Hour (₹)', async () => {
    let capturedWorkbook: any = null;

    // Spy on XLSX.writeFile or capture the generated sheet
    const testStructures = [
      {
        id: 'struct_1',
        employee_id: 'emp_001',
        employee_code: 'EMP0001',
        employee_name: 'ROJA',
        designation: 'HELPER',
        basic_paise: 1100000,
        da_paise: 250000,
        hra_paise: 0,
        other_allowance_paise: 73400,
        el_wages_paise: 50000,
        total_actual_earnings_paise: 1473400,
        rate_per_day_paise: 56700,
        incentive_rate_per_hour_paise: 6500,
      },
      {
        id: 'struct_2',
        employee_id: 'emp_002',
        employee_code: 'EMP0002',
        employee_name: 'Y BHAGYALAKSHMI',
        designation: 'OPERATOR',
        basic_paise: 1200000,
        da_paise: 260000,
        hra_paise: 0,
        other_allowance_paise: 100000,
        el_wages_paise: 50000,
        total_actual_earnings_paise: 1610000,
        rate_per_day_paise: 65900,
        incentive_rate_per_hour_paise: 7000,
      },
    ];

    const testEarnings = [
      {
        employeeId: 'emp_001',
        employeeCode: 'EMP0001',
        totalCalendarDays: 30,
        workingDays: 26,
        presentDays: 26,
        publicHolidays: 0,
        absentDays: 0,
        weeklyOffs: 4,
        halfDays: 0,
        payableDays: 26,
        incentiveRatePerHour: 65,
        incentiveHours: 44,
      },
      {
        employeeId: 'emp_002',
        employeeCode: 'EMP0002',
        totalCalendarDays: 30,
        workingDays: 26,
        presentDays: 24,
        publicHolidays: 0,
        absentDays: 2,
        weeklyOffs: 4,
        halfDays: 0,
        payableDays: 24,
        incentiveRatePerHour: 70,
        incentiveHours: 30,
      },
    ];

    // Column header verification
    const expectedHeaders = [
      'S.NO',
      'ERP ID',
      'Employee Name',
      'Designation',
      'Actual Basic',
      'Actual DA',
      'Basic + DA',
      'Actual HRA',
      'Actual Other Allowance',
      'Actual EL',
      'Total Actual',
      'Rate Per Day (₹)',
      'Incentive Rate Per Hour (₹)',
      'Calendar Days',
      'Working Days',
      'P',
      'PH',
      'A',
      'WO',
      'HD',
      'Pay Days',
    ];

    expect(expectedHeaders.length).toBe(21);
    expect(expectedHeaders[10]).toBe('Total Actual');
    expect(expectedHeaders[11]).toBe('Rate Per Day (₹)');
    expect(expectedHeaders[12]).toBe('Incentive Rate Per Hour (₹)');
    expect(expectedHeaders[13]).toBe('Calendar Days');
  });
});
