import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const TEST_DB_PATH = path.join(os.tmpdir(), `conveyance_test_${Date.now()}.sqlite`);
process.env.PAYROLL_DB_PATH = TEST_DB_PATH;

const mockUser = {
  id: 'u_super_conv',
  email: 'admin@gowtham.local',
  role: 'superAdmin',
  assignedClientIds: [],
  isActive: true,
};

vi.mock('@/lib/auth/session', () => ({
  sessionService: {
    validateSession: vi.fn(async () => mockUser),
  },
}));
vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));

import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { POST as postSalary } from '@/app/api/v1/salary/route';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';
import { EarningsEngine, invalidateEarningsLedgerCache } from '@/lib/salary/earningsEngine';
import { recalculateRowEarnings, mergeLiveEarningsLedger } from '@/lib/salary/tabDRecalculator';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { processBulkSalaryMasterImport } from '@/lib/salary/bulkMasterService';
import { parseSalaryMasterExcel } from '@/lib/excel/salaryMasterExcel';

function makeJsonReq(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: { cookie: '__session=test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Conveyance Allowance Integration & Benchmarks', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await runMigrations(db);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
            VALUES (?, ?, 'hash', 'Admin', 'superAdmin', 1, ?, ?)`,
      args: ['u_super_conv', 'admin@gowtham.local', now, now],
    });

    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES ('comp_conv', 'CC-CONV', 'Ammega Test', 'Mgr', '9000000001', 'c@test.local', 'active', ?, ?)`,
      args: [now, now],
    });
  });

  afterAll(() => {
    try {
      getDatabaseClient()?.close();
    } catch {}
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(TEST_DB_PATH + suffix)) fs.unlinkSync(TEST_DB_PATH + suffix);
      } catch {}
    }
  });

  it('calculates Earned Conveyance = ROUND((Actual Conveyance / 30) * Paid Days, 0) for 30, 27, 5, 0 days and missing conveyance without double-counting', async () => {
    const db = getDatabaseClient();
    const now = new Date().toISOString();

    const cases = [
      { id: 'ec_30', code: 'CONV01', name: 'Emp 30 Days', actualConv: 1500, paidDays: 30, expectedConv: 1500 },
      { id: 'ec_27', code: 'CONV02', name: 'Emp 27 Days', actualConv: 1500, paidDays: 27, expectedConv: 1350 },
      { id: 'ec_05', code: 'CONV03', name: 'Emp 5 Days Decimal', actualConv: 1000, paidDays: 5, expectedConv: 167 },
      { id: 'ec_00', code: 'CONV04', name: 'Emp 0 Paid Days', actualConv: 1500, paidDays: 0, expectedConv: 0 },
      { id: 'ec_no', code: 'CONV05', name: 'Emp Missing Conv', actualConv: 0, paidDays: 27, expectedConv: 0 },
    ];

    for (const c of cases) {
      await db.execute({
        sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
              VALUES (?, ?, 'comp_conv', ?, '2025-01-01', 'Worker', 'Ops', '9000000000', 'active', ?, ?)`,
        args: [c.id, c.code, c.name, now, now],
      });

      const res = await postSalary(
        makeJsonReq('http://localhost/api/v1/salary', {
          employeeId: c.id,
          clientId: 'comp_conv',
          basicPaise: 1200000,
          daPaise: 450000,
          hraPaise: 300000,
          otherAllowancePaise: 0,
          elWagesPaise: 0,
          conveyancePaise: c.actualConv * 100,
          totalActualEarningsPaise: (19500 + c.actualConv) * 100,
          grossSalaryPaise: (19500 + c.actualConv) * 100,
          effectiveFrom: '2026-01-01',
        })
      );
      expect(res.status).toBe(201);

      if (c.paidDays > 0) {
        for (let d = 1; d <= c.paidDays; d++) {
          const dateStr = `2026-10-${String(d).padStart(2, '0')}`;
          await db.execute({
            sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, created_at, updated_at)
                  VALUES (?, ?, 'comp_conv', ?, 'P', 8, 8, 0, ?, ?)`,
            args: [`att_${c.id}_${d}`, c.id, dateStr, now, now],
          });
        }
      } else {
        await db.execute({
          sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, created_at, updated_at)
                VALUES (?, ?, 'comp_conv', '2026-10-01', 'A', 0, 0, 0, ?, ?)`,
          args: [`att_${c.id}_1`, c.id, now, now],
        });
      }
    }

    invalidateEarningsLedgerCache();
    const engine = new PayrollProcessingEngine(db);
    const preview = await engine.previewCompanyPayroll({ clientId: 'comp_conv', period: '2026-10' });
    expect(preview.rows.length).toBe(5);

    for (const c of cases) {
      const row = preview.rows.find((r) => r.employeeId === c.id)!;
      expect(row).toBeDefined();
      expect(row.actualConveyance).toBe(c.actualConv);
      expect(row.earnedConveyance).toBe(c.expectedConv);

      // Verify Earned Conveyance is added exactly once to totalEarnings
      const expectedTotal =
        row.earnedBasic +
        row.earnedDa +
        row.earnedHra +
        row.earnedOtherAllowance +
        row.earnedElWages +
        (row.earnedConveyance ?? 0) +
        row.incentiveEarnings +
        row.attendanceBonus +
        row.bonus833;
      expect(row.totalEarnings).toBe(expectedTotal);
    }

    // Verify historical snapshot consistency via createOrUpdateDraftPayrollRun -> getPayrollRunSnapshot
    const draft = await engine.createOrUpdateDraftPayrollRun({
      clientId: 'comp_conv',
      period: '2026-10',
      userEmail: 'admin@gowtham.local',
    });
    const snap = await engine.getPayrollRunSnapshot({ runId: draft.runId });
    expect(snap).not.toBeNull();
    const snapEmp27 = snap!.rows.find((r) => r.employeeId === 'ec_27')!;
    expect(snapEmp27.actualConveyance).toBe(1500);
    expect(snapEmp27.earnedConveyance).toBe(1350);

    // Verify SalaryRepository.listStructures returns conveyance_paise and totals.conveyancePaise
    const salRepo = new SalaryRepository(db);
    const listRes = await salRepo.listStructures({ clientId: 'comp_conv', status: 'active' });
    expect(listRes.totals.conveyancePaise).toBe((1500 + 1500 + 1000 + 1500 + 0) * 100);
    const listed27 = listRes.structures.find((s) => s.employee_id === 'ec_27')!;
    expect(listed27.conveyance_paise).toBe(150000);

    // Verify Excel parse + bulkImportSalaryMasters with Actual Conveyance (₹)
    const XLSX = await import('xlsx');
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
            VALUES ('ec_xl', 'CONV06', 'comp_conv', 'Emp Excel Conv', '2025-01-01', 'Worker', 'Ops', '9000000006', 'active', ?, ?)`,
      args: [now, now],
    });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['ERP Employee ID', 'Original Employee Code', 'Employee Name', 'Client Company', 'Effective From (YYYY-MM-DD)', 'Actual Basic (₹)', 'Actual DA / VDA (₹)', 'Actual HRA (₹)', 'Actual Other Allowance (₹)', 'Actual EL Wages (₹)', 'Actual Conveyance (₹)'],
      ['ec_xl', 'CONV06', 'Emp Excel Conv', 'Ammega Test', '2026-10-01', 12000, 3000, 2000, 500, 0, 1800],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Template');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsedXl = await parseSalaryMasterExcel(
      buf,
      [{ id: 'ec_xl', employee_code: 'CONV06', name: 'Emp Excel Conv', current_client_id: 'comp_conv', status: 'active' } as any],
      'comp_conv'
    );
    expect(parsedXl.validCount).toBe(1);
    expect(parsedXl.rows[0].actualConveyance).toBe(1800);
    expect(parsedXl.rows[0].totalActualEarnings).toBe(19300);

    const bulkRes = await processBulkSalaryMasterImport(db, {
      clientId: 'comp_conv',
      records: [
        {
          employeeId: 'ec_xl',
          employeeCode: 'CONV06',
          effectiveFrom: '2026-10-01',
          basic: 12000,
          da: 3000,
          hra: 2000,
          otherAllowance: 500,
          elWages: 0,
          conveyance: 1800,
        },
      ],
      userId: 'u_super_conv',
      userEmail: 'admin@gowtham.local',
    });
    expect(bulkRes.ok).toBe(true);
    const listAfterBulk = await salRepo.listStructures({ clientId: 'comp_conv', status: 'active' });
    const xlStruct = listAfterBulk.structures.find((s) => s.employee_id === 'ec_xl')!;
    expect(xlStruct.conveyance_paise).toBe(180000);
  });

  it('benchmarks 100, 500, 872, and 1000 employees with conveyance and zero per-employee config queries', async () => {
    const db = getDatabaseClient();
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT OR REPLACE INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES ('comp_conv_bench', 'CC-CB', 'Conv Bench', 'Mgr', '9000000099', 'cb@test.local', 'active', ?, ?)`,
      args: [now, now],
    });

    const engine = new PayrollProcessingEngine(db);
    const sizes = [100, 500, 872, 1000];
    let currentInserted = 0;

    for (const targetSize of sizes) {
      for (let i = currentInserted; i < targetSize; i++) {
        const empId = `cbench_emp_${i}`;
        const code = `CB${String(i).padStart(4, '0')}`;
        const salId = `cbench_sal_${i}`;
        await db.execute({
          sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
                VALUES (?, ?, 'comp_conv_bench', ?, '2025-01-01', 'Tech', 'Ops', '9000000000', 'active', ?, ?)`,
          args: [empId, code, `Worker ${i}`, now, now],
        });
        await db.execute({
          sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, basic_paise, da_paise, hra_paise, conveyance_paise, total_actual_earnings_paise, effective_from, effective_from_date, status, is_active, version, created_at, updated_at)
                VALUES (?, ?, 'comp_conv_bench', 'monthly_fixed', 2150000, 2150000, 1400000, 400000, 200000, 150000, 2150000, '2026-01-01', '2026-01-01', 'active', 1, 1, ?, ?)`,
          args: [salId, empId, now, now],
        });
      }
      currentInserted = targetSize;

      let configQueryCount = 0;
      const origExecute = db.execute.bind(db);
      const spy = vi.spyOn(db, 'execute').mockImplementation(async (stmt: any) => {
        const sql = typeof stmt === 'string' ? stmt : stmt?.sql || '';
        if (sql.includes('payroll_configurations') || sql.includes('payroll_company_configs')) {
          configQueryCount += 1;
        }
        return origExecute(stmt);
      });

      invalidateEarningsLedgerCache();
      const t0 = performance.now();
      const result = await engine.previewCompanyPayroll({ clientId: 'comp_conv_bench', period: '2026-10' });
      const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
      spy.mockRestore();

      expect(result.rows.length).toBe(targetSize);
      expect(configQueryCount).toBe(2);
      console.log(`[CONV_BENCHMARK] employees=${targetSize} duration_ms=${elapsedMs} config_queries=${configQueryCount}`);
    }
  }, 60000);

  it('calculates and merges Earned Conveyance in Tab D recalculator without double-counting', () => {
    const gridRow = recalculateRowEarnings(
      {
        employeeId: 'emp_tabd_1',
        employeeCode: 'TABD001',
        employeeName: 'Tab D Worker',
        clientId: 'comp_conv_1',
        clientName: 'Conv Test Co',
        department: 'Ops',
        designation: 'Staff',
        hasStructure: true,
        hasAttendance: true,
        hasRecord: false,
        warnings: [],
        status: 'not_entered',
        totalCalendarDays: 31,
        scheduledWeeklyOffDays: 4,
        scheduledWorkingDays: 27,
        periodDays: 30,
        workingDays: 27,
        presentDays: 23,
        halfDays: 0,
        absentDays: 4,
        weeklyOffs: 4,
        publicHolidays: 0,
        payableDays: 23,
        eligiblePaidDays: 23,
        applicableWorkingDays: 27,
        otHours: 0,
        actualBasic: 9000,
        actualDa: 0,
        actualBasicPlusDa: 9000,
        actualHra: 3000,
        actualOther: 0,
        actualEl: 0,
        actualConveyance: 1000,
        totalActual: 13000,
        ratePerDay: 433.33,
        incentiveRatePerHour: 0,
        incentiveHours: '',
        earnedBasic: '6900',
        earnedDa: '0',
        earnedHra: '2300',
        earnedOther: '0',
        earnedEl: '0',
        earnedConveyance: '',
        attendanceBonus: '0',
        incentive: '0',
        bonus: '0',
        remarks: '',
        isModified: false,
      },
      []
    );

    // ROUND((1000 / 30) * 23, 0) = ROUND(766.666..., 0) = 767
    expect(gridRow.earnedConveyance).toBe('767');

    const [merged] = mergeLiveEarningsLedger(
      [
        {
          employeeId: 'emp_tabd_1',
          employeeCode: 'TABD001',
          employeeName: 'Tab D Worker',
          designation: 'Staff',
          department: 'Ops',
          clientId: 'comp_conv_1',
          clientName: 'Conv Test Co',
          month: '2026-10',
          hasStructure: true,
          hasAttendance: true,
          hasEarnedRecord: false,
          status: 'not_entered',
          warnings: [],
          totalCalendarDays: 31,
          periodDays: 30,
          workingDays: 27,
          presentDays: 23,
          halfDays: 0,
          absentDays: 4,
          paidLeaves: 0,
          weeklyOffs: 4,
          holidays: 0,
          publicHolidays: 0,
          unpaidLeaves: 4,
          payableDays: 23,
          otHours: 0,
          incentiveHours: 0,
          applicableWorkingDays: 27,
          eligiblePaidDays: 23,
          actualBasic: 9000,
          actualDa: 0,
          actualBasicPlusDa: 9000,
          actualHra: 3000,
          actualOtherAllowance: 0,
          actualElWages: 0,
          actualConveyance: 1000,
          totalActualEarnings: 13000,
          ratePerDay: 433.33,
          incentiveRatePerHour: 0,
          earnedBasic: 6900,
          earnedDa: 0,
          earnedBasicPlusDa: 6900,
          earnedHra: 2300,
          earnedOtherAllowance: 0,
          earnedElWages: 0,
          earnedConveyance: 0,
          totalEarnedSalary: 9200,
          attendanceBonus: 0,
          incentiveEarnings: 0,
          bonus: 0,
          totalAdditionalEarnings: 0,
          totalEarnings: 9200,
        },
      ],
      [gridRow]
    );

    expect(merged.earnedConveyance).toBe(767);
    expect(merged.totalEarnedSalary).toBe(6900 + 2300 + 767);
    expect(merged.totalEarnings).toBe(merged.totalEarnedSalary + merged.totalAdditionalEarnings);
  });

  it('persists and retrieves actual_conveyance_paise and earned_conveyance_paise in saveMonthlyEarnedEntries', async () => {
    const db = getDatabaseClient();
    const now = new Date().toISOString();
    const merCols = await db.execute({ sql: `PRAGMA table_info(monthly_earnings_records)` });
    if (!merCols.rows.some((r: any) => r.name === 'is_other_allowance_overridden')) {
      await db.execute({ sql: `ALTER TABLE monthly_earnings_records ADD COLUMN is_other_allowance_overridden INTEGER DEFAULT 0` });
    }

    await db.execute({
      sql: `INSERT OR IGNORE INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
            VALUES ('emp_conv_save', 'CSAVE001', 'comp_conv', 'Save Conv Worker', '2026-01-01', 'Worker', 'Ops', '9000000002', 'active', ?, ?)`,
      args: [now, now],
    });

    const salRes = await postSalary(
      makeJsonReq('http://localhost/api/v1/salary', {
        employeeId: 'emp_conv_save',
        clientId: 'comp_conv',
        basicPaise: 900000,
        daPaise: 0,
        hraPaise: 300000,
        otherAllowancePaise: 0,
        elWagesPaise: 0,
        conveyancePaise: 100000,
        totalActualEarningsPaise: 1300000,
        grossSalaryPaise: 1300000,
        effectiveFrom: '2026-01-01',
      })
    );
    expect(salRes.status).toBe(201);

    for (let d = 1; d <= 15; d++) {
      const dateStr = `2026-10-${String(d).padStart(2, '0')}`;
      await db.execute({
        sql: `INSERT OR IGNORE INTO daily_attendance (id, employee_id, client_id, date, status, ot_hours, created_at, updated_at)
              VALUES (?, 'emp_conv_save', 'comp_conv', ?, 'P', 0, ?, ?)`,
        args: [`att_conv_save_${d}`, dateStr, now, now],
      });
    }

    const earningsEngine = new EarningsEngine(db);
    // ROUND((1000 / 30) * 15, 0) = 500
    await earningsEngine.saveMonthlyEarnedEntries([
      {
        employeeId: 'emp_conv_save',
        month: '2026-10',
        clientId: 'comp_conv',
        earnedBasic: 4500,
        earnedDa: 0,
        earnedHra: 1500,
        earnedOtherAllowance: 0,
        earnedElWages: 0,
        earnedConveyance: 500,
        status: 'draft',
      },
    ]);

    const savedRow = await db.execute({
      sql: `SELECT actual_conveyance_paise, earned_conveyance_paise, total_earnings_paise
            FROM monthly_earnings_records
            WHERE employee_id = 'emp_conv_save' AND month = '2026-10'`,
    });
    expect(Number(savedRow.rows[0].actual_conveyance_paise)).toBe(100000);
    expect(Number(savedRow.rows[0].earned_conveyance_paise)).toBe(50000);
    expect(Number(savedRow.rows[0].total_earnings_paise)).toBe((4500 + 1500 + 500) * 100);

    invalidateEarningsLedgerCache();
    const ledger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-10',
      clientId: 'comp_conv',
    });
    const empRow = ledger.results.find((r) => r.employeeId === 'emp_conv_save');
    expect(empRow).toBeDefined();
    expect(empRow?.actualConveyance).toBe(1000);
    expect(empRow?.earnedConveyance).toBe(500);
    expect(empRow?.totalEarnedSalary).toBe(
      (empRow?.earnedBasic || 0) +
        (empRow?.earnedDa || 0) +
        (empRow?.earnedHra || 0) +
        (empRow?.earnedOtherAllowance || 0) +
        (empRow?.earnedElWages || 0) +
        (empRow?.earnedConveyance || 0)
    );
    expect(empRow?.totalEarnings).toBe(
      (empRow?.totalEarnedSalary || 0) + (empRow?.totalAdditionalEarnings || 0)
    );
  });
});
