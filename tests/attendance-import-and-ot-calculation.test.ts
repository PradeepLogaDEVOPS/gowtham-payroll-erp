import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  parseTimeToMinutes,
  parseBreakToMinutes,
  calculateAttendanceHours,
  calculateMonthlyAttendance,
} from '@/lib/attendance/calculations';
import {
  parseAttendanceImportFile,
  generateImportErrorReport,
} from '@/lib/excel/attendanceImport';

describe('Automatic Working Hours & Overtime Calculation Engine', () => {
  it('parses timestamps in 12-hour AM/PM format and 24-hour format', () => {
    expect(parseTimeToMinutes('09:00 AM')).toBe(9 * 60);
    expect(parseTimeToMinutes('01:30 PM')).toBe(13 * 60 + 30);
    expect(parseTimeToMinutes('12:00 AM')).toBe(0);
    expect(parseTimeToMinutes('12:00 PM')).toBe(12 * 60);
    expect(parseTimeToMinutes('09:00')).toBe(9 * 60);
    expect(parseTimeToMinutes('18:45')).toBe(18 * 60 + 45);
    expect(parseTimeToMinutes('')).toBeNull();
    expect(parseTimeToMinutes('invalid')).toBeNull();
  });

  it('parses break durations in minutes, hours, and string formats', () => {
    expect(parseBreakToMinutes(60)).toBe(60);
    expect(parseBreakToMinutes('60')).toBe(60);
    expect(parseBreakToMinutes('60 mins')).toBe(60);
    expect(parseBreakToMinutes('1 hr')).toBe(60);
    expect(parseBreakToMinutes('1.5 hrs')).toBe(90);
    expect(parseBreakToMinutes('01:00')).toBe(60);
    expect(parseBreakToMinutes('30m')).toBe(30);
    expect(parseBreakToMinutes('')).toBe(0);
  });

  it('calculates the exact OT test cases specified in requirements', () => {
    // GE001: Net 9h -> Regular 8h, OT 1h
    const ge001 = calculateAttendanceHours({
      inTime: '09:00 AM',
      outTime: '07:00 PM',
      breakDuration: '60 mins',
      standardDailyHours: 8.0,
      status: 'P',
    });
    expect(ge001.netWorkingHours).toBe(9.0);
    expect(ge001.regularHours).toBe(8.0);
    expect(ge001.otHours).toBe(1.0);

    // GE002: Net 8h -> Regular 8h, OT 0h
    const ge002 = calculateAttendanceHours({
      inTime: '09:00 AM',
      outTime: '06:00 PM',
      breakDuration: '1 hr',
      standardDailyHours: 8.0,
      status: 'P',
    });
    expect(ge002.netWorkingHours).toBe(8.0);
    expect(ge002.regularHours).toBe(8.0);
    expect(ge002.otHours).toBe(0.0);

    // GE003: Net 11h -> Regular 8h, OT 3h
    const ge003 = calculateAttendanceHours({
      inTime: '08:00',
      outTime: '20:00',
      breakDuration: 60,
      standardDailyHours: 8.0,
      status: 'P',
    });
    expect(ge003.netWorkingHours).toBe(11.0);
    expect(ge003.regularHours).toBe(8.0);
    expect(ge003.otHours).toBe(3.0);

    // GE004: Net 7h -> Regular 7h, OT 0h
    const ge004 = calculateAttendanceHours({
      inTime: '09:00',
      outTime: '16:30',
      breakDuration: 30,
      standardDailyHours: 8.0,
      status: 'P',
    });
    expect(ge004.netWorkingHours).toBe(7.0);
    expect(ge004.regularHours).toBe(7.0);
    expect(ge004.otHours).toBe(0.0);
  });

  it('handles overnight shifts accurately across midnight', () => {
    // 22:00 to 06:00 next day = 8 hours gross, 30m break = 7.5h net
    const nightShift = calculateAttendanceHours({
      inTime: '22:00',
      outTime: '06:00',
      breakDuration: '30 mins',
      standardDailyHours: 8.0,
      status: 'P',
    });
    expect(nightShift.isNextDay).toBe(true);
    expect(nightShift.netWorkingHours).toBe(7.5);
    expect(nightShift.regularHours).toBe(7.5);
    expect(nightShift.otHours).toBe(0.0);

    // Overnight shift with overtime: 20:00 to 08:00 next day = 12h gross, 60m break = 11h net -> 8h reg, 3h OT
    const nightOt = calculateAttendanceHours({
      inTime: '20:00',
      outTime: '08:00',
      breakDuration: 60,
      standardDailyHours: 8.0,
      status: 'P',
    });
    expect(nightOt.isNextDay).toBe(true);
    expect(nightOt.netWorkingHours).toBe(11.0);
    expect(nightOt.regularHours).toBe(8.0);
    expect(nightOt.otHours).toBe(3.0);
  });

  it('NEVER generates fake working hours for incomplete or missing timestamps', () => {
    const missingOut = calculateAttendanceHours({
      inTime: '09:00 AM',
      outTime: '',
      status: 'P',
    });
    expect(missingOut.isIncomplete).toBe(true);
    expect(missingOut.netWorkingHours).toBe(0);
    expect(missingOut.regularHours).toBe(0);
    expect(missingOut.otHours).toBe(0);

    const missingIn = calculateAttendanceHours({
      inTime: '',
      outTime: '18:00',
      status: 'P',
    });
    expect(missingIn.isIncomplete).toBe(true);
    expect(missingIn.netWorkingHours).toBe(0);
    expect(missingIn.regularHours).toBe(0);
    expect(missingIn.otHours).toBe(0);

    const absent = calculateAttendanceHours({
      inTime: '',
      outTime: '',
      status: 'A',
    });
    expect(absent.netWorkingHours).toBe(0);
    expect(absent.regularHours).toBe(0);
    expect(absent.otHours).toBe(0);
  });
});

