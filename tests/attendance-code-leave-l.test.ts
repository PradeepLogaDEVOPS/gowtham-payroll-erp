import { describe, expect, it } from 'vitest';
import { ATTENDANCE_STATUSES, calculateMonthlyAttendance } from '@/lib/attendance/calculations';
import { ATTENDANCE_CODE_ENUM, dailyAttendanceSchema } from '@/lib/validations/attendance';
import {
  STANDARD_ERP_ATTENDANCE_CODES,
  normalizeMatrixStatusCode,
  resolveAttendanceStatusCode,
} from '@/lib/excel/attendanceImport';
import { exportEmployeeDetailedGridExcel } from '@/lib/excel/attendanceExport';
import { calculateCentralizedPayroll } from '@/lib/payroll/calculationService';
import type { DailyAttendanceRecord, Employee } from '@/lib/types/domain';

function makeYogeshRecord(date: string, status: DailyAttendanceRecord['status']): DailyAttendanceRecord {
  return {
    id: `rec_am002_${date}`,
    employeeId: 'emp_am002',
    employeeCode: 'AM002',
    employeeName: 'YOGESH RAO',
    companyId: 'comp_1796532811069_5qts1',
    companyName: 'Ammega Poonamalae',
    department: 'Operations',
    designation: 'Staff',
    date,
    status,
    workingHours: 0,
    otHours: 0,
    createdAt: '2026-10-31T00:00:00.000Z',
    createdBy: 'test',
    updatedAt: '2026-10-31T00:00:00.000Z',
    updatedBy: 'test',
  };
}

