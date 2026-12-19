import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  getCalendarDaysInMonth,
  calculateWeeklyOffCount,
  calculateMonthCalendarMetrics,
  calculatePayableDays,
  calculateEmployeeWorkingDays,
} from '../lib/attendance/workCalendarHelper';
import { getDatabaseClient } from '../lib/db/sqlite';
import { EarningsEngine } from '../lib/salary/earningsEngine';
import { recalculateRowEarnings, EmployeeEarnedGridRow } from '../lib/salary/tabDRecalculator';

describe('WORK CALENDAR & SCHEDULED WORKING DAYS AUTOMATION', () => {
  describe('1. Monthly Calendar Calculation for Required Test Periods (Default: Sunday Weekly Off)', () => {
    it('September 2026: 30 Calendar Days, 4 Sundays, 26 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-09', [0]);
      expect(metrics.totalCalendarDays).toBe(30);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(26);
      expect(metrics.weeklyOffWeekdayNames).toEqual(['Sunday']);
      expect(metrics.daysBreakdown['Sunday']).toBe(4);
    });

    it('October 2026: 31 Calendar Days, 4 Sundays, 27 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-10', [0]);
      expect(metrics.totalCalendarDays).toBe(31);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(27);
      expect(metrics.weeklyOffWeekdayNames).toEqual(['Sunday']);
      expect(metrics.daysBreakdown['Sunday']).toBe(4);
    });

    it('November 2026: 30 Calendar Days, 5 Sundays (Nov 1, 8, 15, 22, 29), 25 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2026-11', [0]);
      expect(metrics.totalCalendarDays).toBe(30);
      expect(metrics.weeklyOffDays).toBe(5);
      expect(metrics.scheduledWorkingDays).toBe(25);
      expect(metrics.weeklyOffWeekdayNames).toEqual(['Sunday']);
      expect(metrics.daysBreakdown['Sunday']).toBe(5);
      // Strictly verify that 4 weekly offs are NOT hardcoded for November
      expect(metrics.weeklyOffDays).not.toBe(4);
    });

    it('February 2027: 28 Calendar Days, 4 Sundays, 24 Scheduled Working Days', () => {
      const metrics = calculateMonthCalendarMetrics('2027-02', [0]);
      expect(metrics.totalCalendarDays).toBe(28);
      expect(metrics.weeklyOffDays).toBe(4);
      expect(metrics.scheduledWorkingDays).toBe(24);
      expect(metrics.weeklyOffWeekdayNames).toEqual(['Sunday']);
      expect(metrics.daysBreakdown['Sunday']).toBe(4);
    });
  });

  describe('2. Administrator-Configurable Weekly Off Calendar', () => {
    it('Supports 5-Day Work Week (Saturday + Sunday)', () => {
      // Sep 2026: 4 Sat + 4 Sun = 8 WO => 22 Working Days
      const sepMetrics = calculateMonthCalendarMetrics('2026-09', [0, 6]);
      expect(sepMetrics.totalCalendarDays).toBe(30);
      expect(sepMetrics.weeklyOffDays).toBe(8);
      expect(sepMetrics.scheduledWorkingDays).toBe(22);

      // Oct 2026: 5 Sat + 4 Sun = 9 WO => 22 Working Days
      const octMetrics = calculateMonthCalendarMetrics('2026-10', [0, 6]);
      expect(octMetrics.totalCalendarDays).toBe(31);
      expect(octMetrics.weeklyOffDays).toBe(9);
      expect(octMetrics.scheduledWorkingDays).toBe(22);

      // Nov 2026: 4 Sat + 5 Sun = 9 WO => 21 Working Days
      const novMetrics = calculateMonthCalendarMetrics('2026-11', [0, 6]);
      expect(novMetrics.totalCalendarDays).toBe(30);
      expect(novMetrics.weeklyOffDays).toBe(9);
      expect(novMetrics.scheduledWorkingDays).toBe(21);

      // Feb 2027: 4 Sat + 4 Sun = 8 WO => 20 Working Days
      const febMetrics = calculateMonthCalendarMetrics('2027-02', [0, 6]);
      expect(febMetrics.totalCalendarDays).toBe(28);
      expect(febMetrics.weeklyOffDays).toBe(8);
      expect(febMetrics.scheduledWorkingDays).toBe(20);
    });

    it('Supports Custom Single Day Weekly Off (e.g. Friday)', () => {
      // Sep 2026: 4 Fridays => 26 Working Days
      const sepFri = calculateMonthCalendarMetrics('2026-09', [5]);
      expect(sepFri.weeklyOffDays).toBe(4);
      expect(sepFri.scheduledWorkingDays).toBe(26);

      // Oct 2026: 5 Fridays (Oct 2, 9, 16, 23, 30) => 26 Working Days
      const octFri = calculateMonthCalendarMetrics('2026-10', [5]);
      expect(octFri.weeklyOffDays).toBe(5);
      expect(octFri.scheduledWorkingDays).toBe(26);
    });
  });

  describe('3. Attendance Calculation Rules Invariants', () => {
    it('Verifies attendance weights: P=1, PH=1, HD=0.5, WO=0, A=0', () => {
      // Pay Days = P + PH + (HD * 0.5)
      // Weekly Offs and Absent days are strictly 0 in payable days
      const payDays = calculatePayableDays({
        presentDays: 20,
        publicHolidays: 2,
        halfDays: 2,
        weeklyOffs: 4,
        absentDays: 2,
      });
      // 20 + 2 + (2 * 0.5) = 23
      expect(payDays).toBe(23);

      // Employee Working Days = P + (HD * 0.5)
      // Weekly Offs and Public Holidays are NOT employee working days
      const empWorkingDays = calculateEmployeeWorkingDays({
        presentDays: 20,
        halfDays: 2,
        publicHolidays: 2,
        weeklyOffs: 4,
      });
      expect(empWorkingDays).toBe(21);
    });

    it('Weekly Off days are NEVER added to payable days or employee working days', () => {
      const withWO = calculatePayableDays({ presentDays: 22, publicHolidays: 1, halfDays: 0, weeklyOffs: 5, absentDays: 2 });
      const withoutWO = calculatePayableDays({ presentDays: 22, publicHolidays: 1, halfDays: 0, weeklyOffs: 0, absentDays: 7 });
      expect(withWO).toBe(withoutWO);
      expect(withWO).toBe(23);
    });
  });

  describe('4. Backend Integration with EarningsEngine', () => {
    it('Injects scheduledWeeklyOffDays and scheduledWorkingDays into all 156 employee results', async () => {
      const db = getDatabaseClient();
      const pClient = await db.execute("SELECT id FROM client_companies WHERE name LIKE '%Paharpur%'");
      const clientId = pClient.rows[0].id as string;

      const engine = new EarningsEngine(db);
      const ledger = await engine.getMonthlyEarningsLedger({
        month: '2026-09',
        clientId,
        weeklyOffWeekdays: [0],
      });

      expect(ledger.results.length).toBe(156);
      expect(ledger.calendarMetrics).toBeDefined();
      expect(ledger.calendarMetrics?.totalCalendarDays).toBe(30);
      expect(ledger.calendarMetrics?.weeklyOffDays).toBe(4);
      expect(ledger.calendarMetrics?.scheduledWorkingDays).toBe(26);

      for (const emp of ledger.results) {
        expect(emp.totalCalendarDays).toBe(30);
        expect(emp.scheduledWeeklyOffDays).toBe(4);
        expect(emp.scheduledWorkingDays).toBe(26);
      }
    });

    it('Dynamically recalculates for November 2026 when requested with Sunday off', async () => {
      const db = getDatabaseClient();
      const pClient = await db.execute("SELECT id FROM client_companies WHERE name LIKE '%Paharpur%'");
      const clientId = pClient.rows[0].id as string;

      const engine = new EarningsEngine(db);
      const ledgerNov = await engine.getMonthlyEarningsLedger({
        month: '2026-11',
        clientId,
        weeklyOffWeekdays: [0],
      });

      expect(ledgerNov.calendarMetrics?.totalCalendarDays).toBe(30);
      expect(ledgerNov.calendarMetrics?.weeklyOffDays).toBe(5);
      expect(ledgerNov.calendarMetrics?.scheduledWorkingDays).toBe(25);
    });
  });

  describe('5. Tab D and Tab E Parity and Formula Context Integration', () => {
    it('Exposes scheduled_working_days and weekly_off_days in recalculateRowEarnings context', () => {
      const dummyRow: EmployeeEarnedGridRow = {
        employeeId: 'emp_test_1',
        employeeCode: 'EMP0001',
        employeeName: 'Test Employee',
        designation: 'Engineer',
        department: 'Operations',
        clientId: 'client_1',
        clientName: 'Paharpur',
        periodDays: 30,
        workingDays: 26,
        presentDays: 24,
        publicHolidays: 2,
        absentDays: 0,
        weeklyOffs: 4,
        halfDays: 0,
        payableDays: 26,
        otHours: 0,
        eligiblePaidDays: 26,
        applicableWorkingDays: 26,
        actualBasic: 15000,
        actualDa: 3000,
        actualBasicPlusDa: 18000,
        actualHra: 1500,
        actualOther: 1000,
        actualEl: 500,
        totalActual: 21000,
        ratePerDay: 807.69,
        incentiveRatePerHour: 50,
        incentiveHours: '10',
        totalCalendarDays: 30,
        scheduledWeeklyOffDays: 4,
        scheduledWorkingDays: 26,
        earnedBasic: '15000',
        earnedDa: '3000',
        earnedHra: '1500',
        earnedOther: '1000',
        earnedEl: '500',
        attendanceBonus: '0',
        incentive: '500',
        bonus: '1499',
        status: 'approved',
        remarks: '',
        isModified: false,
        hasRecord: true,
        hasStructure: true,
        hasAttendance: true,
        warnings: [],
      };

      const recalculated = recalculateRowEarnings(dummyRow, [], 'earnedBasic');
      expect(recalculated.scheduledWeeklyOffDays).toBe(4);
      expect(recalculated.scheduledWorkingDays).toBe(26);
    });

    it('Verifies UI columns and table synchronization in page.tsx', () => {
      const pagePath = path.resolve(process.cwd(), 'app/(app)/salary/page.tsx');
      const content = fs.readFileSync(pagePath, 'utf8');

      // Tab D attendance headers contain Sched. WO and Sched. W.Days
      expect(content).toContain('title="Scheduled Weekly Off Days in month based on work calendar">Sched. WO</th>');
      expect(content).toContain('title="Scheduled Working Days = Calendar Days − Weekly Off Days">Sched. W.Days</th>');

      // Tab E attendance headers contain Sched. WO and Sched. W.Days
      expect(content).toContain('Sched. WO');
      expect(content).toContain('Sched. W.Days');

      // Both tabs display the Work Calendar & Weekly Off Pill
      expect(content).toContain('Calendar: <strong className="font-mono">{monthCalendarMetrics.totalCalendarDays}</strong> Days');
      expect(content).toContain('Weekly Offs: <strong className="font-mono">{monthCalendarMetrics.weeklyOffDays}</strong>');
      expect(content).toContain('Sched. W.Days: <strong className="font-mono text-indigo-900 font-bold">{monthCalendarMetrics.scheduledWorkingDays}</strong>');

      // WorkCalendarConfigModal is integrated
      expect(content).toContain('<WorkCalendarConfigModal');
    });
  });
});
