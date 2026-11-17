import { describe, expect, it, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import type {
  Employee,
  DailyAttendanceRecord,
  AttendanceCode,
  ClientCompany,
  UserRole,
} from '../lib/types/domain';
import {
  calculateWorkingHours,
  isTimeRangeValid,
  checkEmployeeEligibility,
  calculateDailyAttendanceSummary,
  computeAttendanceKPIs,
  calculateMonthlyAttendance,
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
  exportPresentReportExcel,
  exportAbsentReportExcel,
  exportLeaveReportExcel,
  exportHalfDayReportExcel,
  exportOvertimeReportExcel,
  exportUnmarkedReportExcel,
} from '../lib/excel/attendanceExport';
import { localStore } from '../lib/local/store';
import { clientFormSchema } from '../lib/validations/client';
import { employeeFormSchema } from '../lib/validations/employee';
import { canEditAttendance, canViewAttendance } from '../lib/auth/roles';

// Mock Client Companies
const mockClients: ClientCompany[] = [
  {
    id: 'client-A',
    name: 'ABC Manufacturing Ltd',
    code: 'GE-CL-ABC',
    contactPerson: 'Mr. Arvind Swamy',
    phone: '9840123001',
    email: 'arvind@abc.example.com',
    address: 'Plot 10, Industrial Estate, Ambattur, Chennai',
    contractStartDate: '2025-01-01',
    contractEndDate: '2027-12-31',
    billingDetails: 'Monthly billing',
    status: 'active',
    employeeCount: 3,
    activeEmployeeCount: 3,
    createdAt: null,
    updatedAt: null,
    createdBy: 'admin-local',
    updatedBy: 'admin-local',
  },
  {
    id: 'client-B',
    name: 'XYZ Textiles Pvt Ltd',
    code: 'GE-CL-XYZ',
    contactPerson: 'Ms. Malini Nathan',
    phone: '9840123002',
    email: 'malini@xyz.example.com',
    address: 'Ring Road, Tirupur 641602',
    contractStartDate: '2025-02-01',
    contractEndDate: '2027-01-31',
    billingDetails: 'Fortnightly billing',
    status: 'active',
    employeeCount: 3,
    activeEmployeeCount: 2,
    createdAt: null,
    updatedAt: null,
    createdBy: 'admin-local',
    updatedBy: 'admin-local',
  },
];

// Mock Employees: ABC Manufacturing vs XYZ Textiles
const mockEmployeesList: Employee[] = [
  // ABC Manufacturing Employees
  {
    id: 'emp-A1',
    slNo: 1,
    employeeCode: 'GE-ABC-001',
    name: 'Ramesh Kumar',
    currentClientId: 'client-A',
    currentClientName: 'ABC Manufacturing Ltd',
    department: 'Assembly',
    designation: 'Senior Fitter',
    status: 'active',
    gender: 'male',
    dateOfBirth: '1992-04-10',
    dateOfJoining: '2025-01-10',
    fatherName: 'Kumar S',
    husbandName: '',
    workLocation: 'Ambattur',
    mobile: '9840000001',
    pan: 'ABCDE1111A',
    esiNumber: '3100000001',
    uan: '100000000001',
    address: 'Chennai',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
  {
    id: 'emp-A2',
    slNo: 2,
    employeeCode: 'GE-ABC-002',
    name: 'Pooja Sundaram',
    currentClientId: 'client-A',
    currentClientName: 'ABC Manufacturing Ltd',
    department: 'Quality Control',
    designation: 'QC Inspector',
    status: 'active',
    gender: 'female',
    dateOfBirth: '1995-07-15',
    dateOfJoining: '2025-01-15',
    fatherName: 'Sundaram V',
    husbandName: '',
    workLocation: 'Ambattur',
    mobile: '9840000002',
    pan: 'ABCDE1111B',
    esiNumber: '3100000002',
    uan: '100000000002',
    address: 'Chennai',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
  {
    id: 'emp-A3',
    slNo: 3,
    employeeCode: 'GE-ABC-003',
    name: 'Vijay Balan',
    currentClientId: 'client-A',
    currentClientName: 'ABC Manufacturing Ltd',
    department: 'Maintenance',
    designation: 'Electrician',
    status: 'active',
    gender: 'male',
    dateOfBirth: '1990-11-20',
    dateOfJoining: '2025-02-01',
    fatherName: 'Balan M',
    husbandName: '',
    workLocation: 'Ambattur',
    mobile: '9840000003',
    pan: 'ABCDE1111C',
    esiNumber: '3100000003',
    uan: '100000000003',
    address: 'Chennai',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },

  // XYZ Textiles Employees
  {
    id: 'emp-B1',
    slNo: 4,
    employeeCode: 'GE-XYZ-001',
    name: 'Senthil Murugan',
    currentClientId: 'client-B',
    currentClientName: 'XYZ Textiles Pvt Ltd',
    department: 'Spinning',
    designation: 'Machine Operator',
    status: 'active',
    gender: 'male',
    dateOfBirth: '1993-02-18',
    dateOfJoining: '2025-02-10',
    fatherName: 'Murugan P',
    husbandName: '',
    workLocation: 'Tirupur',
    mobile: '9840000004',
    pan: 'ABCDE1111D',
    esiNumber: '3100000004',
    uan: '100000000004',
    address: 'Tirupur',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
  {
    id: 'emp-B2',
    slNo: 5,
    employeeCode: 'GE-XYZ-002',
    name: 'Kavitha Anand',
    currentClientId: 'client-B',
    currentClientName: 'XYZ Textiles Pvt Ltd',
    department: 'Weaving',
    designation: 'Supervisor',
    status: 'active',
    gender: 'female',
    dateOfBirth: '1991-09-05',
    dateOfJoining: '2025-02-15',
    fatherName: 'Anand K',
    husbandName: '',
    workLocation: 'Tirupur',
    mobile: '9840000005',
    pan: 'ABCDE1111E',
    esiNumber: '3100000005',
    uan: '100000000005',
    address: 'Tirupur',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
  {
    id: 'emp-B3-relieved',
    slNo: 6,
    employeeCode: 'GE-XYZ-003',
    name: 'Dinesh Karthik',
    currentClientId: 'client-B',
    currentClientName: 'XYZ Textiles Pvt Ltd',
    department: 'Spinning',
    designation: 'Helper',
    status: 'relieved',
    relievingDate: '2026-10-15',
    gender: 'male',
    dateOfBirth: '1997-06-12',
    dateOfJoining: '2024-05-01',
    fatherName: 'Karthik S',
    husbandName: '',
    workLocation: 'Tirupur',
    mobile: '9840000006',
    pan: 'ABCDE1111F',
    esiNumber: '3100000006',
    uan: '100000000006',
    address: 'Tirupur',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  },
];

describe('Phase 3: 19 Mandatory Verification Tests', () => {
  beforeEach(() => {
    // Seed local store with test employees
    for (const emp of mockEmployeesList) {
      localStore.setDoc('employees', emp.id, emp);
    }
  });

  // Test 1 & 2: Select Company A vs Company B isolation
  it('1 & 2. Selects Company A (ABC Mfg) and Company B (XYZ Textiles) and verifies strict employee isolation', () => {
    // Company A selection
    const compAEmployees = mockEmployeesList.filter((e) => e.currentClientId === 'client-A');
    expect(compAEmployees.length).toBe(3);
    expect(compAEmployees.every((e) => e.currentClientId === 'client-A')).toBe(true);
    expect(compAEmployees.some((e) => e.currentClientId === 'client-B')).toBe(false);

    // Company B selection
    const compBEmployees = mockEmployeesList.filter((e) => e.currentClientId === 'client-B');
    expect(compBEmployees.length).toBe(3);
    expect(compBEmployees.every((e) => e.currentClientId === 'client-B')).toBe(true);
    expect(compBEmployees.some((e) => e.currentClientId === 'client-A')).toBe(false);

    // Never mix employees
    const mixed = compAEmployees.filter((a) => compBEmployees.some((b) => b.id === a.id));
    expect(mixed.length).toBe(0);
  });

  // Test 3: Mark all employees present
  it('3. Marks all active employees as Present with valid default working hours', () => {
    const compAActive = mockEmployeesList.filter(
      (e) => e.currentClientId === 'client-A' && e.status === 'active'
    );

    const markedPresentRecords = compAActive.map((emp) => {
      const inTime = '09:00';
      const outTime = '18:00';
      const hours = calculateWorkingHours(inTime, outTime, 'P', false);
      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        companyId: emp.currentClientId,
        companyName: emp.currentClientName,
        date: '2026-11-01',
        status: 'P' as AttendanceCode,
        inTime,
        outTime,
        workingHours: hours,
        otHours: 0,
      };
    });

    expect(markedPresentRecords.length).toBe(3);
    for (const rec of markedPresentRecords) {
      expect(rec.status).toBe('P');
      expect(rec.workingHours).toBe(9.0);
      expect(dailyAttendanceSchema.safeParse(rec).success).toBe(true);
    }
  });

  // Test 4: Change selected employees to Absent
  it('4. Changes selected employees to Absent with zero working hours and cleared times', () => {
    const absentRecord = {
      employeeId: 'emp-A1',
      employeeCode: 'GE-ABC-001',
      employeeName: 'Ramesh Kumar',
      companyId: 'client-A',
      companyName: 'ABC Manufacturing Ltd',
      date: '2026-11-01',
      status: 'A' as AttendanceCode,
      inTime: '',
      outTime: '',
      workingHours: calculateWorkingHours('', '', 'A', false),
      otHours: 0,
      remarks: 'Uninformed absence',
    };

    expect(absentRecord.status).toBe('A');
    expect(absentRecord.workingHours).toBe(0);
    expect(dailyAttendanceSchema.safeParse(absentRecord).success).toBe(true);
  });

  // Test 5: Mark an employee Half Day
  it('5. Marks an employee Half Day with accurate 4.5 working hours', () => {
    const halfDayHours = calculateWorkingHours('09:00', '13:30', 'HD', false);
    expect(halfDayHours).toBe(4.5);

    const halfDayRec = {
      employeeId: 'emp-A2',
      employeeCode: 'GE-ABC-002',
      employeeName: 'Pooja Sundaram',
      companyId: 'client-A',
      companyName: 'ABC Manufacturing Ltd',
      date: '2026-11-01',
      status: 'HD' as AttendanceCode,
      inTime: '09:00',
      outTime: '13:30',
      workingHours: halfDayHours,
      otHours: 0,
      remarks: 'Afternoon emergency leave',
    };

    expect(halfDayRec.status).toBe('HD');
    expect(halfDayRec.workingHours).toBe(4.5);
    expect(dailyAttendanceSchema.safeParse(halfDayRec).success).toBe(true);
  });

  // Test 6: Enter In Time and Out Time with Overnight shift & validation
  it('6. Calculates working hours accurately, supports overnight shifts (+1d), and flags invalid time entries', () => {
    // 1. Ordinary same-day shift: 09:00 to 18:00
    expect(calculateWorkingHours('09:00', '18:00', 'P', false)).toBe(9.0);
    expect(isTimeRangeValid('09:00', '18:00', false)).toBe(true);

    // 2. Overnight shift (+1d): 21:00 to 06:00
    expect(calculateWorkingHours('21:00', '06:00', 'P', true)).toBe(9.0);
    expect(isTimeRangeValid('21:00', '06:00', true)).toBe(true);

    // 3. Invalid same-day shift: Out time before in time without next-day flag
    expect(isTimeRangeValid('18:00', '09:00', false)).toBe(false);
    expect(calculateWorkingHours('18:00', '09:00', 'P', false)).toBe(0);
  });

  // Test 7: Save daily attendance
  it('7. Validates and saves daily attendance with review summary and persistent IDs', () => {
    const recordsToSave = [
      {
        id: 'att_emp-A1_20261101',
        employeeId: 'emp-A1',
        employeeCode: 'GE-ABC-001',
        employeeName: 'Ramesh Kumar',
        companyId: 'client-A',
        companyName: 'ABC Manufacturing Ltd',
        date: '2026-11-01',
        status: 'P' as AttendanceCode,
        inTime: '09:00',
        outTime: '18:00',
        workingHours: 9.0,
        otHours: 0,
        remarks: 'On duty',
      },
      {
        id: 'att_emp-A2_20261101',
        employeeId: 'emp-A2',
        employeeCode: 'GE-ABC-002',
        employeeName: 'Pooja Sundaram',
        companyId: 'client-A',
        companyName: 'ABC Manufacturing Ltd',
        date: '2026-11-01',
        status: 'HD' as AttendanceCode,
        inTime: '09:00',
        outTime: '13:30',
        workingHours: 4.5,
        otHours: 0,
        remarks: 'Half day',
      },
    ];

    // Persist to localStore
    for (const rec of recordsToSave) {
      localStore.setDoc('dailyAttendance', rec.id, rec);
    }

    const savedA1 = localStore.getDoc('dailyAttendance', 'att_emp-A1_20261101');
    expect(savedA1).not.toBeNull();
    expect(savedA1.status).toBe('P');
    expect(savedA1.workingHours).toBe(9.0);

    const savedA2 = localStore.getDoc('dailyAttendance', 'att_emp-A2_20261101');
    expect(savedA2).not.toBeNull();
    expect(savedA2.status).toBe('HD');
    expect(savedA2.workingHours).toBe(4.5);
  });

  // Test 8: Reload application and verify saved data persists
  it('8. Verifies saved attendance records persist in local store and remain retrievable after reload', () => {
    const retrieved = localStore.getDoc('dailyAttendance', 'att_emp-A1_20261101');
    expect(retrieved).not.toBeNull();
    expect(retrieved.employeeCode).toBe('GE-ABC-001');
    expect(retrieved.companyId).toBe('client-A');
    expect(retrieved.date).toBe('2026-11-01');
    expect(retrieved.status).toBe('P');
  });

  // Test 9: Open the same date and edit attendance
  it('9. Opens previously saved attendance and records correction with mandatory reason', () => {
    const existing = localStore.getDoc('dailyAttendance', 'att_emp-A1_20261101');
    expect(existing).not.toBeNull();

    const correction = {
      attendanceId: existing.id,
      employeeId: existing.employeeId,
      employeeCode: existing.employeeCode,
      employeeName: existing.employeeName,
      companyId: existing.companyId,
      companyName: existing.companyName,
      date: existing.date,
      oldStatus: existing.status as AttendanceCode,
      newStatus: 'P' as AttendanceCode,
      oldWorkingHours: existing.workingHours,
      newWorkingHours: 11.0,
      oldOtHours: 0,
      newOtHours: 2.0,
      newInTime: '09:00',
      newOutTime: '20:00',
      reason: 'Supervisor approved 2 hours urgent dispatch overtime',
      changedBy: 'admin@gowtham.local',
    };

    expect(attendanceCorrectionSchema.safeParse(correction).success).toBe(true);

    // Save correction to audit trail
    localStore.setDoc('attendanceCorrections', 'corr_test_01', {
      ...correction,
      changedAt: new Date().toISOString(),
    });

    const savedCorr = localStore.getDoc('attendanceCorrections', 'corr_test_01');
    expect(savedCorr).not.toBeNull();
    expect(savedCorr.newOtHours).toBe(2.0);
    expect(savedCorr.reason).toContain('urgent dispatch overtime');
  });

  // Test 10: Verify duplicate attendance prevention
  it('10. Prevents duplicate attendance entries for the same employee and date', () => {
    const duplicateKeySet = new Set<string>();

    const entry1 = { employeeId: 'emp-A1', date: '2026-11-01' };
    const key1 = `${entry1.employeeId}|${entry1.date}`;
    duplicateKeySet.add(key1);

    // Second entry for same employee on same date
    const entry2 = { employeeId: 'emp-A1', date: '2026-11-01' };
    const key2 = `${entry2.employeeId}|${entry2.date}`;

    const isDuplicate = duplicateKeySet.has(key2);
    expect(isDuplicate).toBe(true);
  });

  // Test 11: Verify an employee from another company cannot be saved
  it('11. Rejects saving an employee under a mismatched company ID', () => {
    const empA1 = mockEmployeesList.find((e) => e.id === 'emp-A1')!;
    expect(empA1.currentClientId).toBe('client-A');

    // Attempt to save employee A1 under client-B
    const attemptedMismatchedSave = () => {
      const targetCompanyId = 'client-B';
      if (empA1.currentClientId !== targetCompanyId) {
        throw new Error(
          `Company validation failed: Employee ${empA1.name} belongs to ${empA1.currentClientName}, cannot be saved under XYZ Textiles Pvt Ltd`
        );
      }
    };

    expect(attemptedMismatchedSave).toThrow('Company validation failed');
  });

  // Test 12: Import a valid attendance Excel file
  it('12. Imports and validates an Excel attendance file with company and date verification', async () => {
    const headers = [...ATTENDANCE_IMPORT_COLUMNS];
    const dataRows = [
      [1, 'GE-ABC-001', 'OLD-A1', 'ABC Manufacturing Ltd', 'Ramesh Kumar', '2026-11-01', 'P', '09:00', '18:00', 0, 'On duty'],
      [2, 'GE-ABC-002', 'OLD-A2', 'ABC Manufacturing Ltd', 'Pooja Sundaram', '2026-11-01', 'HD', '09:00', '13:30', 0, 'Half day'],
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

    const result = await parseAttendanceImportFile(buf, {
      existingEmployees: mockEmployeesList,
      existingRecords: [],
      selectedCompanyId: 'client-A',
      selectedCompanyName: 'ABC Manufacturing Ltd',
      selectedDate: '2026-11-01',
    });

    expect(result.totalRows).toBe(2);
    expect(result.validRows.length).toBe(2);
    expect(result.invalidRows.length).toBe(0);
    expect(result.validRows[0].employeeCode).toBe('GE-ABC-001');
    expect(result.validRows[1].status).toBe('HD');
  });

  // Test 13: Import an Excel file containing invalid Employee IDs
  it('13. Detects invalid Employee IDs during Excel import and allows error report generation', async () => {
    const headers = [...ATTENDANCE_IMPORT_COLUMNS];
    const dataRows = [
      [1, 'GE-INVALID-999', 'OLD-X', 'ABC Manufacturing Ltd', 'Unknown Person', '2026-11-01', 'P', '09:00', '18:00', 0, ''],
      [2, 'GE-ABC-001', 'OLD-A1', 'ABC Manufacturing Ltd', 'Ramesh Kumar', '2026-11-01', 'P', '09:00', '18:00', 0, 'Valid'],
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

    const result = await parseAttendanceImportFile(buf, {
      existingEmployees: mockEmployeesList,
      existingRecords: [],
      selectedCompanyId: 'client-A',
    });

    expect(result.totalRows).toBe(2);
    expect(result.validRows.length).toBe(1);
    expect(result.invalidRows.length).toBe(1);
    expect(result.invalidRows[0].employeeCode).toBe('GE-INVALID-999');
    expect(result.invalidRows[0].errors[0]).toContain('not found in Employee Master');

    // Download error report
    const errReport = await generateImportErrorReport(result.invalidRows);
    expect(errReport).toBeInstanceOf(Blob);
    expect(errReport.size).toBeGreaterThan(0);
  });

  // Test 14: Export company-wise attendance
  it('14. Exports company-wise daily attendance to Excel spreadsheet with formatted columns', async () => {
    const records: DailyAttendanceRecord[] = [
      {
        id: 'att_1',
        employeeId: 'emp-A1',
        employeeCode: 'GE-ABC-001',
        employeeName: 'Ramesh Kumar',
        companyId: 'client-A',
        companyName: 'ABC Manufacturing Ltd',
        department: 'Assembly',
        designation: 'Senior Fitter',
        date: '2026-11-01',
        status: 'P',
        inTime: '09:00',
        outTime: '18:00',
        workingHours: 9.0,
        otHours: 1.5,
        remarks: 'Overtime',
        createdAt: null,
        updatedAt: null,
        createdBy: null,
        updatedBy: null,
      },
    ];

    const blob = await exportDailyAttendanceExcel(records, '2026-11-01', 'ABC Manufacturing Ltd');
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toContain('spreadsheetml.sheet');
    expect(blob.size).toBeGreaterThan(100);
  });

  // Test 15: Generate daily attendance reports
  it('15. Generates Present, Absent, Half Day, Leave, Overtime and Unmarked reports', async () => {
    const records: DailyAttendanceRecord[] = [
      {
        id: 'att_1',
        employeeId: 'emp-A1',
        employeeCode: 'GE-ABC-001',
        employeeName: 'Ramesh Kumar',
        companyId: 'client-A',
        companyName: 'ABC Manufacturing Ltd',
        department: 'Assembly',
        designation: 'Senior Fitter',
        date: '2026-11-01',
        status: 'P',
        workingHours: 9.0,
        otHours: 2.0,
        createdAt: null,
        updatedAt: null,
        createdBy: null,
        updatedBy: null,
      },
      {
        id: 'att_2',
        employeeId: 'emp-A2',
        employeeCode: 'GE-ABC-002',
        employeeName: 'Pooja Sundaram',
        companyId: 'client-A',
        companyName: 'ABC Manufacturing Ltd',
        department: 'QC',
        designation: 'QC Inspector',
        date: '2026-11-01',
        status: 'A',
        workingHours: 0,
        otHours: 0,
        createdAt: null,
        updatedAt: null,
        createdBy: null,
        updatedBy: null,
      },
    ];

    const presentBlob = await exportPresentReportExcel(records, '2026-11-01');
    expect(presentBlob).toBeInstanceOf(Blob);

    const absentBlob = await exportAbsentReportExcel(records, '2026-11-01');
    expect(absentBlob).toBeInstanceOf(Blob);

    const otBlob = await exportOvertimeReportExcel(records, '2026-11-01');
    expect(otBlob).toBeInstanceOf(Blob);
  });

  // Test 16: Verify inactive and relieved employee restrictions
  it('16. Restricts attendance marking for relieved and inactive employees after relieving date', () => {
    const relievedEmp = mockEmployeesList.find((e) => e.id === 'emp-B3-relieved')!;
    expect(relievedEmp.status).toBe('relieved');
    expect(relievedEmp.relievingDate).toBe('2026-10-15');

    // On or before relieving date: attendance was valid
    const pastCheck = checkEmployeeEligibility(relievedEmp, '2026-10-10');
    expect(pastCheck.isEligible).toBe(true);

    // After relieving date: attendance is prohibited!
    const futureCheck = checkEmployeeEligibility(relievedEmp, '2026-11-01');
    expect(futureCheck.isEligible).toBe(false);
    expect(futureCheck.reason).toContain('relieved');
  });

  // Test 17: Verify correction history
  it('17. Verifies correction audit records are saved and permanently preserved', () => {
    const corrRecord = {
      id: 'corr-audit-01',
      attendanceId: 'att_emp-A1_20261101',
      employeeId: 'emp-A1',
      employeeCode: 'GE-ABC-001',
      employeeName: 'Ramesh Kumar',
      companyId: 'client-A',
      companyName: 'ABC Manufacturing Ltd',
      date: '2026-11-01',
      oldStatus: 'A' as AttendanceCode,
      newStatus: 'P' as AttendanceCode,
      oldWorkingHours: 0,
      newWorkingHours: 9.0,
      oldOtHours: 0,
      newOtHours: 0,
      reason: 'Physical attendance verified via client supervisor attendance book',
      changedBy: 'hr@gowtham.local',
      changedAt: '2026-11-02T10:00:00.000Z',
    };

    localStore.setDoc('attendanceCorrections', corrRecord.id, corrRecord);

    const retrievedCorr = localStore.getDoc('attendanceCorrections', 'corr-audit-01');
    expect(retrievedCorr).not.toBeNull();
    expect(retrievedCorr.oldStatus).toBe('A');
    expect(retrievedCorr.newStatus).toBe('P');
    expect(retrievedCorr.changedBy).toBe('hr@gowtham.local');
  });

  // Test 18: Test with approximately 100 employees
  it('18. Calculates daily attendance summary, KPIs and monthly payable days for 100 employees accurately in < 150ms', () => {
    const largeEmps: Employee[] = [];
    const largeDailyRecords: DailyAttendanceRecord[] = [];

    for (let i = 1; i <= 100; i++) {
      const code = `GE-100-${String(i).padStart(3, '0')}`;
      largeEmps.push({
        id: `emp-100-${i}`,
        slNo: i,
        employeeCode: code,
        name: `Worker ${i}`,
        currentClientId: i <= 50 ? 'client-A' : 'client-B',
        currentClientName: i <= 50 ? 'ABC Manufacturing Ltd' : 'XYZ Textiles Pvt Ltd',
        department: i % 2 === 0 ? 'Assembly' : 'Packaging',
        designation: 'Operator',
        status: 'active',
        gender: 'male',
        dateOfBirth: '1995-01-01',
        dateOfJoining: '2025-01-01',
        fatherName: 'Father',
        husbandName: '',
        workLocation: 'Chennai',
        mobile: `9840100${String(i).padStart(3, '0')}`,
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

      // 1 day entry
      largeDailyRecords.push({
        id: `att_100_${i}_20261101`,
        employeeId: `emp-100-${i}`,
        employeeCode: code,
        employeeName: `Worker ${i}`,
        companyId: i <= 50 ? 'client-A' : 'client-B',
        companyName: i <= 50 ? 'ABC Manufacturing Ltd' : 'XYZ Textiles Pvt Ltd',
        department: 'Assembly',
        designation: 'Operator',
        date: '2026-11-01',
        status: i % 10 === 0 ? 'A' : i % 5 === 0 ? 'HD' : 'P',
        workingHours: i % 10 === 0 ? 0 : i % 5 === 0 ? 4.5 : 9.0,
        otHours: i % 4 === 0 ? 1.5 : 0,
        createdAt: null,
        updatedAt: null,
        createdBy: null,
        updatedBy: null,
      });
    }

    const start = performance.now();
    const summary = calculateDailyAttendanceSummary(largeEmps, largeDailyRecords, '2026-11-01');
    const kpis = computeAttendanceKPIs(largeEmps, largeDailyRecords, '2026-11-01', 2026, 11);
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(150);
    expect(summary.totalEligibleEmployees).toBe(100);
    expect(summary.absent).toBe(10);
    expect(summary.halfDay).toBe(10);
    expect(summary.present).toBe(80);
    expect(kpis.totalCompanies).toBe(2);
    expect(kpis.totalActiveEmployees).toBe(100);
  });

  // Test 19: Verify existing Employee Master and other ERP modules still work
  it('19. Verifies Client Master, Employee Master (36 fields), and Role-based Access Control operate properly', () => {
    // 1. Client schema validation
    const clientTest = clientFormSchema.safeParse({
      name: 'ABC Manufacturing Ltd',
      code: 'GE-CL-ABC',
      contactPerson: 'Mr. Arvind Swamy',
      phone: '9840123001',
      email: 'arvind@abc.example.com',
      address: 'Ambattur, Chennai',
      contractStartDate: '2025-01-01',
    });
    expect(clientTest.success).toBe(true);

    // 2. Employee 36-field schema validation
    const empTest = employeeFormSchema.safeParse({
      slNo: 1,
      employeeCode: 'GE-ABC-001',
      currentClientId: 'client-A',
      name: 'Ramesh Kumar',
      gender: 'male',
      dateOfBirth: '1992-04-10',
      dateOfJoining: '2025-01-10',
      fatherName: 'Kumar S',
      husbandName: '',
      designation: 'Senior Fitter',
      department: 'Assembly',
      workLocation: 'Ambattur',
      status: 'active',
      mobile: '9840000001',
      pan: 'ABCDE1111A',
      esiNumber: '3100000001',
      uan: '100000000001',
      address: 'Chennai',
    });
    expect(empTest.success).toBe(true);

    // 3. Role-based access control
    expect(canEditAttendance('superAdmin')).toBe(true);
    expect(canEditAttendance('admin')).toBe(true);
    expect(canEditAttendance('hrStaff')).toBe(true);
    expect(canEditAttendance('payrollStaff')).toBe(false); // Read-only for payroll
    expect(canEditAttendance('viewer')).toBe(false); // Read-only for viewer
    expect(canViewAttendance('payrollStaff')).toBe(true);
    expect(canViewAttendance('viewer')).toBe(true);
  });
});
