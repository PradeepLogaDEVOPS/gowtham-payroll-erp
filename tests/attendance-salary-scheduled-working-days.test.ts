import { describe, it, expect } from 'vitest';
import {
  calculateMonthCalendarMetrics,
  calculatePayableDays,
  calculateEmployeeWorkingDays,
} from '../lib/attendance/workCalendarHelper';
import { calculateReferenceRates } from '../lib/salary/rateCalculator';
import { recalculateRowEarnings, EmployeeEarnedGridRow } from '../lib/salary/tabDRecalculator';

describe('Attendance and Salary Structure – Scheduled Working Days Mapping Test Suite', () => {
  describe('1. Dynamic Monthly Calendar Calculation (Not Hardcoded 26)', () => {
    it('September 2026: 30 Calendar Days, 4 Weekly Offs, 26 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-09');
      expect(metrics.totalCalendarDays).toBe(30);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(26);
      expect(metrics.isStandardPolicy).toBe(true);
    });

    it('November 2026: 30 Calendar Days, 5 Actual Sundays (25 Working Days) & Configurable 4 Offs (26 Working Days)', () => {
      // Dynamic calendar: 5 Sundays in Nov 2026 -> 25 working days
      const standardMetrics = calculateMonthCalendarMetrics('2026-11');
      expect(standardMetrics.totalCalendarDays).toBe(30);
      expect(standardMetrics.weeklyOffDays).toBe(5);
      expect(standardMetrics.scheduledWorkingDays).toBe(25);

      // Custom configuration override: 4 offs -> 26 working days
      const customMetrics = calculateMonthCalendarMetrics('2026-11', 4);
      expect(customMetrics.weeklyOffDays).toBe(4);
      expect(customMetrics.scheduledWorkingDays).toBe(26);
    });

    it('October 2026: 31 Calendar Days, 4 Sundays, 27 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-10', [0]);
      expect(metrics.totalCalendarDays).toBe(31);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(27);
    });

    it('February 2027: 28 Calendar Days, 4 Sundays, 24 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2027-02', [0]);
      expect(metrics.totalCalendarDays).toBe(28);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(24);
    });
  });

  describe('2. Attendance Grid Columns Order and Separation of Reference vs Employee Metrics', () => {
    it('Distinguishes Scheduled Working Days (monthly reference) from Actual Working Days (employee attendance)', () => {
      const sepMetrics = calculateMonthCalendarMetrics('2026-09', [0]);
      expect(sepMetrics.scheduledWorkingDays).toBe(26);

      // Employee 1: Present 24, HD 2 => Actual Working Days = 24 + 2*0.5 = 25
      const emp1ActualWD = calculateEmployeeWorkingDays({
        presentDays: 24,
        halfDays: 2,
      });
      expect(emp1ActualWD).toBe(25);

      // Employee 2: Present 18, HD 0 => Actual Working Days = 18
      const emp2ActualWD = calculateEmployeeWorkingDays({
        presentDays: 18,
        halfDays: 0,
      });
      expect(emp2ActualWD).toBe(18);

      // Scheduled Working Days remains 26 for both employees (common reference)
      expect(sepMetrics.scheduledWorkingDays).toBe(26);
      expect(emp2ActualWD).not.toBe(sepMetrics.scheduledWorkingDays);
    });

    it('Verifies Payable Days formula: P + PH + (0.5 * HD), excluding WO and Absent', () => {
      const payDays = calculatePayableDays({
        presentDays: 22,
        publicHolidays: 1,
        halfDays: 2, // 1 payable day
        weeklyOffs: 4, // 0 payable
        absentDays: 1, // 0 payable
      });
      expect(payDays).toBe(24); // 22 + 1 + 1 = 24
    });
  });

  describe('3. Rate Calculations Dynamic Denominator (Scheduled Working Days)', () => {
    const testEmployee = {
      actualBasic: 15000,
      actualDa: 3000,
      actualBasicPlusDa: 18000,
      actualHra: 1500,
      actualOtherAllowance: 1000,
      actualElWages: 1000,
      totalActual: 21500,
    };

    it('Sep 2026 (26 Scheduled Days): Computes Rate/Day and Incentive Rate/Hour with denominator 26', () => {
      const rates = calculateReferenceRates({
        ...testEmployee,
        scheduledWorkingDays: 26,
      });

      // Rate Per Day = ROUND(21500 / 26) = 827
      expect(rates.ratePerDay).toBe(827);
      // Incentive Rate Per Hour = ROUND(18000 / 26 / 8) = ROUND(86.538) = 87
      expect(rates.incentiveRatePerHour).toBe(87);
    });

    it('Nov 2026 (25 Scheduled Days): Computes Rate/Day and Incentive Rate/Hour with denominator 25', () => {
      const rates = calculateReferenceRates({
        ...testEmployee,
        scheduledWorkingDays: 25,
      });

      // Rate Per Day = ROUND(21500 / 25) = 860
      expect(rates.ratePerDay).toBe(860);
      // Incentive Rate Per Hour = ROUND(18000 / 25 / 8) = ROUND(90) = 90
      expect(rates.incentiveRatePerHour).toBe(90);
    });

    it('Never uses Actual Working Days as denominator for reference rates', () => {
      // Even if an employee was present only 10 days (Actual Working Days = 10)
      const rates = calculateReferenceRates({
        ...testEmployee,
        scheduledWorkingDays: 26,
        workingDays: 10,
      });

      // Denominator MUST remain scheduledWorkingDays (26), not workingDays (10)
      expect(rates.ratePerDay).toBe(827);
      expect(rates.ratePerDay).not.toBe(Math.round(21500 / 10));
    });
  });

  describe('4. Formula-Based Earned Salary Components with Scheduled Working Days Denominator', () => {
    it('Sep 2026 (26 scheduled days, 26 payable days): Full attendance earns 100% of master', () => {
      const mockRow = {
        employeeId: 'EMP001',
        employeeCode: 'GE001',
        employeeName: 'Ramesh Kumar',
        designation: 'Technician',
        department: 'Operations',
        clientId: 'C1',
        clientName: 'Paharpur Cooling Towers',
        periodDays: 30,
        totalCalendarDays: 30,
        scheduledWeeklyOffDays: 4,
        scheduledWorkingDays: 26,
        workingDays: 26,
        presentDays: 26,
        publicHolidays: 0,
        absentDays: 0,
        weeklyOffs: 4,
        halfDays: 0,
        payableDays: 26,
        otHours: 10,
        eligiblePaidDays: 26,
        applicableWorkingDays: 26,
        actualBasic: 15000,
        actualDa: 3000,
        actualBasicPlusDa: 18000,
        actualHra: 1500,
        actualOther: 1000,
        actualEl: 1000,
        totalActual: 21500,
        ratePerDay: 827,
        incentiveRatePerHour: 87,
        incentiveHours: '10',
        earnedBasic: '',
        earnedDa: '',
        earnedHra: '1500',
        earnedOther: '',
        earnedEl: '',
        attendanceBonus: '',
        incentive: '',
        bonus: '',
        status: 'draft',
        remarks: '',
        isModified: false,
        hasRecord: true,
        hasStructure: true,
        hasAttendance: true,
        warnings: [],
      } as unknown as EmployeeEarnedGridRow;

      const components = [
        { code: 'earned_basic', formulaText: 'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)' },
        { code: 'earned_da', formulaText: 'ROUND((actual_da / scheduled_working_days) * payable_days, 0)' },
        { code: 'earned_el_wages', formulaText: 'ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)' },
        { code: 'earned_other_allowance', formulaText: 'ROUND((actual_other_allowance / scheduled_working_days) * payable_days, 0)' },
        { code: 'incentive', formulaText: 'incentive_rate_per_hour * ot_hours' },
      ] as any;

      const updated = recalculateRowEarnings(mockRow, components);

      // (15000 / 26) * 26 = 15000
      expect(Number(updated.earnedBasic)).toBe(15000);
      // (3000 / 26) * 26 = 3000
      expect(Number(updated.earnedDa)).toBe(3000);
      // (1000 / 26) * 26 = 1000
      expect(Number(updated.earnedEl)).toBe(1000);
      // (1000 / 26) * 26 = 1000
      expect(Number(updated.earnedOther)).toBe(1000);
      // 87 * 10 = 870
      expect(Number(updated.incentive)).toBe(870);
    });

    it('Nov 2026 (25 scheduled days, 20 payable days): Prorated calculation with denominator 25', () => {
      const mockRow = {
        employeeId: 'EMP001',
        employeeCode: 'GE001',
        employeeName: 'Ramesh Kumar',
        designation: 'Technician',
        department: 'Operations',
        clientId: 'C1',
        clientName: 'Paharpur Cooling Towers',
        periodDays: 30,
        totalCalendarDays: 30,
        scheduledWeeklyOffDays: 5,
        scheduledWorkingDays: 25,
        workingDays: 20,
        presentDays: 20,
        publicHolidays: 0,
        absentDays: 5,
        weeklyOffs: 5,
        halfDays: 0,
        payableDays: 20,
        otHours: 8,
        eligiblePaidDays: 20,
        applicableWorkingDays: 20,
        actualBasic: 15000,
        actualDa: 3000,
        actualBasicPlusDa: 18000,
        actualHra: 1500,
        actualOther: 1000,
        actualEl: 1000,
        totalActual: 21500,
        ratePerDay: 860,
        incentiveRatePerHour: 90,
        incentiveHours: '8',
        earnedBasic: '',
        earnedDa: '',
        earnedHra: '1500',
        earnedOther: '',
        earnedEl: '',
        attendanceBonus: '',
        incentive: '',
        bonus: '',
        status: 'draft',
        remarks: '',
        isModified: false,
        hasRecord: true,
        hasStructure: true,
        hasAttendance: true,
        warnings: [],
      } as unknown as EmployeeEarnedGridRow;

      const components = [
        { code: 'earned_basic', formulaText: 'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)' },
        { code: 'earned_da', formulaText: 'ROUND((actual_da / scheduled_working_days) * payable_days, 0)' },
        { code: 'earned_el_wages', formulaText: 'ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)' },
        { code: 'earned_other_allowance', formulaText: 'ROUND((actual_other_allowance / scheduled_working_days) * payable_days, 0)' },
        { code: 'incentive', formulaText: 'incentive_rate_per_hour * ot_hours' },
      ] as any;

      const updated = recalculateRowEarnings(mockRow, components);

      // (15000 / 25) * 20 = 12000
      expect(Number(updated.earnedBasic)).toBe(12000);
      // (3000 / 25) * 20 = 2400
      expect(Number(updated.earnedDa)).toBe(2400);
      // (1000 / 25) * 20 = 800
      expect(Number(updated.earnedEl)).toBe(800);
      // (1000 / 25) * 20 = 800
      expect(Number(updated.earnedOther)).toBe(800);
      // 90 * 8 = 720
      expect(Number(updated.incentive)).toBe(720);
    });
  });
});
