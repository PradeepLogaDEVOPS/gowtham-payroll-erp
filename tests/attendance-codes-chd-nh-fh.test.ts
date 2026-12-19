import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_STATUSES,
  calculateMonthlyAttendance,
  calculatePayableDays,
  calculatePresentDays,
  calculateTotalWorkingDays,
} from '@/lib/attendance/calculations';
import { ATTENDANCE_CODE_ENUM } from '@/lib/validations/attendance';
import { STANDARD_ERP_ATTENDANCE_CODES } from '@/lib/excel/attendanceImport';
import type { DailyAttendanceRecord, Employee } from '@/lib/types/domain';

function makeDailyRecord(
  employeeId: string,
  date: string,
  status: DailyAttendanceRecord['status']
): DailyAttendanceRecord {
  return {
    id: `rec_${employeeId}_${date}`,
    employeeId,
    employeeCode: 'PPE001',
    employeeName: 'Test Employee',
    companyId: 'comp_test',
    companyName: 'Test Company',
    department: 'General',
    designation: 'Staff',
    date,
    status,
    workingHours: status === 'P' ? 8 : status === 'HD' ? 4 : 0,
    otHours: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    createdBy: 'test',
    updatedAt: '2026-11-01T00:00:00.000Z',
    updatedBy: 'test',
  };
}

describe('Attendance codes CHD, NH, FH and Present Days calculation', () => {
  it('registers CHD, NH, and FH in ATTENDANCE_STATUSES legend, Zod enum, and Excel import codes', () => {
    expect(ATTENDANCE_STATUSES.CHD.label).toBe('Compensatory Holiday');
    expect(ATTENDANCE_STATUSES.CHD.payableMultiplier).toBe(0.5);
    expect(ATTENDANCE_STATUSES.CHD.workingDayMultiplier).toBe(0.5);

    expect(ATTENDANCE_STATUSES.NH.label).toBe('National Holiday');
    expect(ATTENDANCE_STATUSES.NH.payableMultiplier).toBe(1.0);
    expect(ATTENDANCE_STATUSES.NH.workingDayMultiplier).toBe(1.0);

    expect(ATTENDANCE_STATUSES.FH.label).toBe('Festival Holiday');
    expect(ATTENDANCE_STATUSES.FH.payableMultiplier).toBe(1.0);
    expect(ATTENDANCE_STATUSES.FH.workingDayMultiplier).toBe(1.0);

    expect(ATTENDANCE_CODE_ENUM).toContain('CHD');
    expect(ATTENDANCE_CODE_ENUM).toContain('NH');
    expect(ATTENDANCE_CODE_ENUM).toContain('FH');

    expect(STANDARD_ERP_ATTENDANCE_CODES.has('CHD')).toBe(true);
    expect(STANDARD_ERP_ATTENDANCE_CODES.has('NH')).toBe(true);
    expect(STANDARD_ERP_ATTENDANCE_CODES.has('FH')).toBe(true);
  });

  it('computes CHD = 0.5, NH = 1, FH = 1 individually in Present Days', () => {
    expect(calculatePresentDays({ compensatoryHolidays: 1 })).toBe(0.5);
    expect(calculatePresentDays({ compensatoryHolidays: 3 })).toBe(1.5);
    expect(calculatePresentDays({ nationalHolidays: 1 })).toBe(1);
    expect(calculatePresentDays({ festivalHolidays: 1 })).toBe(1);
  });

  it('applies Present Days = P + CO + (HD × 0.5) + (CHD × 0.5) + NH + FH (excluding CL/PH/WO/A/LWP) and keeps CL/PH separate in Payable Days', () => {
    const input = {
      presentDays: 18,
      compensatoryOffs: 1,
      casualLeaves: 2, // leave code: excluded from Present Days
      halfDays: 1, // 0.5
      compensatoryHolidays: 3, // 1.5
      nationalHolidays: 1, // 1
      festivalHolidays: 2, // 2
      publicHolidays: 1, // 1 (excluded from Present Days, included in Payable Days)
      weeklyOff: 4, // 0
      absentDays: 1, // 0
      leaveWithoutPay: 1, // 0
    };

    // 18(P) + 1(CO) + 0.5(HD) + 1.5(CHD) + 1(NH) + 2(FH) = 24
    expect(calculatePresentDays(input)).toBe(24);
    // Payable Days = Present Days (24) + CL (2) + PH (1) = 27
    expect(calculatePayableDays(input)).toBe(27);
    expect(calculateTotalWorkingDays(input)).toBe(27);
  });

  it('reflects CHD, NH, FH, PH, WO, A, and LWP accurately in calculateMonthlyAttendance', () => {
    const emp: Employee = {
      id: 'emp_1',
      slNo: 1,
      employeeCode: 'PPE001',
      employeeId: 'PPE001',
      name: 'Test Worker',
      currentClientId: 'comp_test',
      currentClientName: 'Test Company',
      status: 'active',
      dateOfJoining: '2025-01-01',
      createdAt: '2025-01-01T00:00:00.000Z',
      createdBy: 'test',
      updatedAt: '2025-01-01T00:00:00.000Z',
      updatedBy: 'test',
    } as Employee;

    const records: DailyAttendanceRecord[] = [
      makeDailyRecord('emp_1', '2026-11-01', 'P'),
      makeDailyRecord('emp_1', '2026-11-02', 'P'),
      makeDailyRecord('emp_1', '2026-11-03', 'CO'),
      makeDailyRecord('emp_1', '2026-11-04', 'CL'),
      makeDailyRecord('emp_1', '2026-11-05', 'HD'),
      makeDailyRecord('emp_1', '2026-11-06', 'CHD'),
      makeDailyRecord('emp_1', '2026-11-07', 'NH'),
      makeDailyRecord('emp_1', '2026-11-08', 'FH'),
      makeDailyRecord('emp_1', '2026-11-09', 'PH'),
      makeDailyRecord('emp_1', '2026-11-10', 'WO'),
      makeDailyRecord('emp_1', '2026-11-11', 'A'),
      makeDailyRecord('emp_1', '2026-11-12', 'LWP'),
    ];

    const summary = calculateMonthlyAttendance([emp], records, 2026, 11);
    expect(summary).toHaveLength(1);
    const row = summary[0];

    // Present = 2(P) + 1(CO) + 0.5(HD) + 0.5(CHD) + 1(NH) + 1(FH) = 6 (CL=1 excluded from Present Days)
    expect(row.purePresentDays).toBe(2);
    expect(row.presentDays).toBe(6);
    expect(row.casualLeave).toBe(1);
    expect(row.publicHolidays).toBe(1);
    expect(row.nationalHolidays).toBe(1);
    expect(row.festivalHolidays).toBe(1);
    expect(row.compensatoryHolidays).toBe(1);
    // Payable Days = 6 (Present) + 1 (CL) + 1 (PH) = 8; WO, A, LWP = 0
    expect(row.totalPayableDays).toBe(8);
    expect(row.weeklyOff).toBe(1);
    expect(row.absentDays).toBe(1);
    expect(row.leaveWithoutPay).toBe(1);
  });
});
