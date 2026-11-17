import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { EmployeeRepository } from '@/lib/db/repositories/employeeRepository';
import { ClientRepository } from '@/lib/db/repositories/clientRepository';
import { UserRepository } from '@/lib/db/repositories/userRepository';
import { runMigrations } from '@/lib/db/migrationRunner';
import {
  generateAttendanceTemplate,
  generateMonthlyMatrixTemplate,
  parseAttendanceImportFile,
  generateImportErrorReport,
} from '@/lib/excel/attendanceImport';
import {
  exportDailyAttendanceExcel,
  exportWeeklyAttendanceExcel,
  exportMonthlyAttendanceExcel,
  exportIndividualEmployeeAttendanceExcel,
  exportCompanyWiseAttendanceExcel,
} from '@/lib/excel/attendanceExport';
import { requireRole } from '@/lib/auth/serverAuth';
import type { AuthenticatedUser } from '@/lib/auth/session';

describe('PHASE 3: ATTENDANCE MANAGEMENT & EXCEL INTEGRATION TEST SUITE', () => {
  const testDbPath = path.resolve(process.cwd(), 'data', 'test_attendance_phase3.sqlite');
  let client: Client;
  let attendanceRepo: AttendanceRepository;
  let employeeRepo: EmployeeRepository;
  let clientRepo: ClientRepository;
  let userRepo: UserRepository;

  beforeAll(async () => {
    if (fs.existsSync(testDbPath)) {
      try {
        fs.unlinkSync(testDbPath);
      } catch {}
    }

    client = createClient({ url: `file:${testDbPath}` });
    await runMigrations(client);

    attendanceRepo = new AttendanceRepository(client);
    employeeRepo = new EmployeeRepository(client);
    clientRepo = new ClientRepository(client);
    userRepo = new UserRepository(client);

    // Setup base user
    await userRepo.create({
      id: 'admin_p3',
      email: 'admin.p3@gowtham.local',
      displayName: 'P3 Super Admin',
      password: 'password123',
      role: 'superAdmin',
    });

    // Setup client companies
    await clientRepo.create({
      id: 'comp_client_a',
      code: 'CL-A',
      name: 'Client Alpha Industries',
      contactPerson: 'Mr. Alpha',
      phone: '9876543210',
      email: 'alpha@client.com',
      status: 'active',
    });

    await clientRepo.create({
      id: 'comp_client_b',
      code: 'CL-B',
      name: 'Client Beta Logistics',
      contactPerson: 'Mr. Beta',
      phone: '9876543211',
      email: 'beta@client.com',
      status: 'active',
    });

    // Setup employees
    await employeeRepo.create({
      id: 'emp_001',
      employee_code: 'GE-EMP-001',
      name: 'Ravi Kumar',
      current_client_id: 'comp_client_a',
      department: 'Security',
      designation: 'Security Guard',
      work_location: 'Alpha Site 1',
      mobile: '9876543210',
      status: 'active',
      date_of_joining: '2026-01-01',
    });

    await employeeRepo.create({
      id: 'emp_002',
      employee_code: 'GE-EMP-002',
      name: 'Priya Sundaram',
      current_client_id: 'comp_client_a',
      department: 'Housekeeping',
      designation: 'Supervisor',
      work_location: 'Alpha Site 1',
      mobile: '9876543211',
      status: 'active',
      date_of_joining: '2026-01-01',
    });

    await employeeRepo.create({
      id: 'emp_003',
      employee_code: 'GE-EMP-003',
      name: 'Murugan Velu',
      current_client_id: 'comp_client_b',
      department: 'Logistics',
      designation: 'Loader',
      work_location: 'Beta Warehouse',
      mobile: '9876543212',
      status: 'active',
      date_of_joining: '2026-02-01',
    });
  });

  afterAll(async () => {
    try {
      client.close();
      if (fs.existsSync(testDbPath)) {
        fs.unlinkSync(testDbPath);
      }
    } catch {}
  });

  // 1. DAILY ATTENDANCE ENTRY, DUPLICATE PREVENTION & DELETION
  describe('1. Daily Attendance Entry & Integrity', () => {
    it('should record manual attendance with auto-calculated hours and OT', async () => {
      const rec = await attendanceRepo.upsertDailyRecord({
        employeeId: 'emp_001',
        clientId: 'comp_client_a',
        date: '2026-11-01',
        status: 'P',
        inTime: '09:00',
        outTime: '18:00',
        workingHours: 9.0,
        otHours: 1.0,
        remarks: 'Punctual check-in with 1h approved OT',
      });

      expect(rec.employee_id).toBe('emp_001');
      expect(rec.status).toBe('P');
      expect(rec.working_hours).toBe(9.0);
      expect(rec.ot_hours).toBe(1.0);
      expect(rec.employee_name).toBe('Ravi Kumar');
      expect(rec.client_name).toBe('Client Alpha Industries');
    });

    it('should prevent duplicate records for the same employee and date via upsert on conflict', async () => {
      // Upserting the same employee and date updates the existing record rather than creating a duplicate row
      await attendanceRepo.upsertDailyRecord({
        employeeId: 'emp_001',
        clientId: 'comp_client_a',
        date: '2026-11-01',
        status: 'HD',
        inTime: '09:00',
        outTime: '13:30',
        workingHours: 4.5,
        otHours: 0,
        remarks: 'Corrected to Half Day',
      });

      const records = await attendanceRepo.getDailyRecords({
        employeeId: 'emp_001',
        date: '2026-11-01',
      });

      expect(records.length).toBe(1);
      expect(records[0].status).toBe('HD');
      expect(records[0].working_hours).toBe(4.5);
      expect(records[0].remarks).toBe('Corrected to Half Day');
    });

    it('should allow authorized users to delete attendance record by ID or employee+date', async () => {
      // Create temporary record
      await attendanceRepo.upsertDailyRecord({
        employeeId: 'emp_002',
        clientId: 'comp_client_a',
        date: '2026-11-01',
        status: 'A',
        workingHours: 0,
        otHours: 0,
      });

      const beforeDelete = await attendanceRepo.getDailyRecords({
        employeeId: 'emp_002',
        date: '2026-11-01',
      });
      expect(beforeDelete.length).toBe(1);

      const deleted = await attendanceRepo.deleteDailyRecordByEmployeeAndDate('emp_002', '2026-11-01');
      expect(deleted).toBe(true);

      const afterDelete = await attendanceRepo.getDailyRecords({
        employeeId: 'emp_002',
        date: '2026-11-01',
      });
      expect(afterDelete.length).toBe(0);
    });
  });

  // 2. BULK ATTENDANCE ENTRY
  describe('2. Bulk Attendance Entry', () => {
    it('should mark multiple employees in batch atomically', async () => {
      const bulkPayload = [
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-02',
          status: 'P' as const,
          inTime: '09:00',
          outTime: '18:00',
          workingHours: 9.0,
          otHours: 0,
          remarks: 'Bulk marked Present',
        },
        {
          employeeId: 'emp_002',
          clientId: 'comp_client_a',
          date: '2026-11-02',
          status: 'P' as const,
          inTime: '09:00',
          outTime: '18:00',
          workingHours: 9.0,
          otHours: 0,
          remarks: 'Bulk marked Present',
        },
        {
          employeeId: 'emp_003',
          clientId: 'comp_client_b',
          date: '2026-11-02',
          status: 'WO' as const,
          inTime: null,
          outTime: null,
          workingHours: 0,
          otHours: 0,
          remarks: 'Bulk marked Weekly Off',
        },
      ];

      const res = await attendanceRepo.bulkUpsertDailyRecords(bulkPayload);
      expect(res.processed).toBe(3);

      const savedA = await attendanceRepo.getDailyRecords({ clientId: 'comp_client_a', date: '2026-11-02' });
      expect(savedA.length).toBe(2);
      expect(savedA.every((r) => r.status === 'P')).toBe(true);

      const savedB = await attendanceRepo.getDailyRecords({ clientId: 'comp_client_b', date: '2026-11-02' });
      expect(savedB.length).toBe(1);
      expect(savedB[0].status).toBe('WO');
    });
  });

  // 3. ATTENDANCE DASHBOARD AGGREGATIONS
  describe('3. Attendance Dashboard Aggregations', () => {
    it('should calculate live stats across Present, Absent, Half-Day, Leave, WO, and Holiday', async () => {
      // Seed a comprehensive set of daily records for 2026-11-03
      await attendanceRepo.bulkUpsertDailyRecords([
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-03',
          status: 'P',
          workingHours: 8.0,
          otHours: 2.0,
        },
        {
          employeeId: 'emp_002',
          clientId: 'comp_client_a',
          date: '2026-11-03',
          status: 'CL',
          workingHours: 0,
          otHours: 0,
        },
        {
          employeeId: 'emp_003',
          clientId: 'comp_client_b',
          date: '2026-11-03',
          status: 'HD',
          workingHours: 4.0,
          otHours: 0,
        },
      ]);

      const stats = await attendanceRepo.getAttendanceDashboardStats({
        date: '2026-11-03',
        month: '2026-11',
      });

      expect(stats.totalActiveEmployees).toBe(3);
      expect(stats.presentToday).toBe(1);
      expect(stats.halfDayToday).toBe(1);
      expect(stats.onLeaveToday).toBe(1);
      expect(stats.absentToday).toBe(0); // Leaves and Half Days are NOT counted as absent
      expect(stats.weeklySummary.length).toBe(7);
      expect(stats.monthlySummary.totalCalendarDays).toBe(30); // November has 30 days
      expect(stats.monthlySummary.totalOvertimeHours).toBeGreaterThanOrEqual(2.0);
    });
  });

  // 4. MONTHLY ATTENDANCE SUMMARY & PAYABLE DAYS FORMULA
  describe('4. Monthly Attendance Summary & Payable Days', () => {
    it('should calculate payable days where Leave, Weekly Off and Holidays are NOT counted as absent', async () => {
      // Seed November records for employee emp_001:
      // 10 Present (1.0 each)
      // 2 Half Days (0.5 each)
      // 2 Paid Leaves (1.0 each)
      // 4 Weekly Offs (1.0 each)
      // 1 Holiday (1.0 each)
      // 1 Absent (0.0 payable)
      const emp1Records = [
        ...Array.from({ length: 10 }, (_, i) => ({
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: `2026-11-${String(i + 4).padStart(2, '0')}`,
          status: 'P' as const,
          workingHours: 8.0,
          otHours: 0,
        })),
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-14',
          status: 'HD' as const,
          workingHours: 4.0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-15',
          status: 'HD' as const,
          workingHours: 4.0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-16',
          status: 'PL' as const,
          workingHours: 0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-17',
          status: 'SL' as const,
          workingHours: 0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-18',
          status: 'WO' as const,
          workingHours: 0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-19',
          status: 'WO' as const,
          workingHours: 0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-20',
          status: 'WO' as const,
          workingHours: 0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-21',
          status: 'WO' as const,
          workingHours: 0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-22',
          status: 'H' as const,
          workingHours: 0,
          otHours: 0,
        },
        {
          employeeId: 'emp_001',
          clientId: 'comp_client_a',
          date: '2026-11-23',
          status: 'A' as const,
          workingHours: 0,
          otHours: 0,
        },
      ];

      await attendanceRepo.bulkUpsertDailyRecords(emp1Records);

      const summaries = await attendanceRepo.getComprehensiveMonthlySummary({
        month: '2026-11',
        employeeId: 'emp_001',
      });

      expect(summaries.length).toBe(1);
      const s = summaries[0];
      expect(s.totalCalendarDays).toBe(30);
      expect(s.presentDays).toBe(12);
      expect(s.halfDays).toBe(3); // 1 from earlier test + 2 new
      expect(s.paidLeaves).toBe(2);
      expect(s.weeklyOffs).toBe(4);
      expect(s.holidays).toBe(1);
      expect(s.absentDays).toBe(1);

      // Payable Days formula:
      // Present (12) + HalfDays (3 * 0.5 = 1.5) + PaidLeaves (2) + WeeklyOffs (4) + Holidays (1) = 20.5
      expect(s.totalPayableDays).toBe(20.5);
      // Leaves, Weekly Offs and Holidays are distinct from Absences:
      expect(s.absentDays).toBe(1);
    });
  });

  // 5. EXCEL IMPORT & TEMPLATE GENERATION
  describe('5. Excel Import Engine (7-Column Format & Validation)', () => {
    it('should generate a 7-column Excel template with exact headers', async () => {
      const blob = await generateAttendanceTemplate();
      expect(blob).toBeDefined();
      expect(blob.size).toBeGreaterThan(1000);

      const XLSX = await import('xlsx');
      const buf = await blob.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json(ws, { header: 1 }) as string[][];

      expect(json[0]).toEqual(expect.arrayContaining([
        'Employee ID',
        'Employee Name',
        'Attendance Date',
        'Status',
        'Remarks',
      ]));
      expect(json[0].some(h => /check-?in/i.test(h))).toBe(true);
      expect(json[0].some(h => /check-?out/i.test(h))).toBe(true);
    });

    it('should validate parsed attendance rows and reject unknown employees and cross-company violations', async () => {
      const XLSX = await import('xlsx');

      const testRows = [
        // Valid row
        {
          'Employee ID': 'GE-EMP-001',
          'Employee Name': 'Ravi Kumar',
          'Attendance Date': '2026-11-25',
          'Check-in': '09:00',
          'Check-out': '18:00',
          'Status': 'P',
          'Remarks': 'Standard shift',
        },
        // Invalid row: Non-existent employee
        {
          'Employee ID': 'GE-NON-EXISTENT',
          'Employee Name': 'Ghost Worker',
          'Attendance Date': '2026-11-25',
          'Check-in': '09:00',
          'Check-out': '18:00',
          'Status': 'P',
          'Remarks': 'Should fail',
        },
        // Cross-company violation: emp_003 belongs to comp_client_b, trying to import under comp_client_a
        {
          'Employee ID': 'GE-EMP-003',
          'Employee Name': 'Murugan Velu',
          'Attendance Date': '2026-11-25',
          'Check-in': '09:00',
          'Check-out': '18:00',
          'Status': 'P',
          'Remarks': 'Cross company test',
        },
      ];

      const ws = XLSX.utils.json_to_sheet(testRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const existingEmployees = [
        {
          id: 'emp_001',
          employeeCode: 'GE-EMP-001',
          name: 'Ravi Kumar',
          currentClientId: 'comp_client_a',
          currentClientName: 'Client Alpha Industries',
          status: 'active' as const,
        } as any,
        {
          id: 'emp_003',
          employeeCode: 'GE-EMP-003',
          name: 'Murugan Velu',
          currentClientId: 'comp_client_b',
          currentClientName: 'Client Beta Logistics',
          status: 'active' as const,
        } as any,
      ];

      const result = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
        selectedCompanyName: 'Client Alpha Industries',
        selectedDate: '2026-11-25',
      });

      expect(result.totalRows).toBe(3);
      expect(result.validRows.length).toBe(1);
      expect(result.validRows[0].employeeCode).toBe('GE-EMP-001');

      expect(result.invalidRows.length).toBe(2);
      expect(result.invalidRows.some((r) => r.errors.some((e) => e.includes('not found')))).toBe(true);
      expect(result.invalidRows.some((r) => r.errors.some((e) => e.includes('Cross-company')))).toBe(true);

      // Verify error report generation
      const errorBlob = await generateImportErrorReport(result.invalidRows);
      expect(errorBlob.size).toBeGreaterThan(1000);
    });

    it('should record import batches in attendance_import_batches table', async () => {
      const batchId = `bat_${Date.now()}`;
      await attendanceRepo.recordImportBatch({
        id: batchId,
        clientId: 'comp_client_a',
        period: '2026-11',
        fileName: 'alpha_muster_nov.xlsx',
        filePath: 'local_storage',
        totalRows: 10,
        validRows: 9,
        errorRows: 1,
        status: 'validated',
        uploadedBy: 'admin_p3',
        errors: [
          {
            rowNumber: 10,
            columnName: 'Status',
            rawValue: 'INVALID_CODE',
            errorMessage: 'Unrecognized attendance code',
            severity: 'error',
          },
        ],
      });

      const batches = await attendanceRepo.getImportBatches({ clientId: 'comp_client_a' });
      expect(batches.length).toBeGreaterThanOrEqual(1);
      const found = batches.find((b) => b.id === batchId);
      expect(found).toBeDefined();
      expect(found.total_rows).toBe(10);
      expect(found.error_rows).toBe(1);
    });
  });

  // 6. EXCEL EXPORT ENGINE (ALL 5 REQUIRED TYPES)
  describe('6. Excel Export Engine', () => {
    const mockDailyRecords = [
      {
        id: 'r1',
        employeeId: 'emp_001',
        employeeCode: 'GE-EMP-001',
        employeeName: 'Ravi Kumar',
        companyId: 'comp_client_a',
        companyName: 'Client Alpha Industries',
        department: 'Security',
        designation: 'Security Guard',
        date: '2026-11-01',
        status: 'P' as const,
        workingHours: 9.0,
        otHours: 1.0,
        remarks: 'Normal duty',
        createdAt: '' as any,
        updatedAt: '' as any,
        createdBy: 'admin',
        updatedBy: 'admin',
      },
      {
        id: 'r2',
        employeeId: 'emp_002',
        employeeCode: 'GE-EMP-002',
        employeeName: 'Priya Sundaram',
        companyId: 'comp_client_a',
        companyName: 'Client Alpha Industries',
        department: 'Housekeeping',
        designation: 'Supervisor',
        date: '2026-11-01',
        status: 'HD' as const,
        workingHours: 4.5,
        otHours: 0,
        remarks: 'Half day',
        createdAt: '' as any,
        updatedAt: '' as any,
        createdBy: 'admin',
        updatedBy: 'admin',
      },
    ];

    it('1. should export Daily Attendance to Excel', async () => {
      const blob = await exportDailyAttendanceExcel(mockDailyRecords, '2026-11-01', 'Client Alpha Industries');
      expect(blob).toBeDefined();
      expect(blob.size).toBeGreaterThan(1000);
    });

    it('2. should export Weekly Attendance to Excel', async () => {
      const blob = await exportWeeklyAttendanceExcel(mockDailyRecords, '2026-11-01', '2026-11-07', 'Client Alpha Industries');
      expect(blob).toBeDefined();
      expect(blob.size).toBeGreaterThan(1000);
    });

    it('3. should export Monthly Attendance Summary to Excel', async () => {
      const monthlyMock = [
        {
          employeeId: 'emp_001',
          employeeCode: 'GE-EMP-001',
          employeeName: 'Ravi Kumar',
          companyId: 'comp_client_a',
          companyName: 'Client Alpha Industries',
          department: 'Security',
          designation: 'Security Guard',
          status: 'active' as const,
          presentDays: 22,
          absentDays: 2,
          halfDays: 1,
          paidLeave: 1,
          sickLeave: 0,
          casualLeave: 0,
          weeklyOff: 4,
          holidays: 0,
          leaveWithoutPay: 0,
          otHours: 10,
          totalCalendarDays: 30,
          totalPayableDays: 27.5,
          missingDays: 0,
          dailyStatuses: {},
        },
      ];

      const blob = await exportMonthlyAttendanceExcel(monthlyMock as any, '2026-11', 'Client Alpha Industries');
      expect(blob).toBeDefined();
      expect(blob.size).toBeGreaterThan(1000);
    });

    it('4. should export Individual Employee Attendance history to Excel', async () => {
      const blob = await exportIndividualEmployeeAttendanceExcel(
        {
          employeeCode: 'GE-EMP-001',
          name: 'Ravi Kumar',
          currentClientName: 'Client Alpha Industries',
          department: 'Security',
          designation: 'Security Guard',
        },
        mockDailyRecords,
        '2026-11'
      );
      expect(blob).toBeDefined();
      expect(blob.size).toBeGreaterThan(1000);
    });

    it('5. should export Client Company Attendance summary to Excel', async () => {
      const companyMock = [
        {
          companyId: 'comp_client_a',
          companyCode: 'CL-A',
          companyName: 'Client Alpha Industries',
          totalEmployees: 2,
          activeEmployees: 2,
          totalPresentDays: 40,
          totalAbsentDays: 4,
          totalHalfDays: 2,
          totalLeaveDays: 2,
          totalOTHours: 10,
          averageAttendanceRate: 91.5,
        },
      ];

      const blob = await exportCompanyWiseAttendanceExcel(companyMock, '2026-11');
      expect(blob).toBeDefined();
      expect(blob.size).toBeGreaterThan(1000);
    });
  });

  // 7. ROLE-BASED ACCESS CONTROL
  describe('7. Role-Based Attendance Access Enforcement', () => {
    const superAdminUser: AuthenticatedUser = {
      id: 'u_super',
      email: 'super@gowtham.local',
      displayName: 'Super Admin',
      role: 'superAdmin',
      isActive: true,
      assignedClientIds: [],
    };

    const hrAdminUser: AuthenticatedUser = {
      id: 'u_hr',
      email: 'hr@gowtham.local',
      displayName: 'HR Admin',
      role: 'hrAdmin',
      isActive: true,
      assignedClientIds: [],
    };

    const opsUser: AuthenticatedUser = {
      id: 'u_ops',
      email: 'ops@gowtham.local',
      displayName: 'Operations Officer',
      role: 'operations',
      isActive: true,
      assignedClientIds: ['comp_client_a'],
    };

    const financeUser: AuthenticatedUser = {
      id: 'u_fin',
      email: 'fin@gowtham.local',
      displayName: 'Finance Lead',
      role: 'payrollFinance',
      isActive: true,
      assignedClientIds: [],
    };

    it('should permit superAdmin and hrAdmin to perform deletion', () => {
      expect(() => requireRole(superAdminUser, ['superAdmin', 'hrAdmin'])).not.toThrow();
      expect(() => requireRole(hrAdminUser, ['superAdmin', 'hrAdmin'])).not.toThrow();
    });

    it('should forbid operations and payrollFinance from deleting attendance records', () => {
      expect(() => requireRole(opsUser, ['superAdmin', 'hrAdmin'])).toThrow(/Forbidden/);
      expect(() => requireRole(financeUser, ['superAdmin', 'hrAdmin'])).toThrow(/Forbidden/);
    });

    it('should permit operations to mark attendance and bulk entry', () => {
      expect(() =>
        requireRole(opsUser, ['superAdmin', 'operations', 'hrAdmin'])
      ).not.toThrow();
    });

    it('should forbid payrollFinance from modifying daily attendance (view & export only)', () => {
      expect(() =>
        requireRole(financeUser, ['superAdmin', 'operations', 'hrAdmin'])
      ).toThrow(/Forbidden/);
    });
  });

  // 8. MONTHLY ATTENDANCE MATRIX EXCEL IMPORT (1 TO 31 DAYS FORMAT)
  describe('8. Monthly Attendance Matrix Excel Import (1 to 31 Days Format)', () => {
    const existingEmployees = [
      {
        id: 'emp_001',
        employeeCode: 'GE-EMP-001',
        name: 'Ravi Kumar',
        currentClientId: 'comp_client_a',
        currentClientName: 'Client Alpha Industries',
        status: 'active' as const,
      } as any,
      {
        id: 'emp_002',
        employeeCode: 'GE-EMP-002',
        name: 'Priya Sundaram',
        currentClientId: 'comp_client_a',
        currentClientName: 'Client Alpha Industries',
        status: 'active' as const,
      } as any,
      {
        id: 'emp_003',
        employeeCode: 'GE-EMP-003',
        name: 'Murugan Velu',
        currentClientId: 'comp_client_b',
        currentClientName: 'Client Beta Logistics',
        status: 'active' as const,
      } as any,
    ];

    it('should automatically detect header row when preceded by title metadata and identify month/year', async () => {
      const XLSX = await import('xlsx');

      // Title metadata rows
      const titleRow1 = ['GOWTHAM ENTERPRISES - CLIENT ATTENDANCE REPORT'];
      const titleRow2 = ['Client: Client Alpha Industries | Location: Site 1'];
      const titleRow3 = ['ATTENDANCE FOR THE MONTH OF OCTOBER 2026'];
      const emptyRow: string[] = [];

      // Header row with S.No, EMP ID, NAME, 1..31, Total W/D, Total OT Hrs
      const headers = ['S.No', 'EMP ID', 'NAME'];
      for (let d = 1; d <= 31; d++) {
        headers.push(String(d));
      }
      headers.push('Total W/D', 'Total OT Hrs');

      // Employee 1 row
      const emp1Row = [1, 'GE-EMP-001', 'Ravi Kumar'];
      for (let d = 1; d <= 31; d++) {
        emp1Row.push(d % 7 === 0 ? 'WO' : 'P');
      }
      emp1Row.push(27, 0); // Total W/D, Total OT Hrs

      const ws = XLSX.utils.aoa_to_sheet([
        titleRow1,
        titleRow2,
        titleRow3,
        emptyRow,
        headers,
        emp1Row,
      ]);

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Attendance_Oct');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const result = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
        selectedCompanyName: 'Client Alpha Industries',
      });

      expect(result.formatDetected).toBe('matrix');
      expect(result.detectedMonthYear).toBeDefined();
      expect(result.detectedMonthYear?.year).toBe(2026);
      expect(result.detectedMonthYear?.month).toBe(10);
      expect(result.matrixMetadata?.headerRowIndex).toBe(4);
      expect(result.validRows.length).toBe(31);
      expect(result.invalidRows.length).toBe(0);

      // Verify date unrolling for October 2026
      expect(result.validRows[0].attendanceDate).toBe('2026-10-01');
      expect(result.validRows[30].attendanceDate).toBe('2026-10-31');
      expect(result.validRows[0].employeeCode).toBe('GE-EMP-001');
      expect(result.validRows[0].employeeName).toBe('Ravi Kumar');
    });

    it('should correctly map status codes P, A, WO, PH, HD and calculate working hours', async () => {
      const XLSX = await import('xlsx');

      const headers = ['S.No', 'EMP ID', 'NAME'];
      for (let d = 1; d <= 31; d++) {
        headers.push(String(d));
      }
      headers.push('Total W/D', 'Total OT Hrs');

      // Day 1: P, Day 2: A, Day 3: WO, Day 4: PH, Day 5: HD, rest P
      const empRow = [1, 'GE-EMP-001', 'Ravi Kumar'];
      empRow.push('P', 'A', 'WO', 'PH', 'HD');
      for (let d = 6; d <= 31; d++) {
        empRow.push('P');
      }
      empRow.push(28, 0);

      const ws = XLSX.utils.aoa_to_sheet([
        ['ATTENDANCE FOR OCTOBER 2026'],
        headers,
        empRow,
      ]);

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const result = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
        selectedCompanyName: 'Client Alpha Industries',
      });

      expect(result.validRows.length).toBe(31);

      // Day 1: P
      const day1 = result.validRows.find((r) => r.attendanceDate === '2026-10-01');
      expect(day1?.status).toBe('P');
      expect(day1?.inTime).toBe('09:00');
      expect(day1?.outTime).toBe('18:00');

      // Day 2: A
      const day2 = result.validRows.find((r) => r.attendanceDate === '2026-10-02');
      expect(day2?.status).toBe('A');

      // Day 3: WO
      const day3 = result.validRows.find((r) => r.attendanceDate === '2026-10-03');
      expect(day3?.status).toBe('WO');

      // Day 4: PH -> mapped to H
      const day4 = result.validRows.find((r) => r.attendanceDate === '2026-10-04');
      expect(day4?.status).toBe('H');

      // Day 5: HD
      const day5 = result.validRows.find((r) => r.attendanceDate === '2026-10-05');
      expect(day5?.status).toBe('HD');
      expect(day5?.inTime).toBe('09:00');
      expect(day5?.outTime).toBe('13:30');
    });

    it('should validate calendar boundaries: February 2026 has 28 days and must NOT create Feb 29/30/31', async () => {
      const XLSX = await import('xlsx');

      const headers = ['S.No', 'EMP ID', 'NAME'];
      for (let d = 1; d <= 31; d++) {
        headers.push(String(d));
      }
      headers.push('Total W/D', 'Total OT Hrs');

      const empRow = [1, 'GE-EMP-001', 'Ravi Kumar'];
      for (let d = 1; d <= 31; d++) {
        empRow.push('P');
      }
      empRow.push(28, 0);

      const ws = XLSX.utils.aoa_to_sheet([
        ['ATTENDANCE FOR FEBRUARY 2026'],
        headers,
        empRow,
      ]);

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Feb_2026');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const result = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
        selectedCompanyName: 'Client Alpha Industries',
      });

      expect(result.validRows.length).toBe(28);
      // Strictly verify no dates for Feb 29, 30, or 31 exist
      const invalidFebDates = result.validRows.filter((r) =>
        ['2026-02-29', '2026-02-30', '2026-02-31'].includes(r.attendanceDate)
      );
      expect(invalidFebDates.length).toBe(0);
      expect(result.validRows[27].attendanceDate).toBe('2026-02-28');
    });

    it('should handle blank day cells according to policy and NEVER convert them to Absent', async () => {
      const XLSX = await import('xlsx');

      const headers = ['S.No', 'EMP ID', 'NAME'];
      for (let d = 1; d <= 31; d++) {
        headers.push(String(d));
      }
      headers.push('Total W/D', 'Total OT Hrs');

      // Employee has marked attendance only for days 1 to 10; days 11 to 31 are blank
      const empRow = [1, 'GE-EMP-001', 'Ravi Kumar'];
      for (let d = 1; d <= 10; d++) {
        empRow.push('P');
      }
      for (let d = 11; d <= 31; d++) {
        empRow.push(''); // blank
      }
      empRow.push(10, 0);

      const ws = XLSX.utils.aoa_to_sheet([
        ['MONTHLY ATTENDANCE FOR OCTOBER 2026'],
        headers,
        empRow,
      ]);

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const result = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
        selectedCompanyName: 'Client Alpha Industries',
      });

      // Valid rows should ONLY be the 10 marked days
      expect(result.validRows.length).toBe(10);
      // Zero rows should have status 'A' (blanks must never become Absent)
      const absentRows = result.validRows.filter((r) => r.status === 'A');
      expect(absentRows.length).toBe(0);
    });

    it('should ignore S.No and calculated summary columns when unrolling daily records', async () => {
      const XLSX = await import('xlsx');

      const headers = ['S.No', 'EMP ID', 'NAME', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31', 'Total W/D', 'Total OT Hrs'];

      const empRow = [1, 'GE-EMP-001', 'Ravi Kumar'];
      for (let d = 1; d <= 31; d++) empRow.push('P');
      empRow.push(26, 4.5);

      const ws = XLSX.utils.aoa_to_sheet([
        ['OCTOBER 2026 ATTENDANCE'],
        headers,
        empRow,
      ]);

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const result = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
        selectedCompanyName: 'Client Alpha Industries',
      });

      // Exactly 31 daily records unrolled; summary columns were ignored
      expect(result.validRows.length).toBe(31);
      const summaryKeys = result.validRows.map((r) => r.attendanceDate);
      expect(summaryKeys.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true);
    });

    it('should validate cross-company restrictions and unknown employees in monthly matrix', async () => {
      const XLSX = await import('xlsx');

      const headers = ['S.No', 'EMP ID', 'NAME'];
      for (let d = 1; d <= 31; d++) headers.push(String(d));
      headers.push('Total W/D', 'Total OT Hrs');

      // Valid employee
      const row1 = [1, 'GE-EMP-001', 'Ravi Kumar'];
      for (let d = 1; d <= 31; d++) row1.push('P');
      row1.push(31, 0);

      // Unknown employee
      const row2 = [2, 'UNKNOWN-999', 'Fake Worker'];
      for (let d = 1; d <= 31; d++) row2.push('P');
      row2.push(31, 0);

      // Cross-company employee: GE-EMP-003 belongs to comp_client_b, importing for comp_client_a
      const row3 = [3, 'GE-EMP-003', 'Murugan Velu'];
      for (let d = 1; d <= 31; d++) row3.push('P');
      row3.push(31, 0);

      const ws = XLSX.utils.aoa_to_sheet([
        ['OCTOBER 2026 ATTENDANCE'],
        headers,
        row1,
        row2,
        row3,
      ]);

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const result = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
        selectedCompanyName: 'Client Alpha Industries',
      });

      expect(result.validRows.length).toBe(31); // GE-EMP-001
      expect(result.invalidRows.length).toBe(62); // 31 for unknown + 31 for cross-company
      expect(result.invalidRows.some((r) => r.errors.some((e) => e.includes('not found in Employee Master')))).toBe(true);
      expect(result.invalidRows.some((r) => r.errors.some((e) => e.includes('Cross-company')))).toBe(true);

      // Generate downloadable error report
      const errorBlob = await generateImportErrorReport(result.invalidRows);
      expect(errorBlob.size).toBeGreaterThan(1000);
    });

    it('should prompt user to select month/year if not present in workbook', async () => {
      const XLSX = await import('xlsx');

      const headers = ['S.No', 'EMP ID', 'NAME'];
      for (let d = 1; d <= 31; d++) headers.push(String(d));
      headers.push('Total W/D', 'Total OT Hrs');

      const row1 = [1, 'GE-EMP-001', 'Ravi Kumar'];
      for (let d = 1; d <= 31; d++) row1.push('P');
      row1.push(31, 0);

      // Sheet has NO month/year in title and sheet name is generic
      const ws = XLSX.utils.aoa_to_sheet([
        ['COMPANY ATTENDANCE ROSTER'],
        headers,
        row1,
      ]);

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Muster_Roll');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      // Call without specifying month/year
      const initialResult = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
      });

      expect(initialResult.formatDetected).toBe('matrix');
      expect(initialResult.needsMonthYearSelection).toBe(true);
      expect(initialResult.validRows.length).toBe(0);

      // User selects September (9) 2026: September has 30 days
      const userSelectedResult = await parseAttendanceImportFile(buf, {
        existingEmployees,
        existingRecords: [],
        selectedCompanyId: 'comp_client_a',
        selectedYear: 2026,
        selectedMonth: 9,
      });

      expect(userSelectedResult.needsMonthYearSelection).toBe(false);
      expect(userSelectedResult.validRows.length).toBe(30); // 30 days in September
      expect(userSelectedResult.validRows[0].attendanceDate).toBe('2026-09-01');
      expect(userSelectedResult.validRows[29].attendanceDate).toBe('2026-09-30');
    });

    it('should generate a monthly matrix Excel template with days 1 to 31', async () => {
      const blob = await generateMonthlyMatrixTemplate(2026, 10);
      expect(blob.size).toBeGreaterThan(2000);
    });
  });
});
