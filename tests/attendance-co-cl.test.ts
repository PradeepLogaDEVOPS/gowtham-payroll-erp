import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  ATTENDANCE_STATUSES,
  calculateDailyAttendanceSummary,
  calculateMonthlyAttendance,
  calculatePayableDays,
  calculateTotalWorkingDays,
} from '@/lib/attendance/calculations';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { calculateCentralizedPayroll } from '@/lib/payroll/calculationService';
import type { DailyAttendanceRecord, Employee, SalaryStructureRecord } from '@/lib/types/domain';

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));

function makeEmployee(id: string, code: string, clientId: string): Employee {
  return {
    id,
    employeeCode: code,
    name: `Employee ${code}`,
    currentClientId: clientId,
    status: 'active',
    dateOfJoining: '2025-01-01',
    designation: 'Technician',
    department: 'Operations',
    mobile: '9999999999',
    createdAt: null,
    updatedAt: null,
  } as unknown as Employee;
}

function makeDailyRecord(
  employeeId: string,
  clientId: string,
  date: string,
  status: DailyAttendanceRecord['status']
): DailyAttendanceRecord {
  return {
    id: `da_${employeeId}_${date}`,
    employeeId,
    clientId,
    date,
    status,
    inTime: status === 'P' ? '09:00' : '',
    outTime: status === 'P' ? '18:00' : '',
    isNextDay: false,
    workingHours: status === 'P' ? 8 : status === 'HD' ? 4 : 0,
    otHours: 0,
    remarks: '',
    createdAt: null,
    updatedAt: null,
  } as unknown as DailyAttendanceRecord;
}

