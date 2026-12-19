import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as XLSX from 'xlsx';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { runMigrations } from '../lib/db/migrationRunner';
import { AttendanceRepository } from '../lib/db/repositories/attendanceRepository';
import { EarningsEngine } from '../lib/salary/earningsEngine';
import { FormulaExecutionEngine } from '../lib/salary/formulaExecutionEngine';
import { parseAttendanceImportFile } from '../lib/excel/attendanceImport';
import {
  calculateMonthlyAttendance,
  calculateTotalWorkingDays,
  calculatePayableDays,
} from '../lib/attendance/calculations';
import { calculateMonthCalendarMetrics } from '../lib/attendance/workCalendarHelper';
import type { Employee, DailyAttendanceRecord, AttendanceCode } from '../lib/types/domain';

function buildMatrixWorkbookBuffer(params: {
  title: string;
  daysInMonth: number;
  rows: Array<{
    slNo: number;
    empId: string;
    name: string;
    statuses: AttendanceCode[];
    ot?: number | string;
  }>;
}): ArrayBuffer {
  const dayHeaders = Array.from({ length: params.daysInMonth }, (_, i) => i + 1);
  const aoa: any[][] = [
    [params.title],
    ['S.No', 'Emp ID', 'NAME', ...dayHeaders, 'Total OT Hrs'],
    ...params.rows.map((r) => [
      r.slNo,
      r.empId,
      r.name,
      ...r.statuses.slice(0, params.daysInMonth),
      r.ot ?? '',
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return buf;
}

describe('Monthly Employee Population, Attendance Working Days & OT Calculation', () => {
  const testDbFile = path.resolve(__dirname, 'test_monthly_population_ot.sqlite');
  let db: Client;
  let attRepo: AttendanceRepository;
  let earningsEngine: EarningsEngine;
  let formulaEngine: FormulaExecutionEngine;

  const clientA = 'comp_paharpur_test';
  const clientB = 'comp_ammega_test';
  const masterEmployeesA: Employee[] = [];
  const masterEmployeesB: Employee[] = [];

  beforeAll(async () => {
    if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
    db = createClient({ url: `file:${testDbFile}` });
    await runMigrations(db);
    try {
      await db.execute(`ALTER TABLE monthly_earnings_records ADD COLUMN is_other_allowance_overridden INTEGER DEFAULT 0`);
    } catch {}
    attRepo = new AttendanceRepository(db);
    earningsEngine = new EarningsEngine(db);
    formulaEngine = new FormulaExecutionEngine(db);

    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO client_companies (id, name, code, contact_person, phone, email, status, created_at, updated_at) VALUES (?, ?, ?, 'Admin', '9999999999', 'test@example.com', 'active', ?, ?)`,
      args: [clientA, 'Paharpur Test', 'PAH', now, now],
    });
    await db.execute({
      sql: `INSERT INTO client_companies (id, name, code, contact_person, phone, email, status, created_at, updated_at) VALUES (?, ?, ?, 'Admin', '9999999999', 'test2@example.com', 'active', ?, ?)`,
      args: [clientB, 'Ammega Test', 'AMM', now, now],
    });

    // Insert 156 Paharpur employees; last 10 marked 'relieved' in master after Sept
    for (let i = 1; i <= 156; i++) {
      const code = `PPE${String(i).padStart(3, '0')}`;
      const oldCode = `GE3P${String(100 + i).padStart(4, '0')}`;
      const id = `emp_a_${i}`;
      const status = i > 146 ? 'relieved' : 'active';

      await db.execute({
        sql: `INSERT INTO employees (id, employee_code, old_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, '2025-01-01', 'Operator', 'Ops', '9999999999', ?, ?, ?)`,
        args: [id, code, oldCode, clientA, `Paharpur Emp ${i}`, status, now, now],
      });

      await db.execute({
        sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, version, effective_from, is_active, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise, rate_per_day_paise, incentive_rate_per_hour_paise, created_at, updated_at)
              VALUES (?, ?, ?, 'monthly_fixed', 2100000, 2100000, 1, '2026-01-01', 1, 1500000, 300000, 200000, 100000, 0, 2100000, 70000, 10000, ?, ?)`,
        args: [`sal_a_${i}`, id, clientA, now, now],
      });

      masterEmployeesA.push({
        id,
        employeeCode: code,
        employeeId: code,
        oldCode,
        name: `Paharpur Emp ${i}`,
        gender: 'male',
        dateOfBirth: '1990-01-01',
        dateOfJoining: '2025-01-01',
        fatherName: '',
        designation: 'Operator',
        department: 'Ops',
        workLocation: 'Site A',
        mobile: '9999999999',
        status: status as any,
        currentClientId: clientA,
        currentClientName: 'Paharpur Test',
        createdAt: now,
        updatedAt: now,
      } as Employee);
    }

    // Insert 5 Ammega employees
    for (let i = 1; i <= 5; i++) {
      const code = `AME${String(i).padStart(3, '0')}`;
      const id = `emp_b_${i}`;
      await db.execute({
        sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, '2025-01-01', 'Operator', 'Ops', '9999999999', 'active', ?, ?)`,
        args: [id, code, clientB, `Ammega Emp ${i}`, now, now],
      });
      masterEmployeesB.push({
        id,
        employeeCode: code,
        employeeId: code,
        name: `Ammega Emp ${i}`,
        gender: 'male',
        dateOfBirth: '1990-01-01',
        dateOfJoining: '2025-01-01',
        fatherName: '',
        designation: 'Operator',
        department: 'Ops',
        workLocation: 'Site B',
        mobile: '9999999999',
        status: 'active',
        currentClientId: clientB,
        currentClientName: 'Ammega Test',
        createdAt: now,
        updatedAt: now,
      } as Employee);
    }
  });

  afterAll(async () => {
    try {
      db.close();
    } catch {}
    try {
      if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
    } catch {}
  });

  const makeMonthStatuses = (year: number, month: number, overrideAll?: AttendanceCode): AttendanceCode[] => {
    const days = new Date(year, month, 0).getDate();
    return Array.from({ length: days }, (_, idx) => {
      if (overrideAll) return overrideAll;
      const d = idx + 1;
      const dow = new Date(year, month - 1, d).getDay();
      if (dow === 0) return 'WO';
      if (d === 2) return 'PH';
      return 'P';
    });
  };

  it('1 & 9. September imports 156 employees and October import (146 employees) does not alter September', async () => {
    const sepStatuses = makeMonthStatuses(2026, 9);
    const sepBuf = buildMatrixWorkbookBuffer({
      title: 'ATTENDANCE DETAILS - SEPTEMBER 2026 PAHARPUR',
      daysInMonth: 30,
      rows: masterEmployeesA.map((e, idx) => ({
        slNo: idx + 1,
        empId: e.oldCode || e.employeeCode,
        name: e.name,
        statuses: sepStatuses,
        ot: idx === 0 ? 10 : 0,
      })),
    });

    const sepParse = await parseAttendanceImportFile(sepBuf, {
      existingEmployees: masterEmployeesA,
      existingRecords: [],
      selectedCompanyId: clientA,
      selectedCompanyName: 'Paharpur Test',
      selectedYear: 2026,
      selectedMonth: 9,
      allowInactive: true,
    });

    expect(sepParse.matchedEmployeesCount).toBe(156);
    expect(sepParse.invalidRows.length).toBe(0);
    expect(sepParse.reconciliation?.totalSourceOtHours).toBe(10);
    expect(sepParse.reconciliation?.totalMappedOtHours).toBe(10);
    expect(sepParse.reconciliation?.otReconciled).toBe(true);

    await attRepo.bulkUpsertDailyRecords(
      sepParse.validRows.map((r) => ({
        employeeId: r.matchedEmployeeId!,
        employeeCode: r.employeeCode,
        employeeName: r.employeeName,
        clientId: clientA,
        date: r.attendanceDate,
        status: r.status,
        workingHours: r.workingHours || 0,
        regularHours: r.regularHours || 0,
        otHours: r.otHours || 0,
        approvedOtHours: r.approvedOtHours || 0,
      }))
    );

    const sepLedgerBefore = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-09', clientId: clientA });
    expect(sepLedgerBefore.results.length).toBe(156);

    // Now import October with 146 employees (10 Sept employees absent; emp #146 is all 'A')
    const octStatusesNormal = makeMonthStatuses(2026, 10);
    const octStatusesAllAbsent = makeMonthStatuses(2026, 10, 'A');
    const octBuf = buildMatrixWorkbookBuffer({
      title: 'ATTENDANCE DETAILS - OCTOBER 2026 PAHARPUR',
      daysInMonth: 31,
      rows: masterEmployeesA.slice(0, 146).map((e, idx) => ({
        slNo: idx + 1,
        empId: e.oldCode || e.employeeCode,
        name: e.name,
        statuses: idx === 145 ? octStatusesAllAbsent : octStatusesNormal,
        ot: idx === 0 ? '12.5 hrs' : idx === 1 ? '02:30' : idx === 2 ? 10 : 0,
      })),
    });

    const octParse = await parseAttendanceImportFile(octBuf, {
      existingEmployees: masterEmployeesA,
      existingRecords: [],
      selectedCompanyId: clientA,
      selectedCompanyName: 'Paharpur Test',
      selectedYear: 2026,
      selectedMonth: 10,
      allowInactive: true,
    });

    expect(octParse.matchedEmployeesCount).toBe(146);
    expect(octParse.invalidRows.length).toBe(0);
    // 8. OT hours match source Excel totals (12.5 + 2.5 + 10 = 25)
    expect(octParse.reconciliation?.totalSourceOtHours).toBe(25);
    expect(octParse.reconciliation?.totalMappedOtHours).toBe(25);
    expect(octParse.reconciliation?.otReconciled).toBe(true);

    await attRepo.bulkUpsertDailyRecords(
      octParse.validRows.map((r) => ({
        employeeId: r.matchedEmployeeId!,
        employeeCode: r.employeeCode,
        employeeName: r.employeeName,
        clientId: clientA,
        date: r.attendanceDate,
        status: r.status,
        workingHours: r.workingHours || 0,
        regularHours: r.regularHours || 0,
        otHours: r.otHours || 0,
        approvedOtHours: r.approvedOtHours || 0,
      }))
    );

    // 9. September remains untouched (still 156 employees and 10 OT)
    const sepLedgerAfter = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-09', clientId: clientA });
    expect(sepLedgerAfter.results.length).toBe(156);
    expect(sepLedgerAfter.results.reduce((s, r) => s + r.otHours, 0)).toBe(10);
  }, 20000);

  it('2, 3 & 4. October payroll/earnings contains exactly 146 employees and all-A employee has 0 payable days & 0 earned pay', async () => {
    await formulaEngine.executePeriodFormulas({ month: '2026-10', clientId: clientA });
    const octLedger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-10', clientId: clientA });

    expect(octLedger.results.length).toBe(146);

    const allAbsentRow = octLedger.results.find((r) => r.employeeCode === 'PPE146');
    expect(allAbsentRow).toBeDefined();
    expect(allAbsentRow?.absentDays).toBe(31);
    expect(allAbsentRow?.payableDays).toBe(0);
    expect(allAbsentRow?.workingDays).toBe(0);
    expect(allAbsentRow?.earnedBasic).toBe(0);
    expect(allAbsentRow?.earnedHra).toBe(0);
    expect(allAbsentRow?.totalEarnings).toBe(0);

    // OT totals in October ledger match 25h
    const totalOtInLedger = Math.round(octLedger.results.reduce((s, r) => s + r.otHours, 0) * 100) / 100;
    expect(totalOtInLedger).toBe(25);
  }, 20000);

  it('5. Duplicate employee IDs are detected and flagged', async () => {
    const statuses = makeMonthStatuses(2026, 10);
    const dupBuf = buildMatrixWorkbookBuffer({
      title: 'OCTOBER 2026',
      daysInMonth: 31,
      rows: [
        { slNo: 1, empId: 'PPE001', name: 'Paharpur Emp 1', statuses },
        { slNo: 2, empId: 'PPE001', name: 'Paharpur Emp 1', statuses },
      ],
    });
    const res = await parseAttendanceImportFile(dupBuf, {
      existingEmployees: masterEmployeesA,
      existingRecords: [],
      selectedCompanyId: clientA,
      selectedYear: 2026,
      selectedMonth: 10,
    });
    expect(res.reconciliation?.duplicateIdsInFileCount).toBe(1);
    expect(res.invalidRows.length).toBeGreaterThan(0);
  });

  it('6. Unknown attendance codes are flagged', async () => {
    const statuses = makeMonthStatuses(2026, 10);
    statuses[5] = 'XYZ' as AttendanceCode;
    const badCodeBuf = buildMatrixWorkbookBuffer({
      title: 'OCTOBER 2026',
      daysInMonth: 31,
      rows: [{ slNo: 1, empId: 'PPE001', name: 'Paharpur Emp 1', statuses }],
    });
    const res = await parseAttendanceImportFile(badCodeBuf, {
      existingEmployees: masterEmployeesA,
      existingRecords: [],
      selectedCompanyId: clientA,
      selectedYear: 2026,
      selectedMonth: 10,
    });
    expect(res.unknownCodes).toContain('XYZ');
    expect(res.reconciliation?.invalidAttendanceCodesCount).toBe(1);
    expect(res.invalidRows.length).toBeGreaterThan(0);
  });

  it('7. Weekly offs and holidays are calculated correctly without double counting', () => {
    const cal = calculateMonthCalendarMetrics('2026-10', { weeklyOffWeekdays: [0], holidayDates: ['2026-10-02'] });
    // Oct 2026 has 4 Sundays (4, 11, 18, 25) and 1 holiday (Oct 2)
    expect(cal.totalCalendarDays).toBe(31);
    expect(cal.weeklyOffDays).toBe(4);
    expect(cal.holidayDays).toBe(1);
    expect(cal.scheduledWorkingDays).toBe(26);

    // P=25, PH=1, HD=2, WO=4, A=0 => Actual WD = 25 + 1 + 1 = 27; Payable = 27 (WO=0)
    const wd = calculateTotalWorkingDays({ presentDays: 25, publicHolidays: 1, halfDays: 2, weeklyOff: 4 });
    const pay = calculatePayableDays({ presentDays: 25, publicHolidays: 1, halfDays: 2, weeklyOff: 4 });
    expect(wd).toBe(27);
    expect(pay).toBe(27);
  });

  it('10. Two different companies cannot share attendance records accidentally', async () => {
    const statuses = makeMonthStatuses(2026, 10);
    const crossCompanyBuf = buildMatrixWorkbookBuffer({
      title: 'OCTOBER 2026',
      daysInMonth: 31,
      rows: [{ slNo: 1, empId: 'AME001', name: 'Ammega Emp 1', statuses }],
    });

    const res = await parseAttendanceImportFile(crossCompanyBuf, {
      existingEmployees: [...masterEmployeesA, ...masterEmployeesB],
      existingRecords: [],
      selectedCompanyId: clientA,
      selectedCompanyName: 'Paharpur Test',
      selectedYear: 2026,
      selectedMonth: 10,
    });

    expect(res.matchedEmployeesCount).toBe(0);
    expect(res.unmatchedEmployeesCount).toBe(1);
    expect(res.invalidRows.length).toBeGreaterThan(0);
  });

  it('11. Re-importing the same file does not duplicate attendance or OT', async () => {
    const statuses = makeMonthStatuses(2026, 10);
    const buf = buildMatrixWorkbookBuffer({
      title: 'OCTOBER 2026',
      daysInMonth: 31,
      rows: [{ slNo: 1, empId: 'PPE001', name: 'Paharpur Emp 1', statuses, ot: 12.5 }],
    });

    const parse1 = await parseAttendanceImportFile(buf, {
      existingEmployees: masterEmployeesA,
      existingRecords: [],
      selectedCompanyId: clientA,
      selectedYear: 2026,
      selectedMonth: 10,
    });

    const recordsToSave = parse1.validRows.map((r) => ({
      employeeId: r.matchedEmployeeId!,
      employeeCode: r.employeeCode,
      employeeName: r.employeeName,
      clientId: clientA,
      date: r.attendanceDate,
      status: r.status,
      workingHours: r.workingHours || 0,
      regularHours: r.regularHours || 0,
      otHours: r.otHours || 0,
      approvedOtHours: r.approvedOtHours || 0,
    }));

    // Upsert twice (re-import)
    await attRepo.bulkUpsertDailyRecords(recordsToSave);
    await attRepo.bulkUpsertDailyRecords(recordsToSave);

    const check = await db.execute({
      sql: `SELECT COUNT(*) as cnt, SUM(ot_hours) as ot_sum FROM daily_attendance WHERE employee_id = 'emp_a_1' AND date LIKE '2026-10%'`,
      args: [],
    });
    expect(Number(check.rows[0].cnt)).toBe(31);
    expect(Math.round(Number(check.rows[0].ot_sum) * 100) / 100).toBe(12.5);
  });
});
