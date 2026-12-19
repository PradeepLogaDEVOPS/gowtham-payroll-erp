import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import fs from 'fs';
import path from 'path';
import { runMigrations } from '@/lib/db/migrationRunner';
import {
  processBulkSalaryMasterImport,
  BulkMasterValidationError,
} from '@/lib/salary/bulkMasterService';

describe('Salary Master Bulk Excel Import — Company Resolution & Create-Only', () => {
  const liveDbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const testDbPath = path.resolve(__dirname, 'test_bulk_master_copy.sqlite');
  let db: Client;
  const paharpurId = 'comp_1795676712883_t7la6';
  let realUserId = '';
  let realUserEmail = 'admin@gowthamerp.com';

  beforeAll(async () => {
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
    fs.copyFileSync(liveDbPath, testDbPath);
    db = createClient({ url: `file:${testDbPath}` });
    await runMigrations(db);
    const uRes = await db.execute('SELECT id, email FROM users LIMIT 1');
    realUserId = String((uRes.rows[0] as any)?.id || 'admin-local');
    realUserEmail = String((uRes.rows[0] as any)?.email || 'admin@gowthamerp.com');
  });

  afterAll(() => {
    try { db.close(); } catch {}
    for (const f of [testDbPath, `${testDbPath}-wal`, `${testDbPath}-shm`]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
  });

  it('1. Rejects missing, empty, "all", and non-existent company IDs without silently inferring', async () => {
    const sample = [{ employeeId: 'any', employeeCode: 'PPE001', effectiveFrom: '2026-09-01', basic: 10000, da: 3000 }];

    for (const badId of [undefined, '', 'all', 'comp_nonexistent_999']) {
      await expect(
        processBulkSalaryMasterImport(db, {
          clientId: badId,
          records: sample,
          overwriteExisting: false,
          userId: realUserId,
          userEmail: realUserEmail,
        })
      ).rejects.toThrow(/Target client company not found or not specified/i);
    }
  });

  it('2. Rejects inactive company', async () => {
    const ammegaId = 'comp_1795688144189_0bm6w';
    await db.execute({ sql: "UPDATE client_companies SET status = 'inactive' WHERE id = ?", args: [ammegaId] });
    try {
      await expect(
        processBulkSalaryMasterImport(db, {
          clientId: ammegaId,
          records: [{ employeeId: 'any', employeeCode: 'X', effectiveFrom: '2026-09-01', basic: 10000, da: 2000 }],
          overwriteExisting: false,
          userId: realUserId,
          userEmail: realUserEmail,
        })
      ).rejects.toThrow(/inactive/i);
    } finally {
      await db.execute({ sql: "UPDATE client_companies SET status = 'active' WHERE id = ?", args: [ammegaId] });
    }
  });

  it('3. Rejects duplicate employee mapping and cross-client employees', async () => {
    const empRes = await db.execute({
      sql: "SELECT id, employee_code FROM employees WHERE current_client_id = ? AND status != 'archived' LIMIT 1",
      args: [paharpurId],
    });
    const emp = empRes.rows[0] as any;

    await expect(
      processBulkSalaryMasterImport(db, {
        clientId: paharpurId,
        records: [
          { employeeId: emp.id, employeeCode: emp.employee_code, effectiveFrom: '2026-09-01', basic: 10000, da: 2000 },
          { employeeId: emp.id, employeeCode: emp.employee_code, effectiveFrom: '2026-09-01', basic: 10000, da: 2000 },
        ],
        overwriteExisting: false,
        userId: realUserId,
        userEmail: realUserEmail,
      })
    ).rejects.toThrow(/Duplicate employee/i);

    const otherEmpRes = await db.execute({
      sql: "SELECT id, employee_code FROM employees WHERE current_client_id != ? AND status != 'archived' LIMIT 1",
      args: [paharpurId],
    });
    const otherEmp = otherEmpRes.rows[0] as any;
    await expect(
      processBulkSalaryMasterImport(db, {
        clientId: paharpurId,
        records: [
          { employeeId: otherEmp.id, employeeCode: otherEmp.employee_code, effectiveFrom: '2026-09-01', basic: 10000, da: 2000 },
        ],
        overwriteExisting: false,
        userId: realUserId,
        userEmail: realUserEmail,
      })
    ).rejects.toThrow(/Cross-client updates rejected/i);
  });

  it('4. Create-only import creates 149 missing Paharpur salary structures and preserves the existing 7 untouched', async () => {
    const beforeStructures = await db.execute({
      sql: 'SELECT id, employee_id FROM salary_structures WHERE client_id = ? AND is_active = 1',
      args: [paharpurId],
    });
    expect(beforeStructures.rows.length).toBe(7);
    const existingIdsBefore = new Set(beforeStructures.rows.map((r: any) => r.id));

    const allPaharpurEmps = await db.execute({
      sql: "SELECT id, employee_code FROM employees WHERE current_client_id = ? AND status != 'archived' ORDER BY employee_code ASC",
      args: [paharpurId],
    });
    expect(allPaharpurEmps.rows.length).toBe(156);

    const records = allPaharpurEmps.rows.map((e: any) => ({
      employeeId: e.id,
      employeeCode: e.employee_code,
      effectiveFrom: '2026-09-01',
      basic: 11000,
      da: 3000,
      hra: 0,
      otherAllowance: 1000,
      elWages: 500,
    }));

    const result = await processBulkSalaryMasterImport(db, {
      clientId: paharpurId,
      records,
      overwriteExisting: false,
      userId: realUserId,
      userEmail: realUserEmail,
    });

    expect(result.ok).toBe(true);
    expect(result.stats.clientId).toBe(paharpurId);
    expect(result.stats.clientCompany).toBe('Paharpur');
    expect(result.stats.totalProcessed).toBe(156);
    expect(result.stats.created).toBe(149);
    expect(result.stats.updated).toBe(0);
    expect(result.stats.skipped).toBe(7);

    const afterStructures = await db.execute({
      sql: 'SELECT id, employee_id FROM salary_structures WHERE client_id = ? AND is_active = 1',
      args: [paharpurId],
    });
    expect(afterStructures.rows.length).toBe(156);

    // Every original structure ID is still active & untouched
    const afterIds = new Set(afterStructures.rows.map((r: any) => r.id));
    for (const oldId of existingIdsBefore) {
      expect(afterIds.has(oldId)).toBe(true);
    }
  }, 15000);

  it('5. Previewing 156-row Paharpur workbook restores 156 valid, 7 existing, 149 new, 0 errors, and handles company switching', async () => {
    const XLSX = await import('xlsx');
    const { parseSalaryMasterExcel } = await import('@/lib/excel/salaryMasterExcel');

    // Reset test DB copy structures back to original 7 by using live DB state query on employees & 7 original structures
    const allEmps = (
      await db.execute(
        "SELECT id, employee_code, old_code, name, designation, department, current_client_id FROM employees WHERE status != 'archived' ORDER BY employee_code ASC"
      )
    ).rows as any[];

    const paharpurEmps = allEmps.filter((e) => e.current_client_id === paharpurId);
    expect(paharpurEmps.length).toBe(156);

    // Build existing map of 7 structures to verify 7 existing + 149 new = 156 valid
    const existingMap = new Map<string, any>();
    for (const emp of paharpurEmps.slice(0, 7)) {
      existingMap.set(emp.id, { id: `sal_${emp.id}`, employee_id: emp.id, client_id: paharpurId });
    }

    // Build an Excel workbook matching the Paharpur template for all 156 employees
    const headers = [
      'ERP Employee ID',
      'Original Employee Code',
      'Employee Name',
      'Designation',
      'Department',
      'Client Company',
      'Effective From',
      'Actual Basic (₹)',
      'Actual DA / VDA (₹)',
      'Actual Basic + DA (₹)',
      'Actual HRA (₹)',
      'Actual Other Allowance (₹)',
      'Actual EL Wages (₹)',
      'Total Actual Earnings (₹)',
      'Rate Per Day (₹)',
      'Remarks',
    ];
    const rows = paharpurEmps.map((e) => [
      e.id,
      e.employee_code,
      e.name,
      e.designation || 'Staff',
      e.department || 'Operations',
      'Paharpur',
      '2026-09-01',
      11000,
      3000,
      14000,
      0,
      1000,
      500,
      15500,
      0,
      'Paharpur Salary Master',
    ]);
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Actual Salary Master');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    // 1. Preview with Paharpur selected -> 156 valid, 7 existing, 149 new, 0 errors
    const paharpurPreview = await parseSalaryMasterExcel(out, allEmps, paharpurId, existingMap);
    expect(paharpurPreview.totalRows).toBe(156);
    expect(paharpurPreview.validCount).toBe(156);
    expect(paharpurPreview.existingMasterCount).toBe(7);
    expect(paharpurPreview.newMasterCount).toBe(149);
    expect(paharpurPreview.invalidCount).toBe(0);
    expect(paharpurPreview.errors.length).toBe(0);

    // 2. Switch company to Ammega -> 0 valid, 156 errors (cross-client rejected)
    const ammegaId = 'comp_1795688144189_0bm6w';
    const ammegaPreview = await parseSalaryMasterExcel(out, allEmps, ammegaId, new Map());
    expect(ammegaPreview.validCount).toBe(0);
    expect(ammegaPreview.invalidCount).toBe(156);
    expect(ammegaPreview.errors[0].message).toContain(ammegaId);

    // 3. Reopen / switch back to Paharpur -> restores 156 valid, 7 existing, 149 new, 0 errors
    const reopenedPreview = await parseSalaryMasterExcel(out, allEmps, paharpurId, existingMap);
    expect(reopenedPreview.validCount).toBe(156);
    expect(reopenedPreview.existingMasterCount).toBe(7);
    expect(reopenedPreview.newMasterCount).toBe(149);
    expect(reopenedPreview.invalidCount).toBe(0);
  }, 15000);

  it('6. Preserves 2-decimal-place precision (e.g. ROJA DA ₹7,047.80 -> 704780 paise) and 156-row aggregate totals from Paysheet', async () => {
    const XLSX = await import('xlsx');
    const paysheetPath = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');
    const wb = XLSX.read(fs.readFileSync(paysheetPath), { type: 'buffer' });
    const payRaw = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Paysheet'], { header: 1, defval: '' });

    const allPaharpurEmps = (
      await db.execute({
        sql: "SELECT id, employee_code, old_code FROM employees WHERE current_client_id = ? AND status != 'archived'",
        args: [paharpurId],
      })
    ).rows as any[];
    const empByOldCode = new Map(
      allPaharpurEmps.map((e) => [String(e.old_code || '').toUpperCase().trim(), e])
    );

    const records: any[] = [];
    for (let i = 2; i < payRaw.length; i++) {
      const r = payRaw[i];
      const oldCode = String(r[1] || '').trim().toUpperCase();
      if (!oldCode.startsWith('GE')) continue;
      const emp = empByOldCode.get(oldCode);
      if (!emp) continue;
      records.push({
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        effectiveFrom: '2026-09-01',
        basic: Number(r[10] || 0),
        da: Number(r[11] || 0),
        hra: 0,
        otherAllowance: Number(r[13] || 0),
        elWages: Number(r[14] || 0),
      });
    }
    expect(records.length).toBe(156);

    // Clear structures on the isolated test DB copy only so all 156 rows insert cleanly
    await db.execute({ sql: 'DELETE FROM salary_structures WHERE client_id = ?', args: [paharpurId] });

    const res = await processBulkSalaryMasterImport(db, {
      clientId: paharpurId,
      records,
      overwriteExisting: false,
      userId: realUserId,
      userEmail: realUserEmail,
    });
    expect(res.ok).toBe(true);
    expect(res.stats.created).toBe(156);
    expect(res.stats.totalMonthlyActualEarnings).toBe(2551480.2);

    // Verify ROJA (PPE001) exact decimal paise & dynamic Basic + DA
    const rojaEmp = empByOldCode.get('GE3P0007');
    const rojaStruct = (
      await db.execute({
        sql: 'SELECT basic_paise, da_paise, total_actual_earnings_paise FROM salary_structures WHERE employee_id = ? AND is_active = 1',
        args: [rojaEmp.id],
      })
    ).rows[0] as any;
    expect(rojaStruct.basic_paise).toBe(557900);
    expect(rojaStruct.da_paise).toBe(704780);
    expect((rojaStruct.basic_paise + rojaStruct.da_paise) / 100).toBe(12626.8);
    expect(rojaStruct.total_actual_earnings_paise).toBe(1473380);

    // Verify 156-row aggregate totals in DB match original Paysheet
    const agg = (
      await db.execute({
        sql: `SELECT
                SUM(basic_paise) as sum_basic,
                SUM(da_paise) as sum_da,
                SUM(basic_paise + da_paise) as sum_basic_da,
                SUM(total_actual_earnings_paise) as sum_gross
              FROM salary_structures WHERE client_id = ? AND is_active = 1`,
        args: [paharpurId],
      })
    ).rows[0] as any;
    expect(Number(agg.sum_basic) / 100).toBe(1011824);
    expect(Number(agg.sum_da) / 100).toBe(1281786.2);
    expect(Number(agg.sum_basic_da) / 100).toBe(2293610.2);
    expect(Number(agg.sum_gross) / 100).toBe(2551480.2);
  }, 15000);
});
