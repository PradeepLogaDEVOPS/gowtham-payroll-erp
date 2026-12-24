import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { createClient } from '@libsql/client';

const LIVE_DB = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const DISPOSABLE_DB = path.resolve(process.cwd(), 'tests/_tmp_bulk_deductions_test.sqlite');

process.env.PAYROLL_DB_PATH = DISPOSABLE_DB;

import {
  buildDeductionsTemplateWorkbook,
  parseDeductionsWorkbookBuffer,
} from '@/lib/excel/deductionsExcel';
import {
  previewBulkDeductionsImport,
  commitBulkDeductionsImport,
} from '@/lib/payroll/bulkDeductionsService';
import { createPtConfig, updatePtConfigStatus, DEFAULT_REFERENCE_PT_SLABS } from '@/lib/payroll/ptConfigService';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';

const PAHARPUR_ID = 'comp_1796999575265_gyrab';
const OTHER_COMPANY_ID = 'comp_1796532811069_5qts1';
const TEST_PERIOD = '2026-11';

let db: ReturnType<typeof createClient>;
let paharpurEmployees: Array<{ id: string; employee_code: string; name: string }> = [];
let otherCompanyEmployee: { id: string; employee_code: string; name: string } | null = null;
let otherCompanyInitialDeductionCount = 0;

beforeAll(async () => {
  fs.copyFileSync(LIVE_DB, DISPOSABLE_DB);
  for (const suffix of ['-wal', '-shm']) {
    const src = `${LIVE_DB}${suffix}`;
    if (fs.existsSync(src)) fs.copyFileSync(src, `${DISPOSABLE_DB}${suffix}`);
  }
  db = createClient({ url: `file:${DISPOSABLE_DB}` });

  const empRes = await db.execute({
    sql: `SELECT id, employee_code, name FROM employees WHERE current_client_id = ? AND status != 'archived' ORDER BY employee_code ASC`,
    args: [PAHARPUR_ID],
  });
  paharpurEmployees = empRes.rows.map((r) => ({
    id: String(r.id),
    employee_code: String(r.employee_code),
    name: String(r.name),
  }));

  const otherEmpRes = await db.execute({
    sql: `SELECT id, employee_code, name, current_client_id FROM employees WHERE current_client_id != ? AND status != 'archived' LIMIT 1`,
    args: [PAHARPUR_ID],
  });
  if (otherEmpRes.rows[0]) {
    otherCompanyEmployee = {
      id: String(otherEmpRes.rows[0].id),
      employee_code: String(otherEmpRes.rows[0].employee_code),
      name: String(otherEmpRes.rows[0].name),
    };
  }

  const otherCountRes = await db.execute({
    sql: `SELECT COUNT(*) AS cnt FROM payroll_manual_deductions WHERE client_id = ?`,
    args: [OTHER_COMPANY_ID],
  });
  otherCompanyInitialDeductionCount = Number(otherCountRes.rows[0]?.cnt || 0);
});

afterAll(() => {
  try {
    db?.close();
  } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    const target = `${DISPOSABLE_DB}${suffix}`;
    if (fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch {}
    }
  }
});

