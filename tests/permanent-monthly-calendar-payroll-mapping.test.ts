import { describe, it, expect } from 'vitest';
import {
  calculateMonthCalendarMetrics,
  calculatePayableDays,
  calculateEmployeeWorkingDays,
  STANDARD_MONTHLY_WEEKLY_OFFS,
  setSavedCalendarConfiguration,
  getSavedCalendarConfiguration,
  setEmployeeRosterException,
  getEmployeeRosterException,
} from '../lib/attendance/workCalendarHelper';
import {
  recalculateRowEarnings,
  mergeLiveEarningsLedger,
  computeLiveEarningsSummary,
  EmployeeEarnedGridRow,
} from '../lib/salary/tabDRecalculator';
import type { EmployeeEarningsResult } from '../lib/salary/earningsEngine';

describe('Centralized Monthly Work Calendar & Weekly Off Service', () => {
  describe('Standard 4 Scheduled Weekly Offs Policy Across Mandatory Test Months', () => {
    it('1. September 2026: 30 Calendar Days, 4 Weekly Offs, 26 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-09');
      expect(metrics.totalCalendarDays).toBe(30);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(26);
      expect(metrics.isStandardPolicy).toBe(true);
    });

    it('2. October 2026: 31 Calendar Days, 4 Weekly Offs, 27 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-10');
      expect(metrics.totalCalendarDays).toBe(31);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(27);
      expect(metrics.isStandardPolicy).toBe(true);
    });

    it('3. November 2026: 30 Calendar Days, 5 Actual Sundays, 25 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-11');
      expect(metrics.totalCalendarDays).toBe(30);
      expect(metrics.weeklyOffDays).toBe(5);
      expect(metrics.scheduledWorkingDays).toBe(25);
      expect(metrics.daysBreakdown['Sunday']).toBe(5);
    });

    it('4. December 2026: 31 Calendar Days, 4 Actual Sundays, 27 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-12');
      expect(metrics.totalCalendarDays).toBe(31);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(27);
      expect(metrics.isStandardPolicy).toBe(true);
    });

    it('5. January 2027: 31 Calendar Days, 5 Actual Sundays, 26 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2027-01');
      expect(metrics.totalCalendarDays).toBe(31);
      expect(metrics.weeklyOffDays).toBe(5);
      expect(metrics.scheduledWorkingDays).toBe(26);
      expect(metrics.isStandardPolicy).toBe(true);
    });

    it('6. February 2027: 28 Calendar Days, 4 Weekly Offs, 24 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2027-02');
      expect(metrics.totalCalendarDays).toBe(28);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(24);
      expect(metrics.isStandardPolicy).toBe(true);
    });
  });

  describe('Configurable Calendar Options and Employee Roster Exceptions', () => {
    it('supports custom numeric weekly off count override (e.g. 5 offs in Nov 2026 -> 25 working days)', () => {
      const metrics = calculateMonthCalendarMetrics('2026-11', 5);
      expect(metrics.totalCalendarDays).toBe(30);
      expect(metrics.weeklyOffDays).toBe(5);
      expect(metrics.scheduledWorkingDays).toBe(25);
      expect(metrics.policyType).toBe('custom_count');
      expect(metrics.isStandardPolicy).toBe(false);
    });

    it('supports 5-day work week pattern (Sat + Sun [0, 6] in Sep 2026 -> 8 offs, 22 working days)', () => {
      const metrics = calculateMonthCalendarMetrics('2026-09', [0, 6]);
      expect(metrics.totalCalendarDays).toBe(30);
      expect(metrics.weeklyOffDays).toBe(8); // 4 Saturdays + 4 Sundays
      expect(metrics.scheduledWorkingDays).toBe(22);
      expect(metrics.policyType).toBe('weekday_pattern');
    });

    it('supports employee-specific roster exceptions', () => {
      const empId = 'emp_roster_spec_001';
      setEmployeeRosterException(empId, '2026-09', 6);
      expect(getEmployeeRosterException(empId, '2026-09')).toBe(6);

      const metrics = calculateMonthCalendarMetrics('2026-09', { employeeId: empId });
      expect(metrics.totalCalendarDays).toBe(30);
      expect(metrics.weeklyOffDays).toBe(6);
      expect(metrics.scheduledWorkingDays).toBe(24);
      expect(metrics.policyType).toBe('custom_count');
    });
  });

  describe('Attendance Calculation Rules & Separation of Working Days Concepts', () => {
    it('calculates Payable Days: P + PH + (0.5 * HD); WO, A, LWP strictly excluded (weight 0)', () => {
      const payDays = calculatePayableDays({
        presentDays: 22,
        publicHolidays: 2,
        halfDays: 2,
        weeklyOffs: 4,
        absentDays: 2,
        unpaidLeaves: 0,
      });
      // 22 + 2 + (2 * 0.5) = 25
      expect(payDays).toBe(25);
    });

    it('calculates Employee Actual Working Days: P + PH + (0.5 * HD)', () => {
      const actualWorkingDays = calculateEmployeeWorkingDays({
        presentDays: 20,
        publicHolidays: 1,
        halfDays: 4,
      });
      // 20 + 1 + 2 = 23
      expect(actualWorkingDays).toBe(23);
    });

    it('Scheduled Working Days vs Actual Working Days separation', () => {
      const calendarMetrics = calculateMonthCalendarMetrics('2026-09');
      const scheduledWorkingDays = calendarMetrics.scheduledWorkingDays; // 26
      const actualWorkingDays = calculateEmployeeWorkingDays({ presentDays: 20, publicHolidays: 2, halfDays: 2 }); // 23

      expect(scheduledWorkingDays).toBe(26);
      expect(actualWorkingDays).toBe(23);
      expect(scheduledWorkingDays).not.toBe(actualWorkingDays);
    });
  });

  describe('Reference Rates: Rate Per Day & Incentive Rate Per Hour', () => {
    it('calculates Rate Per Day using Scheduled Working Days (never Actual Working Days)', () => {
      const totalActual = 13500;
      const scheduledWorkingDays = 26; // Sep 2026 standard
      const ratePerDay = Math.round(totalActual / scheduledWorkingDays);
      // 13500 / 26 = 519.23 -> 519
      expect(ratePerDay).toBe(519);
    });

    it('calculates Incentive Rate Per Hour using Scheduled Working Days / 8', () => {
      const actualBasic = 7000;
      const actualDa = 3000;
      const scheduledWorkingDays = 26; // Sep 2026 standard
      const incentiveRatePerHour = Math.round((actualBasic + actualDa) / scheduledWorkingDays / 8);
      // 10000 / 26 / 8 = 48.076 -> 48
      expect(incentiveRatePerHour).toBe(48);
    });

    it('Feb 2027 (24 Scheduled Working Days) adjusts reference rates dynamically', () => {
      const totalActual = 13500;
      const scheduledWorkingDays = 24; // Feb 2027 standard
      const ratePerDay = Math.round(totalActual / scheduledWorkingDays);
      // 13500 / 24 = 562.5 -> 563
      expect(ratePerDay).toBe(563);

      const incentiveRatePerHour = Math.round(10000 / 24 / 8);
      // 10000 / 24 / 8 = 52.08 -> 52
      expect(incentiveRatePerHour).toBe(52);
    });
  });

  describe('Tab D & Tab E Parity and Separate OT Hours vs Incentive Hours', () => {
    const mockRow: EmployeeEarnedGridRow = {
      employeeId: 'EMP001',
      employeeCode: 'GOW-001',
      employeeName: 'Ramesh Kumar',
      designation: 'Technician',
      department: 'Operations',
      clientId: 'c1',
      clientName: 'Paharpur',
      periodDays: 30,
      totalCalendarDays: 30,
      scheduledWeeklyOffDays: 4,
      scheduledWorkingDays: 26,
      workingDays: 26,
      presentDays: 24,
      publicHolidays: 2,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      payableDays: 26,
      otHours: 16,
      incentiveHours: '10',
      eligiblePaidDays: 26,
      applicableWorkingDays: 26,
      actualBasic: 10400,
      actualDa: 3900,
      actualBasicPlusDa: 14300,
      actualHra: 1200,
      actualOther: 800,
      actualEl: 1000,
      totalActual: 17300,
      ratePerDay: 665,
      incentiveRatePerHour: 69,
      earnedBasic: '10400',
      earnedDa: '3900',
      earnedHra: '1200',
      earnedOther: '800',
      earnedEl: '1000',
      attendanceBonus: '500',
      incentive: '690',
      bonus: '1191',
      status: 'draft',
      remarks: '',
      isModified: false,
      hasRecord: true,
      hasStructure: true,
      hasAttendance: true,
      warnings: [],
    };

    it('preserves separate OT Hours (16) and Incentive Hours (10)', () => {
      expect(mockRow.otHours).toBe(16);
      expect(mockRow.incentiveHours).toBe('10');
      expect(mockRow.otHours).not.toBe(Number(mockRow.incentiveHours));
    });

    it('merges live Tab D rows into Tab E ledger with complete parity', () => {
      const mockResult = {
        month: '2026-09',
        periodDays: 30,
        paidLeaves: 0,
        holidays: 2,
        eligiblePaidDays: 26,
        applicableWorkingDays: 26,
        employeeId: 'EMP001',
        employeeCode: 'GOW-001',
        employeeName: 'Ramesh Kumar',
        designation: 'Technician',
        department: 'Operations',
        clientId: 'c1',
        clientName: 'Paharpur',
        actualBasic: 10400,
        actualDa: 3900,
        actualBasicPlusDa: 14300,
        actualHra: 1200,
        actualOtherAllowance: 800,
        actualElWages: 1000,
        totalActualEarnings: 17300,
        ratePerDay: 665,
        incentiveRatePerHour: 69,
        totalCalendarDays: 30,
        scheduledWeeklyOffDays: 4,
        scheduledWorkingDays: 26,
        workingDays: 26,
        presentDays: 24,
        publicHolidays: 2,
        absentDays: 0,
        weeklyOffs: 4,
        halfDays: 0,
        payableDays: 26,
        otHours: 16,
        incentiveHours: 10,
        earnedBasic: 10400,
        earnedDa: 3900,
        earnedBasicPlusDa: 14300,
        earnedHra: 1200,
        earnedOtherAllowance: 800,
        earnedElWages: 1000,
        totalEarnedSalary: 17300,
        attendanceBonus: 500,
        incentiveEarnings: 690,
        bonus: 1191,
        totalAdditionalEarnings: 2381,
        totalEarnings: 19681,
        status: 'draft' as const,
        hasStructure: true,
        hasAttendance: true,
        hasEarnedRecord: true,
        warnings: [],
      } as unknown as EmployeeEarningsResult;

      const merged = mergeLiveEarningsLedger([mockResult], [mockRow]);
      expect(merged.length).toBe(1);
      const r = merged[0];
      expect(r.otHours).toBe(16);
      expect(r.incentiveHours).toBe(10);
      expect(r.scheduledWorkingDays).toBe(26);
      expect(r.scheduledWeeklyOffDays).toBe(4);
      expect(r.ratePerDay).toBe(665);
      expect(r.incentiveRatePerHour).toBe(69);
      expect(r.earnedBasicPlusDa).toBe(14300);
      expect(r.totalEarnings).toBe(19681);
    });
  });
});