describe('Excel Attendance Import & Validation Engine', () => {
  const mockMasterEmployees = [
    {
      id: 'emp_001',
      employeeCode: 'GE001',
      name: 'Ramesh Kumar',
      clientId: 'client_alpha',
    },
    {
      id: 'emp_002',
      employeeCode: 'GE002',
      name: 'Priya Sharma',
      clientId: 'client_alpha',
    },
    {
      id: 'emp_003',
      employeeCode: 'GE003',
      name: 'Vikram Singh',
      clientId: 'client_beta',
    },
  ];

  it('imports standard row-wise XLSX with break, shift, OT, and matched employees', async () => {
    const rows = [
      {
        'Employee ID': 'GE001',
        'Employee Name': 'Ramesh Kumar',
        'Attendance Date': '2026-11-01',
        'Check-in Time': '09:00 AM',
        'Check-out Time': '07:00 PM',
        'Break Duration': '60 mins',
        'Shift': 'General',
      },
      {
        'Employee ID': 'GE002',
        'Employee Name': 'Priya Sharma',
        'Attendance Date': '2026-11-01',
        'Check-in Time': '09:00 AM',
        'Check-out Time': '06:00 PM',
        'Break Duration': '1 hr',
        'Shift': 'General',
      },
      {
        'Employee ID': 'UNKNOWN999',
        'Employee Name': 'Invalid Employee',
        'Attendance Date': '2026-11-01',
        'Check-in Time': '09:00 AM',
        'Check-out Time': '06:00 PM',
        'Break Duration': '0',
        'Shift': 'General',
      },
      {
        'Employee ID': 'GE001',
        'Employee Name': 'Ramesh Kumar',
        'Attendance Date': '2026-11-01',
        'Check-in Time': '09:00 AM',
        'Check-out Time': '07:00 PM',
        'Break Duration': '60 mins',
        'Shift': 'General',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buffer = new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })).buffer as ArrayBuffer;

    const result = await parseAttendanceImportFile(buffer, {
      existingEmployees: mockMasterEmployees as any,
      existingRecords: [],
      selectedCompanyId: 'all',
    });

    expect(result.totalRows).toBe(4);
    expect(result.validRows.length).toBe(2);
    expect(result.invalidRows.length).toBe(2);
    expect(result.invalidRows[0].errors.join(' ')).toContain('not found in Employee Master');
    expect(result.duplicateCount).toBe(1);
    expect(result.matchedEmployeesCount).toBe(2);

    // Verify Row 1: GE001 has 9h net, 8h regular, 1h OT, break 60m, shift General
    const row1 = result.validRows.find((r) => r.employeeCode === 'GE001');
    expect(row1).toBeDefined();
    expect(row1!.workingHours).toBe(9.0);
    expect(row1!.regularHours).toBe(8.0);
    expect(row1!.otHours).toBe(1.0);
    expect(row1!.breakMinutes).toBe(60);
    expect(row1!.shift).toBe('General');

    // Verify error report generation produces a valid downloadable Blob
    const errReport = await generateImportErrorReport(result.invalidRows);
    expect(errReport).toBeInstanceOf(Blob);
    expect(errReport.size).toBeGreaterThan(100);
  });

  it('imports CSV format files seamlessly', async () => {
    const csvContent =
      `Employee ID,Employee Name,Attendance Date,Check-in Time,Check-out Time,Break Duration,Shift\n` +
      `GE003,Vikram Singh,2026-11-01,08:00,20:00,60,Shift A\n`;

    const buffer = new Uint8Array(Buffer.from(csvContent, 'utf-8')).buffer as ArrayBuffer;
    const result = await parseAttendanceImportFile(buffer, {
      existingEmployees: mockMasterEmployees as any,
      existingRecords: [],
      selectedCompanyId: 'client_beta',
    });

    expect(result.totalRows).toBe(1);
    expect(result.validRows.length).toBe(1);
    expect(result.matchedEmployeesCount).toBe(1);
    expect(result.validRows[0].workingHours).toBe(11.0);
    expect(result.validRows[0].regularHours).toBe(8.0);
    expect(result.validRows[0].otHours).toBe(3.0);
    expect(result.validRows[0].breakMinutes).toBe(60);
    expect(result.validRows[0].shift).toBe('Shift A');
  });

  it('imports user monthly matrix (Paharpur format) with 1..31 days, Total W/D, and Total OT Hrs', async () => {
    const daysHeader = Array.from({ length: 31 }, (_, i) => String(i + 1));
    const headerRow = ['S.No', 'EMP ID', 'NAME', ...daysHeader, 'Total W/D', 'Total OT Hrs'];

    // Employee 1: Roja, 26 P days, 4 WO, 1 PH, Total W/D = 26.0, Total OT Hrs = 44
    const rojaDays = Array.from({ length: 31 }, (_, i) => {
      const d = i + 1;
      if ([2, 9, 16, 23].includes(d)) return 'WO';
      if (d === 14) return 'PH';
      return 'P'; // 26 P days
    });
    const rojaRow = [1, 'GE3P0007', 'ROJA', ...rojaDays, 26.0, 44];

    // Employee 2: B Chinnakanu, 20 P days, 0 OT
    const chinnakanuDays = Array.from({ length: 31 }, (_, i) => {
      const d = i + 1;
      if (d <= 20) return 'P';
      if (d <= 24) return 'WO';
      return 'A';
    });
    const chinnakanuRow = [2, 'GE3P0022', 'B CHINNAKANU', ...chinnakanuDays, 20.0, 0];

    const ws = XLSX.utils.aoa_to_sheet([headerRow, rojaRow, chinnakanuRow]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ATTENDANS');
    const buffer = new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })).buffer as ArrayBuffer;

    const mockEmps = [
      { id: 'emp_roja', employeeCode: 'GE3P0007', name: 'ROJA', currentClientId: 'client_pahar' },
      { id: 'emp_chinna', employeeCode: 'GE3P0022', name: 'B CHINNAKANU', currentClientId: 'client_pahar' },
    ];

    const result = await parseAttendanceImportFile(buffer, {
      existingEmployees: mockEmps as any,
      existingRecords: [],
      selectedYear: 2026,
      selectedMonth: 11,
      selectedCompanyId: 'all',
    });

    expect(result.formatDetected).toBe('matrix');
    expect(result.validRows.length).toBeGreaterThan(50);

    // Sum OT hours for Roja across all imported days in November: exactly 44
    const rojaImportedRows = result.validRows.filter((r) => r.employeeCode === 'GE3P0007');
    const rojaTotalOt = rojaImportedRows.reduce((sum, r) => sum + (r.otHours || 0), 0);
    expect(Math.round(rojaTotalOt)).toBe(44);

    // Sum OT hours for Chinnakanu: exactly 0
    const chinnaImportedRows = result.validRows.filter((r) => r.employeeCode === 'GE3P0022');
    const chinnaTotalOt = chinnaImportedRows.reduce((sum, r) => sum + (r.otHours || 0), 0);
    expect(chinnaTotalOt).toBe(0);
  });
});

