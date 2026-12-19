import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as XLSX from 'xlsx';
import { createClient } from '@libsql/client';
import { initDatabase } from '@/lib/db/schema';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { parseAttendanceImportFile } from '@/lib/excel/attendanceImport';
import { calculateMonthlyAttendance, calculatePresentDays, calculatePayableDays } from '@/lib/attendance/calculations';
import { calculateCentralizedPayroll } from '@/lib/payroll/calculationService';
import { exportEmployeeDetailedGridExcel } from '@/lib/excel/attendanceExport';
import { ATTENDANCE_CODE_ENUM } from '@/lib/validations/attendance';
import type { DailyAttendanceRecord, Employee } from '@/lib/types/domain';

function buildAmmegaEmployees(): Employee[] {
  const base = {
    currentClientId: 'comp_1796532811069_5qts1',
    currentClientName: 'Ammega Poonamalae',
    status: 'active' as const,
    dateOfJoining: '2025-01-01',
    department: 'Operations',
    designation: 'Staff',
    createdAt: '2025-01-01T00:00:00.000Z',
    createdBy: 'verify',
    updatedAt: '2025-01-01T00:00:00.000Z',
    updatedBy: 'verify',
  };
  return [
    { ...base, id: 'emp_1796533736743_nwmvf_0', slNo: 1, employeeCode: 'AM001', employeeId: 'AM001', name: 'B. DEENA' },
    { ...base, id: 'emp_1796533736750_4yucp_1', slNo: 2, employeeCode: 'AM002', employeeId: 'AM002', name: 'YOGESH RAO' },
    { ...base, id: 'emp_1796533736751_qgt6c_2', slNo: 3, employeeCode: 'AM003', employeeId: 'AM003', name: 'M. SATHISH' },
    { ...base, id: 'emp_1796533736752_6amk5_3', slNo: 4, employeeCode: 'AM004', employeeId: 'AM004', name: 'ABEL SAM ISSAC' },
    { ...base, id: 'emp_1796533736753_n9f18_4', slNo: 5, employeeCode: 'AM005', employeeId: 'AM005', name: 'HEMANARAYANAN' },
  ] as Employee[];
}