describe('CO & CL Attendance Statuses, Present Days, Payable Days & Ammega Preservation', () => {
  const tempDbPath =
    process.env.PAYROLL_DB_PATH ||
    path.join(os.tmpdir(), `attendance_co_cl_${Date.now()}.sqlite`);

  beforeAll(async () => {
    process.env.PAYROLL_DB_PATH = tempDbPath;
    const db = getDatabaseClient();
    await runMigrations(db);
    const now = '2026-10-01T10:00:00.000Z';

    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES ('c_test', 'TST', 'Test Co', 'Raj', '9999999991', 't@example.invalid', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, name, date_of_joining, designation, department, mobile, current_client_id, status, created_at, updated_at)
            VALUES ('emp_co', 'TST001', 'Emp CO', '2025-01-01', 'Staff', 'Ops', '9000000001', 'c_test', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, name, date_of_joining, designation, department, mobile, current_client_id, status, created_at, updated_at)
            VALUES ('emp_cl', 'TST002', 'Emp CL', '2025-01-01', 'Staff', 'Ops', '9000000002', 'c_test', 'active', ?, ?)`,
      args: [now, now],
    });
  });

  afterAll(() => {
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(tempDbPath + suffix)) {
        try {
          fs.unlinkSync(tempDbPath + suffix);
        } catch {
          // ignore
        }
      }
    }
  });

  it('configures CO and CL as paid working days with distinct metadata', () => {
    expect(ATTENDANCE_STATUSES.CO.label).toBe('Compensatory Off');
    expect(ATTENDANCE_STATUSES.CO.payableMultiplier).toBe(1.0);
    expect(ATTENDANCE_STATUSES.CO.workingDayMultiplier).toBe(1.0);

    expect(ATTENDANCE_STATUSES.CL.label).toBe('Casual Leave');
    expect(ATTENDANCE_STATUSES.CL.payableMultiplier).toBe(1.0);
    expect(ATTENDANCE_STATUSES.CL.workingDayMultiplier).toBe(1.0);
  });

  it('calculates Present Days (P + CO + CL + 0.5*HD) and Payable Days (P + CO + CL + PH + 0.5*HD) while preserving separate CO/CL counts', () => {
    const clientId = 'comp_test';
    const emp = makeEmployee('e1', 'EMP001', clientId);

    // 30 days in 2026-09:
    // 18 P, 2 CO, 2 CL, 2 HD (=1.0 present/payable), 2 PH, 2 WO, 1 A, 1 LWP = 30 days
    const statuses: DailyAttendanceRecord['status'][] = [
      ...Array(18).fill('P'),
      ...Array(2).fill('CO'),
      ...Array(2).fill('CL'),
      ...Array(2).fill('HD'),
      ...Array(2).fill('PH'),
      ...Array(2).fill('WO'),
      'A',
      'LWP',
    ];
    const records = statuses.map((st, idx) =>
      makeDailyRecord('e1', clientId, `2026-09-${String(idx + 1).padStart(2, '0')}`, st)
    );

    const summaries = calculateMonthlyAttendance([emp], records, 2026, 9);
    expect(summaries).toHaveLength(1);
    const s = summaries[0];

    expect(s.compensatoryOffs).toBe(2);
    expect(s.casualLeave).toBe(2);
    expect(s.halfDays).toBe(2);
    expect(s.publicHolidays).toBe(2);
    expect(s.weeklyOff).toBe(2);
    expect(s.absentDays).toBe(1);
    expect(s.leaveWithoutPay).toBe(1);

    // Present Days: 18 (P) + 2 (CO) + 2 (CL) + 1 (2*0.5 HD) = 23
    expect(s.presentDays).toBe(23);
    // Payable Days: 18 (P) + 2 (CO) + 2 (CL) + 2 (PH) + 1 (2*0.5 HD) = 25 (WO, A, LWP excluded)
    expect(s.totalPayableDays).toBe(25);
    expect(s.totalWorkingDays).toBe(25);
  });

  it('counts CO and CL in daily attendance summary Present while keeping separate CO and CL counts', () => {
    const clientId = 'comp_test';
    const emps = [
      makeEmployee('e1', 'E1', clientId),
      makeEmployee('e2', 'E2', clientId),
      makeEmployee('e3', 'E3', clientId),
      makeEmployee('e4', 'E4', clientId),
      makeEmployee('e5', 'E5', clientId),
    ];
    const records = [
      makeDailyRecord('e1', clientId, '2026-09-15', 'P'),
      makeDailyRecord('e2', clientId, '2026-09-15', 'CO'),
      makeDailyRecord('e3', clientId, '2026-09-15', 'CL'),
      makeDailyRecord('e4', clientId, '2026-09-15', 'WO'),
      makeDailyRecord('e5', clientId, '2026-09-15', 'A'),
    ];

    const daily = calculateDailyAttendanceSummary(emps, records, '2026-09-15');
    expect(daily.present).toBe(3); // P + CO + CL
    expect(daily.compensatoryOff).toBe(1);
    expect(daily.casualLeave).toBe(1);
    expect(daily.weeklyOff).toBe(1); // WO only
    expect(daily.absent).toBe(1);
  });

  it('saves, edits, reloads CO and CL records in isolated SQLite DB and reflects Present=1, Payable=1 in summary and payroll calculation', async () => {
    const db = getDatabaseClient();
    const repo = new AttendanceRepository(db);

    // Save CO for emp_co and CL for emp_cl on 2026-10-05
    await repo.bulkUpsertDailyRecords([
      {
        employeeId: 'emp_co',
        clientId: 'c_test',
        date: '2026-10-05',
        status: 'CO',
        workingHours: 0,
        otHours: 0,
      },
      {
        employeeId: 'emp_cl',
        clientId: 'c_test',
        date: '2026-10-05',
        status: 'CL',
        workingHours: 0,
        otHours: 0,
      },
    ]);

    const coMonthlyList = await repo.getComprehensiveMonthlySummary({
      clientId: 'c_test',
      month: '2026-10',
      employeeId: 'emp_co',
    });
    expect(coMonthlyList).toHaveLength(1);
    expect(coMonthlyList[0].presentDays).toBe(1);
    expect(coMonthlyList[0].compensatoryOffs).toBe(1);
    expect(coMonthlyList[0].totalPayableDays).toBe(1);

    const clMonthlyList = await repo.getComprehensiveMonthlySummary({
      clientId: 'c_test',
      month: '2026-10',
      employeeId: 'emp_cl',
    });
    expect(clMonthlyList).toHaveLength(1);
    expect(clMonthlyList[0].presentDays).toBe(1);
    expect(clMonthlyList[0].casualLeave).toBe(1);
    expect(clMonthlyList[0].totalPayableDays).toBe(1);

    // Edit emp_cl on 2026-10-05 -> HD, and verify reload reflects 0.5 Present and 0.5 Payable
    await repo.bulkUpsertDailyRecords([
      {
        employeeId: 'emp_cl',
        clientId: 'c_test',
        date: '2026-10-05',
        status: 'HD',
        workingHours: 4,
        otHours: 0,
      },
    ]);
    const clEditedList = await repo.getComprehensiveMonthlySummary({
      clientId: 'c_test',
      month: '2026-10',
      employeeId: 'emp_cl',
    });
    expect(clEditedList[0].presentDays).toBe(0.5);
    expect(clEditedList[0].totalPayableDays).toBe(0.5);

    // Payroll calculation integration with mixed P, CO, CL, HD, PH, WO, A, LWP (no double counting)
    const emp = makeEmployee('emp_co', 'TST001', 'c_test');
    const salary = {
      id: 'ss_co',
      employeeId: 'emp_co',
      salaryType: 'monthly_fixed',
      baseRate: 26000,
      grossSalary: 26000,
      earnings: [
        {
          id: 'c1',
          code: 'BASIC',
          name: 'Basic',
          category: 'earning',
          calculationType: 'fixed',
          amount: 26000,
          percentage: 0,
          baseComponentCode: '',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ],
      deductions: [],
      employerContributions: [],
    } as unknown as SalaryStructureRecord;

    const mixedRecords = [
      makeDailyRecord('emp_co', 'c_test', '2026-10-01', 'P'),
      makeDailyRecord('emp_co', 'c_test', '2026-10-02', 'CO'),
      makeDailyRecord('emp_co', 'c_test', '2026-10-03', 'CL'),
      makeDailyRecord('emp_co', 'c_test', '2026-10-04', 'HD'),
      makeDailyRecord('emp_co', 'c_test', '2026-10-05', 'PH'),
      makeDailyRecord('emp_co', 'c_test', '2026-10-06', 'WO'),
      makeDailyRecord('emp_co', 'c_test', '2026-10-07', 'A'),
      makeDailyRecord('emp_co', 'c_test', '2026-10-08', 'LWP'),
    ];

    const payroll = calculateCentralizedPayroll({
      companyId: 'c_test',
      employeeId: 'emp_co',
      employee: emp,
      structure: salary,
      policy: {
        id: 'pol_test',
        companyId: 'c_test',
        companyName: 'Test Co',
        standardWorkDaysPerMonth: 26,
        payableDayFormula: 'standard_26',
        paidLeavePaid: true,
        sickLeavePaid: true,
        casualLeavePaid: true,
        weeklyOffPaid: false,
        holidayPaid: true,
        lwpDeducted: true,
        halfDayDeductionRatio: 0.5,
        otRateMultiplier: 1.0,
        otStandardHoursPerDay: 8,
      } as any,
      attendance: {
        totalDays: 31,
        dailyRecords: mixedRecords,
      },
      period: '2026-10',
    });

    // Actual Worked & Payable Days = 1 (P) + 1 (CO) + 1 (CL) + 0.5 (HD) + 1 (PH) = 4.5 (WO, A, LWP = 0)
    expect(payroll.calculationBase.actualWorkedDays).toBe(4.5);
    expect(payroll.calculationBase.paidDays).toBe(4.5);
  });

  it('preserves Ammega attendance calculation rules for holidays, weekly offs, half days, absences, and LWP', () => {
    const ammegaId = 'comp_1795688144189_0bm6w';
    const emp = makeEmployee('e_ame', 'AME001', ammegaId);

    const statuses: DailyAttendanceRecord['status'][] = [
      ...Array(20).fill('P'),
      ...Array(3).fill('PH'),
      ...Array(2).fill('HD'),
      ...Array(4).fill('WO'),
      'A',
    ];
    const records = statuses.map((st, idx) =>
      makeDailyRecord('e_ame', ammegaId, `2026-09-${String(idx + 1).padStart(2, '0')}`, st)
    );

    const [s] = calculateMonthlyAttendance([emp], records, 2026, 9);
    expect(s.presentDays).toBe(21); // 20 P + 2*0.5 HD
    expect(s.totalPayableDays).toBe(24); // 20 P + 3 PH + 1 HD
    expect(s.weeklyOff).toBe(4);
    expect(s.absentDays).toBe(1);

    expect(
      calculatePayableDays({
        presentDays: 20,
        compensatoryOffs: 1,
        casualLeaves: 1,
        publicHolidays: 2,
        halfDays: 2,
        weeklyOff: 4,
        absentDays: 1,
        leaveWithoutPay: 1,
      })
    ).toBe(25);
    expect(
      calculateTotalWorkingDays({
        presentDays: 20,
        compensatoryOffs: 1,
        casualLeaves: 1,
        publicHolidays: 2,
        halfDays: 2,
      })
    ).toBe(25);
  });
});
