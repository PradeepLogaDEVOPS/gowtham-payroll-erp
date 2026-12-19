import { describe, it, expect } from 'vitest';
import {
  getEmployeeMonthEligibility,
  checkEmployeeEligibility,
  calculateMonthlyAttendance,
  calculateMonthlyAttendanceOverview,
  calculatePayableDays,
} from '../lib/attendance/calculations';
import type { Employee, DailyAttendanceRecord } from '../lib/types/domain';

const makeEmp = (overrides: Partial<Employee>): Employee =>
  ({
    id: 'e1',
    employeeCode: 'PPE001',
    employeeId: 'PPE001',
    name: 'Employee One',
    gender: 'male',
    dateOfBirth: '1990-01-01',
    dateOfJoining: '2025-01-01',
    fatherName: '',
    designation: 'Helper',
    department: 'Ops',
    workLocation: 'Main',
    mobile: '9999999999',
    status: 'active',
    currentClientId: 'c1',
    currentClientName: 'Client A',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    ...overrides,
  }) as Employee;

describe('Month-Wise Employee Eligibility, Attendance & Payroll Integration', () => {
  it('excludes future joiners and past leavers, while preserving historical eligibility for resigned employees', () => {
    const preJoiner = makeEmp({ id: 'e_future', dateOfJoining: '2026-11-10', status: 'active' });
    const midResigned = makeEmp({
      id: 'e_resigned_oct',
      dateOfJoining: '2025-01-01',
      relievingDate: '2026-10-15',
      status: 'resigned',
    });
    const prevLeft = makeEmp({
      id: 'e_left_sep',
      dateOfJoining: '2025-01-01',
      relievingDate: '2026-09-25',
      status: 'relieved',
    });

    // October 2026
    expect(getEmployeeMonthEligibility(preJoiner, 2026, 10).isEligible).toBe(false);
    expect(getEmployeeMonthEligibility(midResigned, 2026, 10)).toMatchObject({
      isEligible: true,
      exitedInMonth: true,
      effectiveStartDate: '2026-10-01',
      effectiveEndDate: '2026-10-15',
      eligibleCalendarDays: 15,
    });
    expect(getEmployeeMonthEligibility(prevLeft, 2026, 10).isEligible).toBe(false);

    // November 2026
    expect(getEmployeeMonthEligibility(preJoiner, 2026, 11)).toMatchObject({
      isEligible: true,
      joinedInMonth: true,
      effectiveStartDate: '2026-11-10',
      effectiveEndDate: '2026-11-30',
      eligibleCalendarDays: 21,
    });
    expect(getEmployeeMonthEligibility(midResigned, 2026, 11).isEligible).toBe(false);

    // Date-level check respects joining & relieving dates
    expect(checkEmployeeEligibility(preJoiner, '2026-11-09').isEligible).toBe(false);
    expect(checkEmployeeEligibility(preJoiner, '2026-11-10').isEligible).toBe(true);
    expect(checkEmployeeEligibility(midResigned, '2026-10-15').isEligible).toBe(true);
    expect(checkEmployeeEligibility(midResigned, '2026-10-16').isEligible).toBe(false);
  });

  it('includes only employees present in the selected month attendance records (even if marked A) and computes payable days', () => {
    const employees: Employee[] = [
      makeEmp({ id: 'e1', employeeCode: 'PPE001', employeeId: 'PPE001' }),
      makeEmp({ id: 'e2', employeeCode: 'PPE002', employeeId: 'PPE002' }),
      makeEmp({ id: 'e3', employeeCode: 'PPE003', employeeId: 'PPE003' }), // Not in Oct sheet!
    ];

    const records: DailyAttendanceRecord[] = [
      { id: 'a1', employeeId: 'e1', employeeCode: 'PPE001', employeeName: 'E1', companyId: 'c1', companyName: 'C1', department: 'Ops', designation: 'H', date: '2026-10-01', status: 'P', workingHours: 10, otHours: 2, createdAt: '', updatedAt: '', createdBy: '', updatedBy: '' },
      { id: 'a2', employeeId: 'e1', employeeCode: 'PPE001', employeeName: 'E1', companyId: 'c1', companyName: 'C1', department: 'Ops', designation: 'H', date: '2026-10-02', status: 'PH', workingHours: 0, otHours: 0, createdAt: '', updatedAt: '', createdBy: '', updatedBy: '' },
      { id: 'a3', employeeId: 'e1', employeeCode: 'PPE001', employeeName: 'E1', companyId: 'c1', companyName: 'C1', department: 'Ops', designation: 'H', date: '2026-10-03', status: 'HD', workingHours: 4, otHours: 0, createdAt: '', updatedAt: '', createdBy: '', updatedBy: '' },
      { id: 'a4', employeeId: 'e1', employeeCode: 'PPE001', employeeName: 'E1', companyId: 'c1', companyName: 'C1', department: 'Ops', designation: 'H', date: '2026-10-04', status: 'WO', workingHours: 0, otHours: 0, createdAt: '', updatedAt: '', createdBy: '', updatedBy: '' },
      { id: 'a5', employeeId: 'e1', employeeCode: 'PPE001', employeeName: 'E1', companyId: 'c1', companyName: 'C1', department: 'Ops', designation: 'H', date: '2026-10-05', status: 'A', workingHours: 0, otHours: 0, createdAt: '', updatedAt: '', createdBy: '', updatedBy: '' },
      // e2 appears in October sheet with all days marked A (0 payable days, still included)
      { id: 'a6', employeeId: 'e2', employeeCode: 'PPE002', employeeName: 'E2', companyId: 'c1', companyName: 'C1', department: 'Ops', designation: 'H', date: '2026-10-01', status: 'A', workingHours: 0, otHours: 0, createdAt: '', updatedAt: '', createdBy: '', updatedBy: '' },
    ];

    // Payable Days: P(1) + PH(1) + HD(0.5) = 2.5 (WO & A excluded)
    expect(calculatePayableDays({ presentDays: 1, publicHolidays: 1, halfDays: 1 })).toBe(2.5);

    const monthlyOct = calculateMonthlyAttendance(employees, records, 2026, 10);
    // Only e1 and e2 appeared in October attendance (e3 absent from sheet is excluded!)
    expect(monthlyOct.map((m) => m.employeeId)).toEqual(['e1', 'e2']);

    const overview = calculateMonthlyAttendanceOverview(monthlyOct, 2026, 10, 'c1');
    expect(overview.totalEligibleEmployees).toBe(2);
    expect(overview.employeesWithAttendance).toBe(2);
    expect(overview.employeesWithZeroAttendance).toBe(0);
    expect(overview.totalPayableDays).toBe(2.5);
    expect(overview.totalOtHours).toBe(2);
  });
});
