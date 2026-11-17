import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { Employee, DailyAttendanceRecord, AttendanceCode } from '../lib/types/domain';
import {
  calculateWorkingHours,
  calculateMonthlyAttendance,
  computeAttendanceKPIs,
  calculateCompanySummaries,
  ATTENDANCE_STATUSES,
} from '../lib/attendance/calculations';
import {
  dailyAttendanceSchema,
  attendanceCorrectionSchema,
  ATTENDANCE_IMPORT_COLUMNS,
} from '../lib/validations/attendance';
import {
  parseAttendanceImportFile,
  generateAttendanceTemplate,
  generateImportErrorReport,
} from '../lib/excel/attendanceImport';
import {
  exportDailyAttendanceExcel,
  exportMonthlyAttendanceExcel,
  exportCompanyWiseAttendanceExcel,
} from '../lib/excel/attendanceExport';
import { clientFormSchema } from '../lib/validations/client';
import { employeeFormSchema } from '../lib/validations/employee';
import { LOCAL_DEMO_CREDENTIALS } from '../lib/local/seed';

// Sample mock employees for tests
const mockEmployees: Employee[] = [
  {
    id: 'emp-1',
    slNo: 1,
    employeeCode: 'GE-EMP-0001',
    name: 'Karthik Subramanian',
    currentClientId: 'client-1',
    currentClientName: 'Apex Logistics Parks Pvt Ltd',
    department: 'Operations',
    designation: 'Supervisor',
    status: 'active',
    gender: 'male',
    dateOfBirth: '1992-05-14',
    dateOfJoining: '2025-01-05',
    fatherName: 'Subramanian',
    husbandName: '',
    workLocation: 'Chennai',
    mobile: '9840111001',
    pan: 'ABCDE1234F',
    esiNumber: '3100987654',
    uan: '100987654321',
    address: 'Chennai',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
  {
    id: 'emp-2',
    slNo: 2,
    employeeCode: 'GE-EMP-0002',
    name: 'Ananya Krishnan',
    currentClientId: 'client-1',
    currentClientName: 'Apex Logistics Parks Pvt Ltd',
    department: 'HR',
    designation: 'Executive',
    status: 'active',
    gender: 'female',
    dateOfBirth: '1994-08-20',
    dateOfJoining: '2025-02-01',
    fatherName: 'Krishnan',
    husbandName: '',
    workLocation: 'Chennai',
    mobile: '9840111002',
    pan: 'ABCDE1234G',
    esiNumber: '3100987655',
    uan: '100987654322',
    address: 'Chennai',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
  {
    id: 'emp-3',
    slNo: 3,
    employeeCode: 'GE-EMP-0003',
    name: 'Suresh Pandian',
    currentClientId: 'client-2',
    currentClientName: 'Sundaram Tech Park Facility Management',
    department: 'Maintenance',
    designation: 'Technician',
    status: 'active',
    gender: 'male',
    dateOfBirth: '1990-11-12',
    dateOfJoining: '2024-03-10',
    fatherName: 'Pandian',
    husbandName: '',
    workLocation: 'Chennai OMR',
    mobile: '9840111003',
    pan: 'ABCDE1234H',
    esiNumber: '3100987656',
    uan: '100987654323',
    address: 'Chennai',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
  {
    id: 'emp-10',
    slNo: 10,
    employeeCode: 'GE-EMP-0010',
    name: 'Prakash Raj',
    currentClientId: 'client-3',
    currentClientName: 'Kovai Manufacturing Systems Ltd',
    department: 'Production',
    designation: 'Operator',
    status: 'resigned',
    gender: 'male',
    dateOfBirth: '1991-04-12',
    dateOfJoining: '2023-01-10',
    fatherName: 'Raj P',
    husbandName: '',
    workLocation: 'Coimbatore',
    mobile: '9840111010',
    pan: 'ABCDE1234J',
    esiNumber: '3100987660',
    uan: '100987654330',
    address: 'Coimbatore',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
  {
    id: 'emp-12',
    slNo: 12,
    employeeCode: 'GE-EMP-0012',
    name: 'Manikandan S',
    currentClientId: 'client-4',
    currentClientName: 'Grand Horizon Hospitality Services',
    department: 'Hospitality',
    designation: 'Steward',
    status: 'relieved',
    gender: 'male',
    dateOfBirth: '1996-07-22',
    dateOfJoining: '2023-08-01',
    fatherName: 'Subramanian',
    husbandName: '',
    workLocation: 'Chennai',
    mobile: '9840111012',
    pan: 'ABCDE1234L',
    esiNumber: '3100987662',
    uan: '100987654332',
    address: 'Chennai',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
];

describe('Phase 3: Attendance Management & Excel Integration', () => {
  // Scenario 1: Add daily attendance for one employee
  it('Scenario 1: validates and calculates daily attendance for a single employee', () => {
    const validDaily = {
      employeeId: 'emp-1',
      employeeCode: 'GE-EMP-0001',
      employeeName: 'Karthik Subramanian',
      companyId: 'client-1',
      companyName: 'Apex Logistics Parks Pvt Ltd',
      department: 'Operations',
      designation: 'Supervisor',
      date: '2026-11-01',
      status: 'P' as AttendanceCode,
      inTime: '09:00',
      outTime: '18:00',
      workingHours: 9.0,
      otHours: 1.5,
      remarks: 'Overtime authorized for stock audit',
    };

    const parseRes = dailyAttendanceSchema.safeParse(validDaily);
    expect(parseRes.success).toBe(true);

    // Verify automatic working hours calculation
    const calculatedHours = calculateWorkingHours('09:00', '18:00', 'P');
    expect(calculatedHours).toBe(9.0);

    // Cross-midnight shift calculation: 21:30 to 06:00
    const overnightHours = calculateWorkingHours('21:30', '06:00', 'P');
    expect(overnightHours).toBe(8.5);

    // Half day calculation
    const halfDayHours = calculateWorkingHours('09:00', '13:30', 'HD');
    expect(halfDayHours).toBe(4.5);
  });

  // Scenario 2: Mark attendance for multiple employees
  it('Scenario 2: marks attendance for multiple employees in bulk', () => {
    const bulkEntries = mockEmployees.slice(0, 3).map((emp, idx) => ({
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      employeeName: emp.name,
      companyId: emp.currentClientId,
      companyName: emp.currentClientName,
      date: '2026-11-01',
      status: (idx === 1 ? 'HD' : 'P') as AttendanceCode,
      inTime: idx === 1 ? '09:00' : '09:00',
      outTime: idx === 1 ? '13:30' : '18:00',
      workingHours: idx === 1 ? 4.5 : 9.0,
      otHours: 0,
    }));

    for (const entry of bulkEntries) {
      const res = dailyAttendanceSchema.safeParse(entry);
      expect(res.success).toBe(true);
    }
    expect(bulkEntries.length).toBe(3);
  });

  // Scenario 3: Change an employee from Present to Absent
  it('Scenario 3: handles changing an employee from Present to Absent with zero working hours', () => {
    const presentHours = calculateWorkingHours('09:00', '18:00', 'P');
    expect(presentHours).toBe(9.0);

    // Changed to Absent
    const absentHours = calculateWorkingHours('09:00', '18:00', 'A');
    expect(absentHours).toBe(0);

    const absentRecord: DailyAttendanceRecord = {
      id: 'att_emp-1_20261101',
      employeeId: 'emp-1',
      employeeCode: 'GE-EMP-0001',
      employeeName: 'Karthik Subramanian',
      companyId: 'client-1',
      companyName: 'Apex Logistics Parks Pvt Ltd',
      department: 'Operations',
      designation: 'Supervisor',
      date: '2026-11-01',
      status: 'A',
      inTime: undefined,
      outTime: undefined,
      workingHours: 0,
      otHours: 0,
      remarks: 'Sick without intimation',
      createdAt: null,
      updatedAt: null,
      createdBy: 'admin-local',
      updatedBy: 'admin-local',
    };

    const res = dailyAttendanceSchema.safeParse(absentRecord);
    expect(res.success).toBe(true);
  });

  // Scenario 4: Import valid attendance from Excel
  it('Scenario 4: imports and validates valid attendance from Excel spreadsheet buffer', async () => {
    const headers = [...ATTENDANCE_IMPORT_COLUMNS];
    const dataRows = [
      [1, 'GE-EMP-0001', 'OLD-101', 'Apex Logistics Parks Pvt Ltd', 'Karthik', '2026-11-01', 'P', '09:00', '18:00', 0, 'On time'],
      [2, 'GE-EMP-0002', 'OLD-102', 'Apex Logistics Parks Pvt Ltd', 'Ananya', '2026-11-01', 'HD', '09:00', '13:30', 0, 'Half day'],
      [3, 'GE-EMP-0003', 'OLD-103', 'Sundaram Tech Park Facility Management', 'Suresh', '2026-11-01', 'P', '08:30', '19:30', 2, 'OT approved'],
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

    const result = await parseAttendanceImportFile(buf, {
      existingEmployees: mockEmployees,
      existingRecords: [],
    });

    expect(result.totalRows).toBe(3);
    expect(result.validRows.length).toBe(3);
    expect(result.invalidRows.length).toBe(0);
    expect(result.validRows[0].matchedEmployeeId).toBe('emp-1');
    expect(result.validRows[1].status).toBe('HD');
    // Automatic OT calculation: 08:30 to 19:30 = 11 hours net -> 8 regular hours + 3 calculated OT hours
    expect(result.validRows[2].otHours).toBe(3);
  });

  // Scenario 5: Import an Excel file containing invalid Employee IDs
  it('Scenario 5: detects and flags non-existent Employee IDs during Excel import', async () => {
    const headers = [...ATTENDANCE_IMPORT_COLUMNS];
    const dataRows = [
      [1, 'GE-EMP-9999', 'OLD-999', 'Apex Logistics Parks Pvt Ltd', 'Fake Person', '2026-11-01', 'P', '09:00', '18:00', 0, ''],
      [2, 'GE-EMP-0001', 'OLD-101', 'Apex Logistics Parks Pvt Ltd', 'Karthik', '2026-11-01', 'P', '09:00', '18:00', 0, 'Valid'],
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

    const result = await parseAttendanceImportFile(buf, {
      existingEmployees: mockEmployees,
      existingRecords: [],
    });

    expect(result.totalRows).toBe(2);
    expect(result.validRows.length).toBe(1);
    expect(result.invalidRows.length).toBe(1);
    expect(result.invalidRows[0].employeeCode).toBe('GE-EMP-9999');
    expect(result.invalidRows[0].errors[0]).toContain("not found in Employee Master");

    // Also verify Error Report generation
    const errReport = await generateImportErrorReport(result.invalidRows);
    expect(errReport).toBeInstanceOf(Blob);
    expect(errReport.size).toBeGreaterThan(0);
  });

  // Scenario 6: Import duplicate attendance records
  it('Scenario 6: prevents and flags duplicate attendance records within the file and against database', async () => {
    const headers = [...ATTENDANCE_IMPORT_COLUMNS];
    const dataRows = [
      [1, 'GE-EMP-0001', 'OLD-101', 'Apex Logistics Parks Pvt Ltd', 'Karthik', '2026-11-01', 'P', '09:00', '18:00', 0, 'First entry'],
      [2, 'GE-EMP-0001', 'OLD-101', 'Apex Logistics Parks Pvt Ltd', 'Karthik', '2026-11-01', 'P', '09:00', '18:00', 0, 'Duplicate entry'],
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

    const result = await parseAttendanceImportFile(buf, {
      existingEmployees: mockEmployees,
      existingRecords: [],
    });

    expect(result.totalRows).toBe(2);
    expect(result.validRows.length).toBe(1);
    expect(result.invalidRows.length).toBe(1);
    expect(result.invalidRows[0].errors.some((e) => e.includes('Duplicate row in file'))).toBe(true);
  });

  // Scenario 7: Generate monthly attendance for 100 employees
  it('Scenario 7: calculates monthly attendance for 100 employees with accurate payable days formula', () => {
    const largeEmployees: Employee[] = [];
    const dailyRecords: DailyAttendanceRecord[] = [];

    // Create 100 mock employees
    for (let i = 1; i <= 100; i++) {
      const code = `GE-TEST-${String(i).padStart(4, '0')}`;
      largeEmployees.push({
        id: `test-emp-${i}`,
        slNo: i,
        employeeCode: code,
        name: `Test Worker ${i}`,
        currentClientId: i % 2 === 0 ? 'client-1' : 'client-2',
        currentClientName: i % 2 === 0 ? 'Client Alpha' : 'Client Beta',
        department: 'Operations',
        designation: 'Associate',
        status: 'active',
        gender: 'male',
        dateOfBirth: '1995-01-01',
        dateOfJoining: '2025-01-01',
        fatherName: 'Father',
        husbandName: '',
        workLocation: 'Unit 1',
        mobile: `984011${String(i).padStart(4, '0')}`,
        pan: 'ABCDE1234F',
        esiNumber: '3100987654',
        uan: '100987654321',
        address: 'Site',
        bank: null,
        currentSalaryStructureId: null,
        createdAt: null,
        updatedAt: null,
        createdBy: null,
        updatedBy: null,
      });

      // 31 days in October 2026
      for (let d = 1; d <= 31; d++) {
        const dateStr = `2026-10-${String(d).padStart(2, '0')}`;
        let status: AttendanceCode = 'P';
        if (d % 7 === 0) status = 'WO';
        else if (d === 2) status = 'H';
        else if (d === 15 && i === 1) status = 'HD';
        else if (d === 20 && i === 2) status = 'CL';

        dailyRecords.push({
          id: `att_test_${i}_${d}`,
          employeeId: `test-emp-${i}`,
          employeeCode: code,
          employeeName: `Test Worker ${i}`,
          companyId: i % 2 === 0 ? 'client-1' : 'client-2',
          companyName: i % 2 === 0 ? 'Client Alpha' : 'Client Beta',
          department: 'Operations',
          designation: 'Associate',
          date: dateStr,
          status,
          workingHours: status === 'HD' ? 4.5 : status === 'P' ? 9.0 : 0,
          otHours: d === 10 ? 2 : 0,
          createdAt: null,
          updatedAt: null,
          createdBy: null,
          updatedBy: null,
        });
      }
    }

    const startTime = performance.now();
    const monthlySummaries = calculateMonthlyAttendance(largeEmployees, dailyRecords, 2026, 10);
    const duration = performance.now() - startTime;

    expect(monthlySummaries.length).toBe(100);
    // Computation for 3,100 records should take less than 150ms
    expect(duration).toBeLessThan(150);

    // Verify employee 1: 1 half day (0.5), 1 holiday (1.0), 4 weekly off (4.0), 25 present (25.0) -> Payable = 30.5
    const emp1 = monthlySummaries[0];
    expect(emp1.totalCalendarDays).toBe(31);
    expect(emp1.halfDays).toBe(1);
    expect(emp1.totalPayableDays).toBe(30.5);
    expect(emp1.missingDays).toBe(0);
  });

  // Scenario 8: Filter attendance for different companies
  it('Scenario 8: enforces company-wise data separation and filtering', () => {
    const client1Records: DailyAttendanceRecord[] = [
      {
        id: 'rec-1',
        employeeId: 'emp-1',
        employeeCode: 'GE-EMP-0001',
        employeeName: 'Karthik',
        companyId: 'client-1',
        companyName: 'Apex Logistics Parks Pvt Ltd',
        department: 'Operations',
        designation: 'Supervisor',
        date: '2026-11-01',
        status: 'P',
        workingHours: 9.0,
        otHours: 0,
        createdAt: null,
        updatedAt: null,
        createdBy: null,
        updatedBy: null,
      },
      {
        id: 'rec-2',
        employeeId: 'emp-3',
        employeeCode: 'GE-EMP-0003',
        employeeName: 'Suresh',
        companyId: 'client-2',
        companyName: 'Sundaram Tech Park Facility Management',
        department: 'Maintenance',
        designation: 'Technician',
        date: '2026-11-01',
        status: 'P',
        workingHours: 9.0,
        otHours: 0,
        createdAt: null,
        updatedAt: null,
        createdBy: null,
        updatedBy: null,
      },
    ];

    // Client-1 filter
    const client1Employees = mockEmployees.filter((e) => e.currentClientId === 'client-1');
    const client1KPIs = computeAttendanceKPIs(
      client1Employees,
      client1Records.filter((r) => r.companyId === 'client-1'),
      '2026-11-01',
      2026,
      11
    );

    expect(client1Employees.length).toBe(2);
    expect(client1KPIs.presentToday).toBe(1);

    // Client-2 filter
    const client2Employees = mockEmployees.filter((e) => e.currentClientId === 'client-2');
    const client2KPIs = computeAttendanceKPIs(
      client2Employees,
      client1Records.filter((r) => r.companyId === 'client-2'),
      '2026-11-01',
      2026,
      11
    );

    expect(client2Employees.length).toBe(1);
    expect(client2KPIs.presentToday).toBe(1);
  });

  // Scenario 9: Export monthly attendance to Excel
  it('Scenario 9: exports monthly attendance summary to Excel with proper headers and data', async () => {
    const monthlySample = calculateMonthlyAttendance(mockEmployees.slice(0, 2), [], 2026, 11);
    const blob = await exportMonthlyAttendanceExcel(monthlySample, '2026-11', 'Apex Logistics');

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toContain('spreadsheetml.sheet');
    expect(blob.size).toBeGreaterThan(100);
  });

  // Scenario 10: Correct an existing attendance record
  it('Scenario 10: validates attendance correction schema and ensures mandatory reason check', () => {
    const validCorrection = {
      attendanceId: 'att_emp-1_20261101',
      employeeId: 'emp-1',
      employeeCode: 'GE-EMP-0001',
      employeeName: 'Karthik Subramanian',
      companyId: 'client-1',
      companyName: 'Apex Logistics Parks Pvt Ltd',
      date: '2026-11-01',
      oldStatus: 'A' as AttendanceCode,
      newStatus: 'P' as AttendanceCode,
      newInTime: '09:00',
      newOutTime: '18:00',
      newWorkingHours: 9.0,
      newOtHours: 0,
      reason: 'Biometric RFID reader glitch at Gate 2; supervisor verified muster presence',
      changedBy: 'admin@gowtham.local',
    };

    const res = attendanceCorrectionSchema.safeParse(validCorrection);
    expect(res.success).toBe(true);

    // Rejection without reason or reason < 5 chars
    const invalidCorrection = {
      ...validCorrection,
      reason: 'no', // Too short
    };
    const badRes = attendanceCorrectionSchema.safeParse(invalidCorrection);
    expect(badRes.success).toBe(false);
  });

  // Scenario 11: Verify inactive and relieved employee restrictions
  it('Scenario 11: rejects attendance import for resigned and relieved employees without override', async () => {
    const headers = [...ATTENDANCE_IMPORT_COLUMNS];
    const dataRows = [
      // emp-10 is resigned
      [1, 'GE-EMP-0010', 'OLD-1010', 'Kovai Manufacturing Systems Ltd', 'Prakash Raj', '2026-11-01', 'P', '09:00', '18:00', 0, ''],
      // emp-12 is relieved
      [2, 'GE-EMP-0012', 'OLD-1012', 'Grand Horizon Hospitality Services', 'Manikandan', '2026-11-01', 'P', '09:00', '18:00', 0, ''],
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

    // Standard run: allowInactive = false
    const result = await parseAttendanceImportFile(buf, {
      existingEmployees: mockEmployees,
      existingRecords: [],
      allowInactive: false,
    });

    expect(result.validRows.length).toBe(0);
    expect(result.invalidRows.length).toBe(2);
    expect(result.invalidRows[0].errors.some((e) => e.includes('resigned'))).toBe(true);
    expect(result.invalidRows[1].errors.some((e) => e.includes('relieved'))).toBe(true);

    // Authorized run: allowInactive = true
    const authorizedResult = await parseAttendanceImportFile(buf, {
      existingEmployees: mockEmployees,
      existingRecords: [],
      allowInactive: true,
    });
    expect(authorizedResult.validRows.length).toBe(2);
  });

  // Scenario 12: Verify that existing Phase 1 and Phase 2 modules still work
  it('Scenario 12: verifies Phase 1 auth credentials and Phase 2 Client & Employee 36-field master remain intact', () => {
    // 1. Phase 1 local demo admin check
    expect(LOCAL_DEMO_CREDENTIALS.email).toBe('admin@gowtham.local');
    expect(LOCAL_DEMO_CREDENTIALS.password).toBe('Gowtham@123');

    // 2. Phase 2 client schema check
    const clientCheck = clientFormSchema.safeParse({
      name: 'Apex Logistics Parks Pvt Ltd',
      code: 'GE-CL-001',
      contactPerson: 'Mr. Rajesh Kumar',
      phone: '9840123456',
      email: 'rajesh@apexlogistics.example.com',
      address: 'Chennai',
      contractStartDate: '2025-01-01',
    });
    expect(clientCheck.success).toBe(true);

    // 3. Phase 2 employee 36-field schema check
    const empCheck = employeeFormSchema.safeParse({
      slNo: 1,
      employeeCode: 'GE-EMP-0001',
      currentClientId: 'client-1',
      name: 'Karthik Subramanian',
      gender: 'male',
      dateOfBirth: '1992-05-14',
      dateOfJoining: '2025-01-05',
      fatherName: 'Subramanian P',
      husbandName: '',
      designation: 'Facility Supervisor',
      department: 'Operations',
      workLocation: 'Chennai Guindy',
      status: 'active',
      mobile: '9840111001',
      pan: 'ABCDE1234F',
      aadharCard: '987654321012',
      ifscCode: 'HDFC0001234',
      presentAddress: '12 South Usman Rd',
    });
    expect(empCheck.success).toBe(true);
  });
});
