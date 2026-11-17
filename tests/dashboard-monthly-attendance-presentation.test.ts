import { describe, it, expect } from 'vitest';
import type { Employee, DailyAttendanceRecord } from '../lib/types/domain';
import {
  calculateMonthlyAttendance,
  calculateMonthlyAttendanceOverview,
  calculateCompanySummaries,
  getDaysInMonth,
} from '../lib/attendance/calculations';
import { exportEmployeeDetailedGridExcel } from '../lib/excel/attendanceExport';
import * as XLSX from 'xlsx';

describe('Dashboard & Monthly Attendance Presentation Verification', () => {
  // Test employees for Company A and Company B
  const employees: Employee[] = [
    {
      id: 'emp-A1',
      slNo: 1,
      employeeCode: 'EMP-A001',
      name: 'Ravi Kumar',
      currentClientId: 'client-A',
      currentClientName: 'Apex Logistics',
      department: 'Operations',
      designation: 'Supervisor',
      status: 'active',
      gender: 'male',
      dateOfBirth: '1990-01-01',
      dateOfJoining: '2026-01-01',
      fatherName: 'Kumar',
      husbandName: '',
      workLocation: 'Chennai',
      mobile: '9840111111',
      pan: 'ABCDE1111F',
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
      employeeCode: 'EMP-A002',
      name: 'Suresh Raina',
      currentClientId: 'client-A',
      currentClientName: 'Apex Logistics',
      department: 'Logistics',
      designation: 'Driver',
      status: 'active',
      gender: 'male',
      dateOfBirth: '1992-05-15',
      dateOfJoining: '2026-02-01',
      fatherName: 'Raina',
      husbandName: '',
      workLocation: 'Chennai',
      mobile: '9840222222',
      pan: 'ABCDE2222F',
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
      id: 'emp-B1',
      slNo: 3,
      employeeCode: 'EMP-B001',
      name: 'Priya Sharma',
      currentClientId: 'client-B',
      currentClientName: 'Sundaram Tech',
      department: 'IT',
      designation: 'Developer',
      status: 'active',
      gender: 'female',
      dateOfBirth: '1995-10-10',
      dateOfJoining: '2026-03-01',
      fatherName: 'Sharma',
      husbandName: '',
      workLocation: 'Chennai',
      mobile: '9840333333',
      pan: 'ABCDE3333F',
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
  ];

  // Specific attendance records for November 2026 (2026-11)
  const baseAudit = {
    department: 'Operations',
    designation: 'Staff',
    createdAt: null,
    updatedAt: null,
    createdBy: 'test-admin',
    updatedBy: 'test-admin',
  };

  const dailyRecords: DailyAttendanceRecord[] = [
    // emp-A1: 20 days P, 2 days A, 1 day HD, 2 days PL, 1 day SL, 4 days WO
    {
      ...baseAudit,
      id: 'att-1',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-01',
      status: 'WO',
      workingHours: 0,
      otHours: 0,
    },
    {
      ...baseAudit,
      id: 'att-2',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-02',
      status: 'P',
      inTime: '09:00',
      outTime: '18:00',
      workingHours: 9,
      otHours: 1,
    },
    {
      ...baseAudit,
      id: 'att-3',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-03',
      status: 'A',
      workingHours: 0,
      otHours: 0,
    },
    {
      ...baseAudit,
      id: 'att-4',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-04',
      status: 'HD',
      inTime: '09:00',
      outTime: '13:30',
      workingHours: 4.5,
      otHours: 0,
    },
    {
      ...baseAudit,
      id: 'att-5',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-05',
      status: 'PL',
      workingHours: 0,
      otHours: 0,
    },
    {
      ...baseAudit,
      id: 'att-6',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-06',
      status: 'SL',
      workingHours: 0,
      otHours: 0,
    },
    {
      ...baseAudit,
      id: 'att-7',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-07',
      status: 'CL',
      workingHours: 0,
      otHours: 0,
    },
    {
      ...baseAudit,
      id: 'att-8',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-08',
      status: 'H',
      workingHours: 0,
      otHours: 0,
    },
    {
      ...baseAudit,
      id: 'att-9',
      employeeId: 'emp-A1',
      employeeCode: 'EMP-A001',
      employeeName: 'Ravi Kumar',
      companyId: 'client-A',
      companyName: 'Apex Logistics',
      date: '2026-11-09',
      status: 'LWP',
      workingHours: 0,
      otHours: 0,
    },
    // emp-B1: Present on Nov 02, Nov 03
    {
      ...baseAudit,
      id: 'att-10',
      employeeId: 'emp-B1',
      employeeCode: 'EMP-B001',
      employeeName: 'Priya Sharma',
      companyId: 'client-B',
      companyName: 'Sundaram Tech',
      date: '2026-11-02',
      status: 'P',
      inTime: '09:00',
      outTime: '18:00',
      workingHours: 9,
      otHours: 0,
    },
  ];

  it('1. Computes all 12 Dashboard Live Attendance KPI metrics accurately from actual saved records', () => {
    const monthlyData = calculateMonthlyAttendance(employees, dailyRecords, 2026, 11);
    const overview = calculateMonthlyAttendanceOverview(monthlyData, 2026, 11, 'all');

    // 1. Total Active Employees
    expect(overview.totalActiveEmployees).toBe(3);
    // 2. Present Employees (Days & distinct)
    expect(overview.presentDays).toBe(2); // 1 for A1 + 1 for B1
    expect(overview.employeesWithPresent).toBe(2);
    // 3. Absent Employees
    expect(overview.absentDays).toBe(1);
    expect(overview.employeesWithAbsent).toBe(1);
    // 4. Half Day Employees
    expect(overview.halfDays).toBe(1);
    expect(overview.employeesWithHalfDay).toBe(1);
    // 5. Weekly Off
    expect(overview.weeklyOffDays).toBe(1);
    // 6. Paid Leave
    expect(overview.paidLeaveDays).toBe(1);
    // 7. Sick Leave
    expect(overview.sickLeaveDays).toBe(1);
    // 8. Casual Leave
    expect(overview.casualLeaveDays).toBe(1);
    // 9. Holiday
    expect(overview.holidayDays).toBe(1);
    // 10. Leave Without Pay
    expect(overview.leaveWithoutPayDays).toBe(1);
    // 11. Attendance Not Marked (Missing days)
    expect(overview.unmarkedDays).toBeGreaterThan(0);
    // 12. Attendance Percentage
    expect(overview.attendancePercentage).toBeGreaterThanOrEqual(0);
    expect(overview.attendancePercentage).toBeLessThanOrEqual(100);
  });

  it('2. Guarantees 100% mathematical consistency between Dashboard overview and Monthly Register totals', () => {
    const monthlyData = calculateMonthlyAttendance(employees, dailyRecords, 2026, 11);
    const overview = calculateMonthlyAttendanceOverview(monthlyData, 2026, 11, 'all');

    const sumP = monthlyData.reduce((acc, m) => acc + m.presentDays, 0);
    const sumA = monthlyData.reduce((acc, m) => acc + m.absentDays, 0);
    const sumHD = monthlyData.reduce((acc, m) => acc + m.halfDays, 0);
    const sumWO = monthlyData.reduce((acc, m) => acc + m.weeklyOff, 0);
    const sumPL = monthlyData.reduce((acc, m) => acc + m.paidLeave, 0);
    const sumSL = monthlyData.reduce((acc, m) => acc + m.sickLeave, 0);
    const sumCL = monthlyData.reduce((acc, m) => acc + m.casualLeave, 0);
    const sumH = monthlyData.reduce((acc, m) => acc + m.holidays, 0);
    const sumLWP = monthlyData.reduce((acc, m) => acc + m.leaveWithoutPay, 0);
    const sumPayable = monthlyData.reduce((acc, m) => acc + m.totalPayableDays, 0);

    expect(overview.presentDays).toBe(sumP);
    expect(overview.absentDays).toBe(sumA);
    expect(overview.halfDays).toBe(sumHD);
    expect(overview.weeklyOffDays).toBe(sumWO);
    expect(overview.paidLeaveDays).toBe(sumPL);
    expect(overview.sickLeaveDays).toBe(sumSL);
    expect(overview.casualLeaveDays).toBe(sumCL);
    expect(overview.holidayDays).toBe(sumH);
    expect(overview.leaveWithoutPayDays).toBe(sumLWP);
    expect(overview.totalPayableDays).toBe(Math.round(sumPayable * 10) / 10);
  });

  it('3. Verifies Company-wise Attendance Summary table calculates exact totals per company', () => {
    const clients = [
      { id: 'client-A', name: 'Apex Logistics', code: 'APEX', status: 'active' as const },
      { id: 'client-B', name: 'Sundaram Tech', code: 'SUN', status: 'active' as const },
    ] as any;

    const monthlyData = calculateMonthlyAttendance(employees, dailyRecords, 2026, 11);
    const summaries = calculateCompanySummaries(clients, monthlyData);

    const compA = summaries.find((s) => s.companyId === 'client-A');
    expect(compA).toBeDefined();
    expect(compA?.activeEmployees).toBe(2);
    expect(compA?.totalPresentDays).toBe(1);
    expect(compA?.totalAbsentDays).toBe(1);
    expect(compA?.totalHalfDays).toBe(1);
    expect(compA?.totalLeaveDays).toBe(4); // PL(1) + SL(1) + CL(1) + LWP(1)
    expect(compA?.totalWeeklyOffDays).toBe(1);

    const compB = summaries.find((s) => s.companyId === 'client-B');
    expect(compB).toBeDefined();
    expect(compB?.activeEmployees).toBe(1);
    expect(compB?.totalPresentDays).toBe(1);
    expect(compB?.totalAbsentDays).toBe(0);
  });

  it('4. Confirms unmarked days are NEVER counted as Absent', () => {
    const monthlyData = calculateMonthlyAttendance(employees, dailyRecords, 2026, 11);
    const empA2 = monthlyData.find((m) => m.employeeId === 'emp-A2');
    expect(empA2).toBeDefined();
    // empA2 has NO records in dailyRecords for November
    expect(empA2?.presentDays).toBe(0);
    expect(empA2?.absentDays).toBe(0); // Must be 0, NOT 30!
    expect(empA2?.missingDays).toBe(30); // 30 unrecorded days in Nov
  });

  it('5. Verifies dynamic days in month (28, 29, 30, 31)', () => {
    expect(getDaysInMonth(2026, 11)).toBe(30); // November 2026
    expect(getDaysInMonth(2026, 10)).toBe(31); // October 2026
    expect(getDaysInMonth(2026, 2)).toBe(28);  // February 2026 (non-leap)
    expect(getDaysInMonth(2024, 2)).toBe(29);  // February 2024 (leap)
  });

  it('6. Verifies Excel Export generates 31-day Dynamic Grid with all required columns', async () => {
    const monthlyData = calculateMonthlyAttendance(employees, dailyRecords, 2026, 10);
    const blob = await exportEmployeeDetailedGridExcel(monthlyData, 2026, 10);
    expect(blob).toBeDefined();
    expect(blob.size).toBeGreaterThan(1000);

    const ab = await blob.arrayBuffer();
    const wb = XLSX.read(ab, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });

    const headerRow = data[0] as string[];
    expect(headerRow).toContain('Sl No');
    expect(headerRow).toContain('Employee ID');
    expect(headerRow).toContain('Employee Name');
    expect(headerRow).toContain('Department');
    expect(headerRow).toContain('Designation');
    expect(headerRow).toContain('Day 01');
    expect(headerRow).toContain('Day 31');
    expect(headerRow).toContain('Present Days');
    expect(headerRow).toContain('Absent Days');
    expect(headerRow).toContain('Half Days');
    expect(headerRow).toContain('Paid Leave');
    expect(headerRow).toContain('Sick Leave');
    expect(headerRow).toContain('Casual Leave');
    expect(headerRow).toContain('Weekly Off');
    expect(headerRow).toContain('Holidays');
    expect(headerRow).toContain('Leave Without Pay');
    expect(headerRow).toContain('Total Payable Days');
  });
});