describe('Attendance code L (Leave / General Leave)', () => {
  it('registers L as General Leave in ATTENDANCE_STATUSES, Zod schema, and Excel import codes', () => {
    expect(ATTENDANCE_STATUSES.L).toMatchObject({
      code: 'L',
      label: 'General Leave',
      shortLabel: 'L',
      payableMultiplier: 0.0,
      workingDayMultiplier: 0.0,
      isLeave: true,
    });
    expect(ATTENDANCE_CODE_ENUM).toContain('L');
    expect(STANDARD_ERP_ATTENDANCE_CODES.has('L')).toBe(true);
  });

  it('accepts and maps imported L values to Leave without converting to CL, SL, PL, or LWP', () => {
    expect(resolveAttendanceStatusCode('L')).toEqual({
      code: 'L',
      originalCode: 'L',
      isCustomMapped: false,
    });
    expect(normalizeMatrixStatusCode('L')).toBe('L');
    expect(normalizeMatrixStatusCode('Leave')).toBe('L');
    expect(normalizeMatrixStatusCode('General Leave')).toBe('L');

    // Existing leave codes remain distinct
    expect(normalizeMatrixStatusCode('CL')).toBe('CL');
    expect(normalizeMatrixStatusCode('SL')).toBe('SL');
    expect(normalizeMatrixStatusCode('PL')).toBe('PL');
    expect(normalizeMatrixStatusCode('LWP')).toBe('LWP');

    // New codes CHD, NH, FH map cleanly; unknown codes are never silently converted
    expect(resolveAttendanceStatusCode('CHD').code).toBe('CHD');
    expect(resolveAttendanceStatusCode('NH').code).toBe('NH');
    expect(resolveAttendanceStatusCode('FH').code).toBe('FH');
    expect(resolveAttendanceStatusCode('XYZ_UNKNOWN').code).toBeNull();
    expect(normalizeMatrixStatusCode('XYZ_UNKNOWN')).toBeNull();
  });

  it('exports separate columns including P, CO, CL, WO, A, HD, PH, NH, FH, CHD, Leaves, OT Hours, Present Days, Payable Days', async () => {
    const emp: Employee = {
      id: 'emp_1',
      slNo: 1,
      employeeCode: 'PPE001',
      employeeId: 'PPE001',
      name: 'Test Employee',
      currentClientId: 'comp_test',
      currentClientName: 'Test Company',
      status: 'active',
      dateOfJoining: '2025-01-01',
      createdAt: '2025-01-01T00:00:00.000Z',
      createdBy: 'test',
      updatedAt: '2025-01-01T00:00:00.000Z',
      updatedBy: 'test',
    } as Employee;
    const recs = [
      makeYogeshRecord('2026-10-01', 'P'),
      makeYogeshRecord('2026-10-02', 'CHD'),
      makeYogeshRecord('2026-10-03', 'NH'),
      makeYogeshRecord('2026-10-04', 'FH'),
      makeYogeshRecord('2026-10-05', 'L'),
    ];
    const monthly = calculateMonthlyAttendance([emp], recs, 2026, 10);
    const blob = await exportEmployeeDetailedGridExcel(monthly, 2026, 10);
    expect(blob.size).toBeGreaterThan(0);

    const XLSX = await import('xlsx');
    const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });
    const headers = rows[0] || [];
    for (const col of ['P', 'CO', 'CL', 'WO', 'A', 'HD', 'PH', 'NH', 'FH', 'CHD', 'Leaves', 'OT Hours', 'Present Days', 'Payable Days']) {
      expect(headers).toContain(col);
    }
  });

  it('imports AM002 – YOGESH RAO October 2026 entries (09, 20, 24 Oct) as L and keeps payroll treatment flagged for policy', () => {
    const yogesh: Employee = {
      id: 'emp_am002',
      slNo: 2,
      employeeCode: 'AM002',
      employeeId: 'AM002',
      name: 'YOGESH RAO',
      currentClientId: 'comp_1796532811069_5qts1',
      currentClientName: 'Ammega Poonamalae',
      status: 'active',
      dateOfJoining: '2025-01-01',
      createdAt: '2025-01-01T00:00:00.000Z',
      createdBy: 'test',
      updatedAt: '2025-01-01T00:00:00.000Z',
      updatedBy: 'test',
    } as Employee;

    const octDatesWithL = ['2026-10-09', '2026-10-20', '2026-10-24'];
    const importedRecords: DailyAttendanceRecord[] = octDatesWithL.map((date) => {
      const resolved = resolveAttendanceStatusCode('L');
      expect(resolved.code).toBe('L');
      const rec = makeYogeshRecord(date, resolved.code!);
      expect(() => dailyAttendanceSchema.parse(rec)).not.toThrow();
      return rec;
    });

    const summary = calculateMonthlyAttendance([yogesh], importedRecords, 2026, 10);
    expect(summary).toHaveLength(1);
    const row = summary[0];

    expect(row.generalLeaves).toBe(3);
    expect(row.leaveDays).toBe(3);
    expect(row.casualLeave).toBe(0);
    expect(row.paidLeave).toBe(0);
    expect(row.sickLeave).toBe(0);
    expect(row.leaveWithoutPay).toBe(0);
    // Does not assume L is paid or present
    expect(row.presentDays).toBe(0);
    expect(row.totalPayableDays).toBe(0);
    expect(row.dailyStatuses['2026-10-09']).toBe('L');
    expect(row.dailyStatuses['2026-10-20']).toBe('L');
    expect(row.dailyStatuses['2026-10-24']).toBe('L');

    // Ammega (CC-003) configures L as Unpaid Leave (0 payable days, no unconfigured warning)
    const ammegaPayroll = calculateCentralizedPayroll({
      companyId: 'comp_1796532811069_5qts1',
      employeeId: 'emp_am002',
      period: '2026-10',
      structure: null,
      attendance: {
        dailyRecords: importedRecords,
      },
    });
    expect(
      ammegaPayroll.warnings.some((w) => w.includes('General Leave (L) recorded'))
    ).toBe(false);
    expect(ammegaPayroll.calculationBase.paidDays).toBe(0);

    // Other companies without L policy configuration still flag General Leave (L)
    const unconfiguredPayroll = calculateCentralizedPayroll({
      companyId: 'comp_unconfigured_other',
      employeeId: 'emp_am002',
      period: '2026-10',
      structure: null,
      attendance: {
        dailyRecords: importedRecords,
      },
    });
    expect(
      unconfiguredPayroll.warnings.some((w) =>
        w.includes('General Leave (L) recorded for 3 day(s)')
      )
    ).toBe(true);
    expect(unconfiguredPayroll.calculationBase.paidDays).toBe(0);
  });
});
