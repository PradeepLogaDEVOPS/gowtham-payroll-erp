import { describe, it, expect } from 'vitest';
import {
  calculatePayableDays,
  calculateTotalWorkingDays,
  calculateMonthlyAttendance,
  ATTENDANCE_STATUSES,
} from '@/lib/attendance/calculations';
import type { Employee, DailyAttendanceRecord } from '@/lib/types/domain';

describe('FINAL PAYABLE DAYS BUSINESS RULE AUDIT & VALIDATION', () => {
  it('TEST CASE 1: P=22, PH=4, HD=0, WO=4, A=0 => Expected Payable Days = 26', () => {
    const payable = calculatePayableDays({
      presentDays: 22,
      publicHolidays: 4,
      halfDays: 0,
      weeklyOff: 4,
      absentDays: 0,
    });

    const workingDays = calculateTotalWorkingDays({
      presentDays: 22,
      publicHolidays: 4,
      halfDays: 0,
    });

    // Verification
    expect(payable).toBe(26);
    expect(workingDays).toBe(26);
    // Explicitly verify WO is not in Payable Days
    expect(payable).not.toBe(30); // 22 + 4 + 4 (WO) = 30 must NOT be produced
  });

  it('TEST CASE 2: P=20, PH=3, HD=2, WO=5, A=1 => Expected Payable Days = 24', () => {
    const payable = calculatePayableDays({
      presentDays: 20,
      publicHolidays: 3,
      halfDays: 2,
      weeklyOff: 5,
      absentDays: 1,
    });

    const workingDays = calculateTotalWorkingDays({
      presentDays: 20,
      publicHolidays: 3,
      halfDays: 2,
    });

    // 20 + 3 + (2 * 0.5) = 24
    expect(payable).toBe(24);
    expect(workingDays).toBe(24);
    // Explicitly verify WO and A are not in Payable Days
    expect(payable).not.toBe(29); // 20 + 3 + 1 + 5 = 29 must NOT be produced
  });

  it('Strictly excludes Weekly Off (WO) - changing WO days has 0 impact on Payable Days', () => {
    const base = calculatePayableDays({ presentDays: 25, publicHolidays: 1, halfDays: 0, weeklyOff: 0 });
    const with4Wo = calculatePayableDays({ presentDays: 25, publicHolidays: 1, halfDays: 0, weeklyOff: 4 });
    const with8Wo = calculatePayableDays({ presentDays: 25, publicHolidays: 1, halfDays: 0, weeklyOff: 8 });

    expect(base).toBe(26);
    expect(with4Wo).toBe(26);
    expect(with8Wo).toBe(26);
  });

  it('Strictly excludes Absent (A) and LWP - changing absences has 0 impact on Payable Days', () => {
    const base = calculatePayableDays({ presentDays: 19, publicHolidays: 1, halfDays: 0, absentDays: 0, leaveWithoutPay: 0 });
    const with6A = calculatePayableDays({ presentDays: 19, publicHolidays: 1, halfDays: 0, absentDays: 6, leaveWithoutPay: 2 });

    expect(base).toBe(20);
    expect(with6A).toBe(20);
  });

  it('Does not double-count PH between Working Days and Payable Days', () => {
    const workingDays = calculateTotalWorkingDays({ presentDays: 25, publicHolidays: 1 });
    const payableDays = calculatePayableDays({ presentDays: 25, publicHolidays: 1 });

    expect(workingDays).toBe(26);
    expect(payableDays).toBe(26);
    // Never do workingDays + PH (= 27)
    expect(payableDays).not.toBe(workingDays + 1);
  });

  it('ATTENDANCE_STATUSES configuration excludes WO and A from payment', () => {
    expect(ATTENDANCE_STATUSES.P.payableMultiplier).toBe(1.0);
    expect(ATTENDANCE_STATUSES.PH.payableMultiplier).toBe(1.0);
    expect(ATTENDANCE_STATUSES.HD.payableMultiplier).toBe(0.5);
    expect(ATTENDANCE_STATUSES.WO.payableMultiplier).toBe(0.0); // STRICTLY 0.0
    expect(ATTENDANCE_STATUSES.A.payableMultiplier).toBe(0.0); // STRICTLY 0.0
    expect(ATTENDANCE_STATUSES.LWP.payableMultiplier).toBe(0.0); // STRICTLY 0.0
  });

  it('calculateMonthlyAttendance calculates Payable Days matching P + PH + 0.5*HD', () => {
    const dummyEmp = {
      id: 'emp_test_1',
      employeeCode: 'TEST001',
      employeeId: 'TEST001',
      name: 'Test Worker',
      currentClientId: 'comp_1',
      currentClientName: 'Paharpur',
      gender: 'male',
      dateOfBirth: '1990-01-01',
      dateOfJoining: '2020-01-01',
      designation: 'Operator',
      department: 'Production',
      mobile: '9876543210',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    } as unknown as Employee;

    // Construct 30 days: 20 Present, 3 PH, 2 Half Day, 4 WO, 1 Absent
    const dailyRecords: DailyAttendanceRecord[] = [];
    let day = 1;
    // 20 P
    for (let i = 0; i < 20; i++, day++) {
      dailyRecords.push({
        id: `att_${day}`,
        employeeId: 'emp_test_1',
        employeeCode: 'TEST001',
        employeeName: 'Test Worker',
        companyId: 'comp_1',
        companyName: 'Paharpur',
        department: 'Production',
        designation: 'Operator',
        date: `2026-11-${String(day).padStart(2, '0')}`,
        status: 'P',
        workingHours: 8,
        regularHours: 8,
        otHours: 0,
        createdBy: 'admin',
        updatedBy: 'admin',
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      } as DailyAttendanceRecord);
    }
    // 3 PH
    for (let i = 0; i < 3; i++, day++) {
      dailyRecords.push({
        id: `att_${day}`,
        employeeId: 'emp_test_1',
        employeeCode: 'TEST001',
        employeeName: 'Test Worker',
        companyId: 'comp_1',
        companyName: 'Paharpur',
        department: 'Production',
        designation: 'Operator',
        date: `2026-11-${String(day).padStart(2, '0')}`,
        status: 'PH',
        workingHours: 0,
        regularHours: 0,
        otHours: 0,
        createdBy: 'admin',
        updatedBy: 'admin',
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      } as DailyAttendanceRecord);
    }
    // 2 HD
    for (let i = 0; i < 2; i++, day++) {
      dailyRecords.push({
        id: `att_${day}`,
        employeeId: 'emp_test_1',
        employeeCode: 'TEST001',
        employeeName: 'Test Worker',
        companyId: 'comp_1',
        companyName: 'Paharpur',
        department: 'Production',
        designation: 'Operator',
        date: `2026-11-${String(day).padStart(2, '0')}`,
        status: 'HD',
        workingHours: 4,
        regularHours: 4,
        otHours: 0,
        createdBy: 'admin',
        updatedBy: 'admin',
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      } as DailyAttendanceRecord);
    }
    // 4 WO
    for (let i = 0; i < 4; i++, day++) {
      dailyRecords.push({
        id: `att_${day}`,
        employeeId: 'emp_test_1',
        employeeCode: 'TEST001',
        employeeName: 'Test Worker',
        companyId: 'comp_1',
        companyName: 'Paharpur',
        department: 'Production',
        designation: 'Operator',
        date: `2026-11-${String(day).padStart(2, '0')}`,
        status: 'WO',
        workingHours: 0,
        regularHours: 0,
        otHours: 0,
        createdBy: 'admin',
        updatedBy: 'admin',
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      } as DailyAttendanceRecord);
    }
    // 1 Absent
    dailyRecords.push({
      id: `att_${day}`,
      employeeId: 'emp_test_1',
      employeeCode: 'TEST001',
      employeeName: 'Test Worker',
      companyId: 'comp_1',
      companyName: 'Paharpur',
      department: 'Production',
      designation: 'Operator',
      date: `2026-11-${String(day).padStart(2, '0')}`,
      status: 'A',
      workingHours: 0,
      regularHours: 0,
      otHours: 0,
      createdBy: 'admin',
      updatedBy: 'admin',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    } as DailyAttendanceRecord);

    const [monthly] = calculateMonthlyAttendance([dummyEmp], dailyRecords, 2026, 11);

    expect(monthly.presentDays).toBe(21); // 20 P + 2 * 0.5 HD
    expect(monthly.publicHolidays).toBe(3);
    expect(monthly.halfDays).toBe(2);
    expect(monthly.weeklyOff).toBe(4);
    expect(monthly.absentDays).toBe(1);
    expect(monthly.totalWorkingDays).toBe(24); // 20 + 3 + (2*0.5) = 24
    expect(monthly.totalPayableDays).toBe(24); // 20 + 3 + (2*0.5) = 24
  });
});