function buildAmmegaOct2026WorkbookFile(): File {
  const dayHeaders = Array.from({ length: 31 }, (_, i) => String(i + 1));
  const headers = ['EMP ID', 'NAME', ...dayHeaders, 'Total W/D', 'Total OT Hrs'];

  const makeRow = (
    code: string,
    name: string,
    dayStatuses: Record<number, string>,
    excelWd: number,
    ot: number
  ) => {
    const days = Array.from({ length: 31 }, (_, i) => dayStatuses[i + 1] || '');
    return [code, name, ...days, excelWd, ot];
  };

  // AM001: P = 5, W/D = 5, OT = 8
  const am001Days: Record<number, string> = { 1: 'P', 2: 'P', 3: 'P', 4: 'P', 5: 'P' };
  // AM002: P = 25, CL = 1 (Oct 8), CHD = 1 (Oct 15), L = 3 (Oct 9, 20, 24), W/D = 26.5, OT = 4
  const am002Days: Record<number, string> = {};
  for (let d = 1; d <= 30; d++) {
    if (d === 8) am002Days[d] = 'CL';
    else if (d === 15) am002Days[d] = 'CHD';
    else if (d === 9 || d === 20 || d === 24) am002Days[d] = 'L';
    else am002Days[d] = 'P';
  }
  // AM003: P = 30, W/D = 30, OT = 0
  const am003Days: Record<number, string> = {};
  for (let d = 1; d <= 30; d++) am003Days[d] = 'P';
  // AM004: P = 30, W/D = 30, OT = 0
  const am004Days: Record<number, string> = {};
  for (let d = 1; d <= 30; d++) am004Days[d] = 'P';
  // AM005: P = 4, W/D = 4, OT = 0
  const am005Days: Record<number, string> = { 1: 'P', 2: 'P', 3: 'P', 4: 'P' };

  const aoa = [
    ['AMMEGA POONAMALLE - OCTOBER 2026 ATTENDANCE'],
    headers,
    makeRow('AM001', 'B. DEENA', am001Days, 5, 8),
    makeRow('AM002', 'YOGESH RAO', am002Days, 26.5, 4),
    makeRow('AM003', 'M. SATHISH', am003Days, 30, 0),
    makeRow('AM004', 'ABEL SAM ISSAC', am004Days, 30, 0),
    makeRow('AM005', 'HEMANARAYANAN', am005Days, 4, 0),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Oct 2026');
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new File([buf], 'ammega_poonamalle_oct_2026_fixture.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

describe('Ammega Poonamallee October 2026 – Read-Only Import & Calculation Verification', () => {
  it('parses, calculates, flags mismatches, and exports consistently without DB writes', async () => {
    const employees = buildAmmegaEmployees();
    const file = buildAmmegaOct2026WorkbookFile();

    const parsed = await parseAttendanceImportFile(file, {
      existingEmployees: employees,
      existingRecords: [],
      selectedCompanyId: 'comp_1796532811069_5qts1',
      selectedCompanyName: 'Ammega Poonamalae',
      selectedYear: 2026,
      selectedMonth: 10,
      selectedMonthYear: '2026-10',
    });

    // Print full verification report for inspection
    console.log('=== IMPORT INVALID ROWS ===', parsed.invalidRows);
    console.log('=== RECONCILIATION ===', parsed.reconciliation);

    expect(parsed.invalidRows).toHaveLength(0);
    expect(parsed.reconciliation?.invalidAttendanceCodesCount).toBe(0);
    expect(parsed.reconciliation?.attendanceCodeTotals).toEqual({
      P: 94,
      CL: 1,
      CHD: 1,
      L: 3,
    });
    expect(parsed.reconciliation?.totalSourceOtHours).toBe(12);
    expect(parsed.reconciliation?.totalMappedOtHours).toBe(12);
    expect(parsed.reconciliation?.otReconciled).toBe(true);
    expect(parsed.reconciliation?.totalPresentDays).toBe(94.5);
    expect(parsed.reconciliation?.totalActualWorkingDays).toBe(95.5);
    expect(parsed.reconciliation?.totalPayableDays).toBe(95.5);
    expect(
      parsed.reconciliation?.otWarnings.some((w) =>
        w.includes("W/D vs Present Days discrepancy for 'AM002'") && w.includes('26.5') && w.includes('25.5')
      )
    ).toBe(true);
    expect(
      parsed.reconciliation?.otWarnings.some((w) =>
        w.includes('General Leave (L) recorded')
      )
    ).toBe(false);

    // Build DailyAttendanceRecord[] from parsed.validRows
    const dailyRecords: DailyAttendanceRecord[] = parsed.validRows.map((r, i) => ({
      id: `tmp_${i}`,
      employeeId: r.matchedEmployeeId || r.employeeCode || '',
      employeeCode: r.matchedEmployeeCode || r.employeeCode,
      employeeName: r.employeeName,
      companyId: 'comp_1796532811069_5qts1',
      companyName: r.companyName || 'Ammega Poonamalae',
      department: 'Operations',
      designation: 'Staff',
      date: r.attendanceDate,
      status: r.status,
      workingHours: r.workingHours || 0,
      otHours: r.otHours,
      createdAt: '2026-10-31T00:00:00.000Z',
      createdBy: 'verify',
      updatedAt: '2026-10-31T00:00:00.000Z',
      updatedBy: 'verify',
    }));

    const monthly = calculateMonthlyAttendance(employees, dailyRecords, 2026, 10);
    const excelWdByCode: Record<string, number> = {
      AM001: 5,
      AM002: 26.5,
      AM003: 30,
      AM004: 30,
      AM005: 4,
    };

    const empReport = monthly.map((m) => {
      const payroll = calculateCentralizedPayroll({
        companyId: 'comp_1796532811069_5qts1',
        employeeId: m.employeeId,
        period: '2026-10',
        structure: null,
        attendance: {
          dailyRecords: dailyRecords.filter((d) => d.employeeId === m.employeeId),
        },
      });
      const excelWd = excelWdByCode[m.employeeCode];
      const diffFromExcelWd = Math.round((excelWd - m.presentDays) * 10) / 10;
      return {
        employeeCode: m.employeeCode,
        employeeName: m.employeeName,
        P: m.purePresentDays,
        CL: m.casualLeave,
        CHD: m.compensatoryHolidays,
        L: m.generalLeaves,
        excelWD: excelWd,
        presentDays: m.presentDays,
        payableDays: m.totalPayableDays,
        payrollPaidDays: payroll.calculationBase.paidDays,
        otHours: m.otHours,
        excelWdVsPresentDiff: diffFromExcelWd,
        payrollWarnings: payroll.warnings,
      };
    });

    console.log('=== EMPLOYEE-WISE REPORT ===', JSON.stringify(empReport, null, 2));

    // Verify expected Present Days
    const byCode = Object.fromEntries(empReport.map((r) => [r.employeeCode, r]));
    expect(byCode.AM001.presentDays).toBe(5);
    expect(byCode.AM002.presentDays).toBe(25.5);
    expect(byCode.AM003.presentDays).toBe(30);
    expect(byCode.AM004.presentDays).toBe(30);
    expect(byCode.AM005.presentDays).toBe(4);

    const totalPresent = empReport.reduce((s, r) => s + r.presentDays, 0);
    const totalOt = empReport.reduce((s, r) => s + r.otHours, 0);
    expect(totalPresent).toBe(94.5);
    expect(totalOt).toBe(12);

    // AM002 1-day difference between Excel W/D (26.5) and Present Days (25.5); L=3 is configured Unpaid (0 payable days)
    expect(byCode.AM002.excelWdVsPresentDiff).toBe(1);
    expect(byCode.AM002.CL).toBe(1);
    expect(byCode.AM002.L).toBe(3);
    expect(byCode.AM002.CHD).toBe(1);
    expect(byCode.AM002.payableDays).toBe(26.5);
    expect(byCode.AM002.payrollPaidDays).toBe(26.5);
    expect(
      byCode.AM002.payrollWarnings.some((w) => w.includes('General Leave (L) recorded'))
    ).toBe(false);

    // Verify Excel export consistency
    const exportBlob = await exportEmployeeDetailedGridExcel(monthly, 2026, 10);
    const exportWb = XLSX.read(await exportBlob.arrayBuffer(), { type: 'array' });
    const exportWs = exportWb.Sheets[exportWb.SheetNames[0]];
    const exportRows = XLSX.utils.sheet_to_json<any[]>(exportWs, { header: 1 });
    const headers = exportRows[0];
    const presentColIdx = headers.indexOf('Present Days');
    const payableColIdx = headers.indexOf('Payable Days');
    const otColIdx = headers.indexOf('OT Hours');
    expect(presentColIdx).toBeGreaterThan(-1);
    expect(payableColIdx).toBeGreaterThan(-1);
    expect(otColIdx).toBeGreaterThan(-1);
    const exportAm002 = exportRows.find((r) => r[1] === 'AM002');
    expect(exportAm002?.[presentColIdx]).toBe(25.5);
    expect(exportAm002?.[payableColIdx]).toBe(26.5);
    expect(exportAm002?.[otColIdx]).toBe(4);
  });

  it('persists and retrieves L and CHD through AttendanceRepository on an isolated scratch SQLite DB with identical totals', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ammega-att-verify-'));
    const dbPath = path.join(tmpDir, 'scratch.sqlite');
    const client = createClient({ url: `file:${dbPath.replace(/\\/g, '/')}` });

    try {
      await initDatabase(client);

      const now = '2026-10-31T00:00:00.000Z';
      await client.execute({
        sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
              VALUES (?, ?, ?, 'HR Manager', '9999999999', 'hr@ammega.test', 'active', ?, ?)`,
        args: ['comp_1796532811069_5qts1', 'CC-003', 'Ammega Poonamalae', now, now],
      });

      const employees = buildAmmegaEmployees();
      for (const emp of employees) {
        await client.execute({
          sql: `INSERT INTO employees (id, employee_code, name, current_client_id, designation, department, mobile, status, date_of_joining, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'Staff', 'Operations', '9999999999', 'active', '2025-01-01', ?, ?)`,
          args: [emp.id, emp.employeeCode, emp.name, emp.currentClientId, now, now],
        });
      }

      const file = buildAmmegaOct2026WorkbookFile();
      const parsed = await parseAttendanceImportFile(file, {
        existingEmployees: employees,
        existingRecords: [],
        selectedCompanyId: 'comp_1796532811069_5qts1',
        selectedCompanyName: 'Ammega Poonamalae',
        selectedYear: 2026,
        selectedMonth: 10,
        selectedMonthYear: '2026-10',
      });

      const allowedStatuses = new Set<string>(ATTENDANCE_CODE_ENUM);
      const acceptedRows = parsed.validRows.filter((r) => allowedStatuses.has(r.status));
      const rejectedRows = parsed.validRows.filter((r) => !allowedStatuses.has(r.status));
      expect(rejectedRows).toHaveLength(0);
      expect(acceptedRows).toHaveLength(99);
      expect(acceptedRows.filter((r) => r.status === 'L')).toHaveLength(3);
      expect(acceptedRows.filter((r) => r.status === 'CHD')).toHaveLength(1);
      expect(acceptedRows.filter((r) => r.status === 'FH')).toHaveLength(0);
      expect(allowedStatuses.has('FH')).toBe(true);

      const repo = new AttendanceRepository(client);
      const saved = await repo.bulkUpsertDailyRecords(
        acceptedRows.map((r) => ({
          employeeId: r.matchedEmployeeId!,
          clientId: 'comp_1796532811069_5qts1',
          date: r.attendanceDate,
          status: r.status,
          workingHours: r.workingHours || 0,
          otHours: r.otHours,
          approvedOtHours: r.otHours,
        }))
      );
      expect(saved.processed).toBe(99);

      const repoSummary = await repo.getComprehensiveMonthlySummary({
        month: '2026-10',
        clientId: 'comp_1796532811069_5qts1',
      });
      const totalPresent = repoSummary.reduce((s, r) => s + r.presentDays, 0);
      const totalPayable = repoSummary.reduce((s, r) => s + r.totalPayableDays, 0);
      const totalOt = repoSummary.reduce((s, r) => s + r.totalOvertimeHours, 0);

      expect(totalPresent).toBe(94.5);
      expect(totalPayable).toBe(95.5);
      expect(totalOt).toBe(12);

      const am002 = repoSummary.find((r) => r.employeeCode === 'AM002');
      expect(am002?.purePresentDays).toBe(25);
      expect(am002?.casualLeave).toBe(1);
      expect(am002?.compensatoryHolidays).toBe(1);
      expect(am002?.generalLeaves).toBe(3);
      expect(am002?.presentDays).toBe(25.5);
      expect(am002?.totalPayableDays).toBe(26.5);
      expect(am002?.totalOvertimeHours).toBe(4);
    } finally {
      try { client.close(); } catch {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  });
});