describe('Bulk Employee Deductions — Excel Import (Disposable DB)', () => {
  it('1. Generates dynamic Excel template for 148 Paharpur employees without PT column', () => {
    expect(paharpurEmployees.length).toBe(148);

    const wb = buildDeductionsTemplateWorkbook({
      companyName: 'Paharpur',
      companyCode: 'CC-025',
      period: TEST_PERIOD,
      employees: paharpurEmployees.map((e) => ({
        employeeCode: e.employee_code,
        employeeName: e.name,
      })),
    });

    const ws = wb.Sheets['Deductions'];
    expect(ws).toBeDefined();
    const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
    expect(aoa[0]).toEqual([
      'Employee ID',
      'Employee Name',
      'Canteen',
      'Uniform',
      'Advance',
      'Room',
      'Employee LWF',
      'Employer LWF',
      'Service Charge',
      'Employer Uniform',
    ]);
    // Ensure PT is NOT present
    expect(aoa[0].some((h: string) => /pt|professional tax/i.test(String(h)))).toBe(false);
    // 1 header + 148 prefilled employees
    expect(aoa.length).toBe(149);
    expect(aoa[1][0]).toBe(paharpurEmployees[0].employee_code);
    expect(aoa[1][1]).toBe(paharpurEmployees[0].name);
  });

  it('2. Parses blank vs explicit 0 vs positive vs invalid/negative amounts accurately', () => {
    const headers = [
      'Employee ID',
      'Employee Name',
      'Canteen',
      'Uniform',
      'Advance',
      'Room',
      'Employee LWF',
      'Employer LWF',
      'Service Charge',
      'Employer Uniform',
    ];
    const ws = XLSX.utils.aoa_to_sheet([
      headers,
      [paharpurEmployees[0].employee_code, paharpurEmployees[0].name, '', 0, 250, '', '', '', '', ''],
      [paharpurEmployees[1].employee_code, paharpurEmployees[1].name, -50, 'abc', '', '', '', '', '', ''],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Deductions');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const parsed = parseDeductionsWorkbookBuffer(new Uint8Array(buf));
    expect(parsed).toHaveLength(2);
    expect(parsed[0].canteen).toBeNull();
    expect(parsed[0].uniform).toBe(0);
    expect(parsed[0].advance).toBe(250);
    expect(parsed[0].parseErrors).toHaveLength(0);

    expect(parsed[1].parseErrors.length).toBeGreaterThanOrEqual(2);
  });

  it('3. Preview validates name mismatches (warning), unknown IDs, duplicate IDs, wrong-company IDs, and invalid amounts with zero DB writes', async () => {
    const beforeCountRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`,
      args: [PAHARPUR_ID, TEST_PERIOD],
    });
    const beforeCount = Number(beforeCountRes.rows[0]?.cnt || 0);

    const parsedRows = [
      {
        rowNumber: 2,
        employeeCode: paharpurEmployees[2].employee_code,
        excelEmployeeName: 'Different Name Warning Only',
        canteen: 100,
        uniform: null,
        advance: null,
        room: null,
        lwf: null,
        employerLwf: null,
        serviceCharge: null,
        employerUniform: null,
        parseErrors: [],
      },
      {
        rowNumber: 3,
        employeeCode: paharpurEmployees[0].employee_code, // duplicate 1
        excelEmployeeName: paharpurEmployees[0].name,
        canteen: 200,
        uniform: null,
        advance: null,
        room: null,
        lwf: null,
        employerLwf: null,
        serviceCharge: null,
        employerUniform: null,
        parseErrors: [],
      },
      {
        rowNumber: 4,
        employeeCode: paharpurEmployees[0].employee_code, // duplicate 2
        excelEmployeeName: paharpurEmployees[0].name,
        canteen: 200,
        uniform: null,
        advance: null,
        room: null,
        lwf: null,
        employerLwf: null,
        serviceCharge: null,
        employerUniform: null,
        parseErrors: [],
      },
      {
        rowNumber: 5,
        employeeCode: 'UNKNOWN_EMP_999',
        excelEmployeeName: 'Ghost',
        canteen: 50,
        uniform: null,
        advance: null,
        room: null,
        lwf: null,
        employerLwf: null,
        serviceCharge: null,
        employerUniform: null,
        parseErrors: [],
      },
      {
        rowNumber: 6,
        employeeCode: otherCompanyEmployee!.employee_code, // wrong company
        excelEmployeeName: otherCompanyEmployee!.name,
        canteen: 75,
        uniform: null,
        advance: null,
        room: null,
        lwf: null,
        employerLwf: null,
        serviceCharge: null,
        employerUniform: null,
        parseErrors: [],
      },
      {
        rowNumber: 7,
        employeeCode: paharpurEmployees[1].employee_code,
        excelEmployeeName: paharpurEmployees[1].name,
        canteen: null,
        uniform: null,
        advance: null,
        room: null,
        lwf: null,
        employerLwf: null,
        serviceCharge: null,
        employerUniform: null,
        parseErrors: ['Canteen: negative amount (-10) is not allowed'],
      },
    ];

    const preview = await previewBulkDeductionsImport(db, {
      clientId: PAHARPUR_ID,
      period: TEST_PERIOD,
      rows: parsedRows,
    });

    expect(preview.totalRows).toBe(6);
    expect(preview.validCount).toBe(1);
    expect(preview.duplicateCount).toBe(2);
    expect(preview.invalidCount).toBe(3); // unknown + wrong company + parseError
    expect(preview.nameWarningCount).toBe(1);
    expect(preview.previewRows[0].status).toBe('valid');
    expect(preview.previewRows[0].warnings[0]).toMatch(/differs from ERP name/i);
    expect(preview.previewRows[1].status).toBe('duplicate');
    expect(preview.previewRows[2].status).toBe('duplicate');
    expect(preview.previewRows[3].errors[0]).toMatch(/Unknown Employee ID/i);
    expect(preview.previewRows[4].errors[0]).toMatch(/belongs to another company/i);
    expect(preview.previewRows[5].status).toBe('invalid');

    // Confirm zero DB writes during preview
    const afterCountRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`,
      args: [PAHARPUR_ID, TEST_PERIOD],
    });
    expect(Number(afterCountRes.rows[0]?.cnt || 0)).toBe(beforeCount);
  });

  it('4. Bulk imports all 148 Paharpur employees atomically, preserves blank cells, updates explicit 0, and prevents duplicate importHash', async () => {
    // Seed one employee with existing Canteen=200 (canteen_override_paise), Uniform=150
    const emp0 = paharpurEmployees[0];
    const now = new Date().toISOString();
    await db.execute({
      sql: `INSERT INTO payroll_manual_deductions (
              id, client_id, employee_id, period, canteen_override_paise, uniform_paise, advance_paise,
              room_paise, lwf_paise, employer_lwf_paise,
              reason, entered_by, approval_status, approved_by, approved_at, is_confirmed, confirmed_by, confirmed_at, source, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 20000, 15000, 0, 0, 0, 0, 'Pre-existing', 'test', 'approved', 'test', ?, 1, 'test', ?, 'manual', ?, ?)
            ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
              canteen_override_paise = 20000, uniform_paise = 15000`,
      args: [`pmd_${PAHARPUR_ID}_${emp0.id}_${TEST_PERIOD}`, PAHARPUR_ID, emp0.id, TEST_PERIOD, now, now, now, now],
    });

    // Build 148-row payload: emp0 has blank canteen (preserve 200) and explicit 0 uniform (set 0)
    const all148Rows = paharpurEmployees.map((emp, idx) => ({
      rowNumber: idx + 2,
      employeeCode: emp.employee_code,
      excelEmployeeName: emp.name,
      canteen: idx === 0 ? null : 100,
      uniform: idx === 0 ? 0 : null,
      advance: idx === 1 ? 500 : null,
      room: null,
      lwf: null,
      employerLwf: null,
      serviceCharge: null,
      employerUniform: null,
      parseErrors: [],
    }));

    const preview = await previewBulkDeductionsImport(db, {
      clientId: PAHARPUR_ID,
      period: TEST_PERIOD,
      rows: all148Rows,
    });
    expect(preview.validCount).toBe(148);

    const commitRes = await commitBulkDeductionsImport(db, {
      clientId: PAHARPUR_ID,
      period: TEST_PERIOD,
      rows: all148Rows,
      importHash: preview.importHash,
      reason: 'Nov 2026 bulk canteen/uniform/advance import',
      actor: { id: 'admin-local', email: 'admin@gowtham.local' },
    });

    expect(commitRes.savedCount).toBe(148);

    // Verify emp0: canteen preserved at 20000 paise (200), uniform updated to 0
    const emp0Row = await db.execute({
      sql: `SELECT canteen_override_paise, uniform_paise FROM payroll_manual_deductions WHERE client_id = ? AND employee_id = ? AND period = ?`,
      args: [PAHARPUR_ID, emp0.id, TEST_PERIOD],
    });
    expect(Number(emp0Row.rows[0].canteen_override_paise)).toBe(20000);
    expect(Number(emp0Row.rows[0].uniform_paise)).toBe(0);

    // Verify emp1: canteen_override_paise=10000, advance=50000
    const emp1Row = await db.execute({
      sql: `SELECT canteen_override_paise, advance_paise FROM payroll_manual_deductions WHERE client_id = ? AND employee_id = ? AND period = ?`,
      args: [PAHARPUR_ID, paharpurEmployees[1].id, TEST_PERIOD],
    });
    expect(Number(emp1Row.rows[0].canteen_override_paise)).toBe(10000);
    expect(Number(emp1Row.rows[0].advance_paise)).toBe(50000);

    // Verify duplicate importHash is rejected
    await expect(
      commitBulkDeductionsImport(db, {
        clientId: PAHARPUR_ID,
        period: TEST_PERIOD,
        rows: all148Rows,
        importHash: preview.importHash,
        reason: 'Duplicate attempt',
        actor: { id: 'admin-local', email: 'admin@gowtham.local' },
      })
    ).rejects.toThrow(/already been processed/i);
  });

  it('5. Transaction rollback prevents partial writes on failure', async () => {
    const periodRollback = '2026-12';
    // Inject a temporary trigger that fails on the 2nd insert to verify full transaction rollback
    await db.executeMultiple(`
      CREATE TRIGGER IF NOT EXISTS _test_fail_second_insert
      BEFORE INSERT ON payroll_manual_deductions
      WHEN NEW.period = '${periodRollback}' AND NEW.employee_id = '${paharpurEmployees[1].id}'
      BEGIN
        SELECT RAISE(ABORT, 'Simulated DB constraint failure on second row');
      END;
    `);

    const twoRows = [
      {
        rowNumber: 2,
        employeeCode: paharpurEmployees[0].employee_code,
        excelEmployeeName: paharpurEmployees[0].name,
        canteen: 300,
        uniform: null,
        advance: null,
        room: null,
        lwf: null,
        employerLwf: null,
        serviceCharge: null,
        employerUniform: null,
        parseErrors: [],
      },
      {
        rowNumber: 3,
        employeeCode: paharpurEmployees[1].employee_code,
        excelEmployeeName: paharpurEmployees[1].name,
        canteen: 400,
        uniform: null,
        advance: null,
        room: null,
        lwf: null,
        employerLwf: null,
        serviceCharge: null,
        employerUniform: null,
        parseErrors: [],
      },
    ];

    const preview = await previewBulkDeductionsImport(db, {
      clientId: PAHARPUR_ID,
      period: periodRollback,
      rows: twoRows,
    });

    await expect(
      commitBulkDeductionsImport(db, {
        clientId: PAHARPUR_ID,
        period: periodRollback,
        rows: twoRows,
        importHash: preview.importHash,
        reason: 'Rollback test',
        actor: { id: 'admin-local', email: 'admin@gowtham.local' },
      })
    ).rejects.toThrow(/Simulated DB constraint failure/i);

    await db.execute(`DROP TRIGGER IF EXISTS _test_fail_second_insert`);

    // Row 1 must NOT have been committed (0 partial saves)
    const countRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`,
      args: [PAHARPUR_ID, periodRollback],
    });
    expect(Number(countRes.rows[0]?.cnt || 0)).toBe(0);
  });

  it('6. PT continues automatic calculation from active PT policy after bulk import, and other company data is untouched', async () => {
    // Active Global PT policy (Standard PT Slabs) is already active in DB; verify emp1 gets automatic PT
    const engine = new PayrollProcessingEngine(db);
    const previewPayroll = await engine.previewCompanyPayroll({
      clientId: PAHARPUR_ID,
      period: TEST_PERIOD,
    });
    const emp1Payroll = previewPayroll.rows.find((e) => e.employeeId === paharpurEmployees[1].id);
    expect(emp1Payroll).toBeDefined();
    // Bulk imported canteen (100) + advance (500) are reflected, and PT is automatically calculated if total earnings >= 15001
    expect(emp1Payroll!.canteen).toBe(100);
    expect(emp1Payroll!.advance).toBe(500);
    if (emp1Payroll!.totalEarnings > 20001) {
      expect(emp1Payroll!.professionalTax).toBe(200);
    } else if (emp1Payroll!.totalEarnings >= 15001) {
      expect(emp1Payroll!.professionalTax).toBe(150);
    } else {
      expect(emp1Payroll!.professionalTax).toBe(0);
    }

    // Verify other company's manual deductions count is completely unchanged
    const otherCountRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM payroll_manual_deductions WHERE client_id = ?`,
      args: [OTHER_COMPANY_ID],
    });
    expect(Number(otherCountRes.rows[0]?.cnt || 0)).toBe(otherCompanyInitialDeductionCount);
  });
});