describe('Monthly Attendance Summary with 13 Metrics', () => {
  it('calculates all 13 metrics accurately following attendance rules', () => {
    const testEmployee = {
      id: 'emp_001',
      employeeCode: 'GE001',
      name: 'Ramesh Kumar',
      currentClientId: 'client_alpha',
      status: 'active' as const,
      gender: 'male',
      dateOfBirth: '1990-01-01',
      dateOfJoining: '2020-01-01',
      designation: 'Engineer',
      department: 'Operations',
      workLocation: 'Site A',
      mobile: '9876543210',
      email: 'ramesh@example.com',
      pan: 'ABCDE1234F',
      aadharCard: '123456789012',
      bankAccountNo: '1234567890',
      ifscCode: 'SBIN0001234',
      bankName: 'SBI',
      presentAddress: 'Address',
      permanentAddress: 'Address',
      actualGrossSalaryPaise: 2500000,
      createdAt: '2020-01-01',
      updatedAt: '2020-01-01',
    };

    const dailyRecords = [
      {
        id: 'rec_1',
        employeeId: 'emp_001',
        date: '2026-11-01',
        status: 'P' as const,
        inTime: '09:00',
        outTime: '18:00',
        workingHours: 8.0,
        regularHours: 8.0,
        otHours: 0.0,
        approvedOtHours: 0.0,
      },
      {
        id: 'rec_2',
        employeeId: 'emp_001',
        date: '2026-11-02',
        status: 'P' as const,
        inTime: '09:30', // Late arrival (after 09:15)
        outTime: '19:30',
        workingHours: 9.0,
        regularHours: 8.0,
        otHours: 1.0,
        approvedOtHours: 1.0,
      },
      {
        id: 'rec_3',
        employeeId: 'emp_001',
        date: '2026-11-03',
        status: 'HD' as const,
        inTime: '09:00',
        outTime: '13:00',
        workingHours: 4.0,
        regularHours: 4.0,
        otHours: 0.0,
        approvedOtHours: 0.0,
      },
      {
        id: 'rec_4',
        employeeId: 'emp_001',
        date: '2026-11-04',
        status: 'A' as const,
        workingHours: 0,
        regularHours: 0,
        otHours: 0,
      },
      {
        id: 'rec_5',
        employeeId: 'emp_001',
        date: '2026-11-05',
        status: 'PL' as const,
        workingHours: 0,
        regularHours: 0,
        otHours: 0,
      },
      {
        id: 'rec_6',
        employeeId: 'emp_001',
        date: '2026-11-06',
        status: 'WO' as const,
        workingHours: 0,
        regularHours: 0,
        otHours: 0,
      },
      {
        id: 'rec_7',
        employeeId: 'emp_001',
        date: '2026-11-07',
        status: 'H' as const,
        workingHours: 0,
        regularHours: 0,
        otHours: 0,
      },
    ];

    const monthlySummaries = calculateMonthlyAttendance(
      [testEmployee as any],
      dailyRecords as any,
      2026,
      11
    );

    expect(monthlySummaries.length).toBe(1);
    const summary = monthlySummaries[0];

    // 13 Metrics check:
    // 13 Metrics check:
    expect(summary.totalWorkingDays).toBe(2.5); // 2 Present + 0.5 Half Day
    expect(summary.presentDays).toBe(2);
    expect(summary.absentDays).toBe(1);
    expect(summary.halfDays).toBe(1);
    expect(summary.leaveDays).toBe(1); // 1 Paid Leave
    expect(summary.weeklyOff).toBe(1);
    expect(summary.holidays).toBe(1);
    expect(summary.totalWorkingHours).toBe(21.0); // 8 + 9 + 4
    expect(summary.totalRegularHours).toBe(20.0); // 8 + 8 + 4
    expect(summary.totalCalculatedOtHours).toBe(1.0);
    expect(summary.totalApprovedOtHours).toBe(1.0);
    expect(summary.lateArrivals).toBe(1); // 09:30 is > 09:15
    expect(summary.earlyDepartures).toBe(1); // 13:00 is < 17:45 (Half Day departure)
  });
});
