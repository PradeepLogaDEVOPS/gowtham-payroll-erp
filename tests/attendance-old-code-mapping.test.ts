import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  createAttendanceEmployeeMatcher,
  parseAttendanceImportFile,
} from '../lib/excel/attendanceImport';
import { calculateMonthCalendarMetrics } from '../lib/attendance/workCalendarHelper';
import type { Employee } from '../lib/types/domain';

const makeEmp = (overrides: Partial<Employee>): Employee => ({
  id: 'emp_1',
  employeeCode: 'PPE001',
  employeeId: 'PPE001',
  oldCode: 'GE3P0007',
  name: 'ROJA',
  gender: 'female',
  dateOfBirth: '1980-11-14',
  dateOfJoining: '2022-07-04',
  designation: 'Helper',
  department: 'House Keeping',
  workLocation: 'Main Plant',
  mobile: '6118902461',
  status: 'active',
  currentClientId: 'comp_paharpur',
  currentClientName: 'Paharpur',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...overrides,
}) as Employee;

describe('Attendance Excel Import — Old Employee Code & ERP ID Mapping', () => {
  const employees: Employee[] = [
    makeEmp({ id: 'emp_p1', employeeCode: 'PPE001', employeeId: 'PPE001', oldCode: 'GE3P0007', name: 'ROJA', currentClientId: 'comp_paharpur', currentClientName: 'Paharpur' }),
    makeEmp({ id: 'emp_p2', employeeCode: 'PPE002', employeeId: 'PPE002', oldCode: 'GE3P0022', name: 'KUMAR', currentClientId: 'comp_paharpur', currentClientName: 'Paharpur' }),
    makeEmp({ id: 'emp_p3', employeeCode: 'PPE003', employeeId: 'PPE003', oldCode: 'DUP_OLD', name: 'A1', currentClientId: 'comp_paharpur', currentClientName: 'Paharpur' }),
    makeEmp({ id: 'emp_p4', employeeCode: 'PPE004', employeeId: 'PPE004', oldCode: 'DUP_OLD', name: 'A2', currentClientId: 'comp_paharpur', currentClientName: 'Paharpur' }),
    makeEmp({ id: 'emp_g1', employeeCode: 'GEE001', employeeId: 'GEE001', oldCode: 'GE3P0007', name: 'OTHER CO', currentClientId: 'comp_gowtham', currentClientName: 'GOWTHAM ENTERPRISES' }),
    makeEmp({ id: 'emp_g2', employeeCode: 'GEE002', employeeId: 'GEE002', oldCode: 'GE1291', name: 'ALLIMUTHU', currentClientId: 'comp_gowtham', currentClientName: 'GOWTHAM ENTERPRISES' }),
  ];

  it('matches ERP Employee ID first and Old Employee Code as fallback within selected company', () => {
    const matcher = createAttendanceEmployeeMatcher(employees, 'comp_paharpur', 'Paharpur');

    const erpRes = matcher.match('PPE001');
    expect(erpRes.status).toBe('matched');
    if (erpRes.status === 'matched') {
      expect(erpRes.employee.id).toBe('emp_p1');
      expect(erpRes.matchedBy).toBe('ERP Employee ID');
    }

    const oldRes = matcher.match('GE3P0007');
    expect(oldRes.status).toBe('matched');
    if (oldRes.status === 'matched') {
      expect(oldRes.employee.id).toBe('emp_p1');
      expect(oldRes.matchedBy).toBe('Old Employee Code');
    }
  });

  it('enforces client company isolation and rejects cross-company codes', () => {
    const matcher = createAttendanceEmployeeMatcher(employees, 'comp_paharpur', 'Paharpur');

    const crossRes = matcher.match('GE1291');
    expect(crossRes.status).toBe('cross_company');

    const nameOnlyRes = matcher.match('ROJA');
    expect(nameOnlyRes.status).toBe('unmatched');
  });

  it('reports ambiguous Old Employee Code instead of guessing', () => {
    const matcher = createAttendanceEmployeeMatcher(employees, 'comp_paharpur', 'Paharpur');
    const ambigRes = matcher.match('DUP_OLD');
    expect(ambigRes.status).toBe('ambiguous');
  });

  it('parses both Old Employee Code and ERP Employee ID in row-wise Excel import', async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Employee ID', 'Employee Name', 'Attendance Date', 'Status', 'Check-in', 'Check-out', 'Remarks'],
      ['GE3P0007', 'ROJA', '2026-11-01', 'P', '09:00', '18:00', 'Old code row'],
      ['PPE002', 'KUMAR', '2026-11-01', 'P', '09:00', '18:00', 'ERP ID row'],
      ['GE1291', 'ALLIMUTHU', '2026-11-01', 'P', '09:00', '18:00', 'Wrong company'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([buf], 'attendance_test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const result = await parseAttendanceImportFile(file, {
      existingEmployees: employees,
      existingRecords: [],
      selectedCompanyId: 'comp_paharpur',
      selectedCompanyName: 'Paharpur',
    });

    expect(result.validRows).toHaveLength(2);
    expect(result.invalidRows).toHaveLength(1);

    expect(result.validRows[0].excelEmployeeCode).toBe('GE3P0007');
    expect(result.validRows[0].matchedEmployeeCode).toBe('PPE001');
    expect(result.validRows[0].matchedEmployeeId).toBe('emp_p1');
    expect(result.validRows[0].matchedBy).toBe('Old Employee Code');

    expect(result.validRows[1].excelEmployeeCode).toBe('PPE002');
    expect(result.validRows[1].matchedEmployeeCode).toBe('PPE002');
    expect(result.validRows[1].matchedEmployeeId).toBe('emp_p2');
    expect(result.validRows[1].matchedBy).toBe('ERP Employee ID');

    expect(result.invalidRows[0].mappingStatus).toBe('Cross-Company');
  });

  it('parses Old Employee Code and ERP Employee ID in monthly matrix Excel import', async () => {
    const wb = XLSX.utils.book_new();
    const daysHeader = Array.from({ length: 30 }, (_, i) => String(i + 1));
    const p1Days = Array.from({ length: 30 }, (_, i) => (i < 2 ? 'P' : ''));
    const p2Days = Array.from({ length: 30 }, (_, i) => (i === 0 ? 'P' : i === 1 ? 'WO' : ''));
    const ws = XLSX.utils.aoa_to_sheet([
      ['Attendance Matrix - November 2026'],
      ['Emp ID', 'Employee Name', ...daysHeader],
      ['GE3P0007', 'ROJA', ...p1Days],
      ['PPE002', 'KUMAR', ...p2Days],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Nov 2026');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([buf], 'matrix_test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const result = await parseAttendanceImportFile(file, {
      existingEmployees: employees,
      existingRecords: [],
      selectedCompanyId: 'comp_paharpur',
      selectedCompanyName: 'Paharpur',
      selectedYear: 2026,
      selectedMonth: 11,
    });

    expect(result.validRows).toHaveLength(4);
    expect(result.invalidRows).toHaveLength(0);
    expect(result.validRows[0].excelEmployeeCode).toBe('GE3P0007');
    expect(result.validRows[0].matchedEmployeeId).toBe('emp_p1');
    expect(result.validRows[0].matchedBy).toBe('Old Employee Code');
    expect(result.validRows[2].excelEmployeeCode).toBe('PPE002');
    expect(result.validRows[2].matchedEmployeeId).toBe('emp_p2');
    expect(result.validRows[2].matchedBy).toBe('ERP Employee ID');
  });

  it('supports custom aliases, DD.MM.YYYY dates, multi-worksheet selection, and company attendance code mappings', async () => {
    const wb = XLSX.utils.book_new();
    const coverWs = XLSX.utils.aoa_to_sheet([['Cover Sheet'], ['Generated 2026']]);
    const dataWs = XLSX.utils.aoa_to_sheet([
      ['Company Attendance Export'],
      [],
      ['Emp No', 'Staff Name', 'Work Date', 'Day Status', 'Extra Ignored Col'],
      ['GE3P0007', 'ROJA', '02.11.2026', 'PR', 'ignore1'],
      ['PPE002', 'KUMAR', '03.11.2026', 'ABS', 'ignore2'],
    ]);
    XLSX.utils.book_append_sheet(wb, coverWs, 'Summary');
    XLSX.utils.book_append_sheet(wb, dataWs, 'NovData');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([buf], 'custom_company.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    // Without company code mappings, PR and ABS must be flagged as unknown codes
    const unmappedRes = await parseAttendanceImportFile(file, {
      existingEmployees: employees,
      existingRecords: [],
      selectedCompanyId: 'comp_paharpur',
      selectedCompanyName: 'Paharpur',
      sheetName: 'NovData',
      selectedYear: 2026,
      selectedMonth: 11,
    });
    expect(unmappedRes.selectedSheetName).toBe('NovData');
    expect(unmappedRes.sheetNames).toEqual(['Summary', 'NovData']);
    expect(unmappedRes.unknownCodes).toEqual(['PR', 'ABS']);
    expect(unmappedRes.validRows).toHaveLength(0);
    expect(unmappedRes.invalidRows).toHaveLength(2);

    // With approved company code mappings, both rows validate cleanly
    const mappedRes = await parseAttendanceImportFile(file, {
      existingEmployees: employees,
      existingRecords: [],
      selectedCompanyId: 'comp_paharpur',
      selectedCompanyName: 'Paharpur',
      sheetName: 'NovData',
      selectedYear: 2026,
      selectedMonth: 11,
      companyCodeMappings: { PR: 'P', ABS: 'A' },
    });
    expect(mappedRes.validRows).toHaveLength(2);
    expect(mappedRes.validRows[0].status).toBe('P');
    expect(mappedRes.validRows[0].originalStatusCode).toBe('PR');
    expect(mappedRes.validRows[0].attendanceDate).toBe('2026-11-02');
    expect(mappedRes.validRows[1].status).toBe('A');
    expect(mappedRes.validRows[1].originalStatusCode).toBe('ABS');
  });

  it('calculates dynamic monthly work calendar and avoids double-counting holidays on weekly offs', () => {
    // November 2026 has 30 days and 5 Sundays (1, 8, 15, 22, 29).
    // 2026-11-01 is Sunday (already a weekly off), 2026-11-12 is Thursday (1 non-overlapping holiday).
    const nov = calculateMonthCalendarMetrics('2026-11', {
      policyType: 'weekday_pattern',
      weeklyOffWeekdays: [0],
      holidayDates: ['2026-11-01', '2026-11-12'],
    });
    expect(nov.totalCalendarDays).toBe(30);
    expect(nov.weeklyOffDays).toBe(5);
    expect(nov.holidayDays).toBe(1);
    expect(nov.scheduledWorkingDays).toBe(24);

    // Saturday + Sunday weekly offs in Feb 2027 (28 days: 4 Saturdays + 4 Sundays = 8)
    const feb = calculateMonthCalendarMetrics('2027-02', {
      policyType: 'weekday_pattern',
      weeklyOffWeekdays: [0, 6],
    });
    expect(feb.totalCalendarDays).toBe(28);
    expect(feb.weeklyOffDays).toBe(8);
    expect(feb.scheduledWorkingDays).toBe(20);
  });

  it('supports manual headerRowIndex, manual columnMapping, incentiveHours, and client-scoped manualEmployeeOverrides', async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Ignored Title'],
      ['CustomID', 'CustomDate', 'CustomStat', 'Inc Hrs'],
      ['UNKNOWN_99', '2026-11-05', 'P', 2.5],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([buf], 'manual_override.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const result = await parseAttendanceImportFile(file, {
      existingEmployees: employees,
      existingRecords: [],
      selectedCompanyId: 'comp_paharpur',
      selectedCompanyName: 'Paharpur',
      headerRowIndex: 1,
      clearColumnMappings: true,
      columnMapping: {
        employeeId: 'CustomID',
        date: 'CustomDate',
        status: 'CustomStat',
        incentiveHours: 'Inc Hrs',
      },
      manualEmployeeOverrides: {
        UNKNOWN_99: 'emp_p1',
      },
    });

    expect(result.validRows).toHaveLength(1);
    expect(result.validRows[0].matchedEmployeeId).toBe('emp_p1');
    expect(result.validRows[0].matchedEmployeeCode).toBe('PPE001');
    expect(result.validRows[0].matchedBy).toBe('Manual Match');
    expect(result.validRows[0].incentiveHours).toBe(2.5);
  });

  it('correctly detects Ammega workbook Row 2 headers, Monthly Matrix format, October 2026 title, and ignores blank rows', async () => {
    const ammegaEmployees: Employee[] = [
      makeEmp({ id: 'emp_a1', employeeCode: 'AME001', employeeId: 'AME001', oldCode: 'AMM-EMP0001', name: 'D. SATHYA PUN', currentClientId: 'comp_ammega', currentClientName: 'Ammega' }),
      makeEmp({ id: 'emp_a2', employeeCode: 'AME002', employeeId: 'AME002', oldCode: 'AMM-EMP0002', name: 'M. KAVITHA', currentClientId: 'comp_ammega', currentClientName: 'Ammega' }),
    ];

    const wb = XLSX.utils.book_new();
    const daysHeader = Array.from({ length: 31 }, (_, i) => i + 1);
    const attRow1 = Array.from({ length: 31 }, (_, i) => ((i + 1) % 7 === 0 ? 'WO' : 'P'));
    const attRow2 = Array.from({ length: 31 }, (_, i) => ((i + 1) % 7 === 0 ? 'WO' : i === 0 ? 'HD' : 'P'));
    const blankSerialRow = [3, '', '', ...Array(31).fill(''), 0, 0];

    const ws = XLSX.utils.aoa_to_sheet([
      ['ATTENDANCE DETAILS - OCTOBER 2026 AMMEGA'],
      ['S.No', 'Emp ID', 'NAME', ...daysHeader, 'Total W/D', 'Total OT Hrs'],
      [1, 'AME001', 'D. SATHYA PUN', ...attRow1, 27, 0],
      [2, 'AMM-EMP0002', 'M. KAVITHA', ...attRow2, 26.5, 2],
      blankSerialRow,
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([buf], 'Ammega_Oct_2026.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const result = await parseAttendanceImportFile(file, {
      existingEmployees: ammegaEmployees,
      existingRecords: [],
      selectedCompanyId: 'comp_ammega',
      selectedCompanyName: 'Ammega',
      selectedYear: 2026,
      selectedMonth: 10,
    });

    expect(result.formatDetected).toBe('matrix');
    expect(result.headerRowIndex).toBe(1); // Row 2 (0-indexed 1)
    expect(result.detectedMonthYear).toEqual({ year: 2026, month: 10, label: 'October 2026' });
    expect(result.matchedEmployeesCount).toBe(2);
    expect(result.unmatchedEmployeesCount).toBe(0);
    expect(result.validRows).toHaveLength(62); // 2 employees × 31 days in October
    expect(result.invalidRows).toHaveLength(0); // Blank serial-only row ignored!
  });
});
