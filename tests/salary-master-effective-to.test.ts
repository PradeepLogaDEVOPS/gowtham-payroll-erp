import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { SalaryRepository } from '../lib/db/repositories/salaryRepository';
import { queryOne } from '../lib/db/sqlite';

describe('Salary Master effective_to Schema & Operations Verification (Actual DB Copy)', () => {
  const liveDbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const testDbPath = path.resolve(__dirname, 'test_salary_effective_to_copy.sqlite');
  let db: Client;
  let salaryRepo: SalaryRepository;
  let testEmpId = '';
  let testClientId = '';

  beforeAll(async () => {
    fs.copyFileSync(liveDbPath, testDbPath);
    db = createClient({ url: `file:${testDbPath}` });
    salaryRepo = new SalaryRepository(db);

    // Find an active employee without an active salary structure (or create an isolated test employee in existing Paharpur company)
    const comp = await db.execute(`SELECT id FROM client_companies LIMIT 1`);
    testClientId = String(comp.rows[0].id);

    testEmpId = `emp_sal_eff_test_${Date.now()}`;
    const now = new Date().toISOString();
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
            VALUES (?, ?, ?, 'Salary EffectiveTo Test', '2025-01-01', 'Operator', 'Ops', '9999999999', 'active', ?, ?)`,
      args: [testEmpId, `TEST_${Date.now()}`, testClientId, now, now],
    });
  });

  afterAll(async () => {
    try { db.close(); } catch {}
    try { if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath); } catch {}
  });

  it('1. Loads existing salary_structures without schema errors', async () => {
    const { structures, total } = await salaryRepo.listStructures({ clientId: testClientId, limit: 50 });
    expect(total).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(structures)).toBe(true);
  });

  it('2. Overlap check with effective_to executes cleanly and allows saving with Effective From only', async () => {
    const overlapBefore = await queryOne<{ id: string; effective_from: string }>(
      {
        sql: `SELECT id, COALESCE(effective_from_date, effective_from) as effective_from FROM salary_structures
              WHERE employee_id = ? AND is_active = 1
                AND COALESCE(effective_from_date, effective_from) <= ?
                AND COALESCE(effective_to, '9999-12-31') >= ?
              LIMIT 1`,
        args: [testEmpId, '9999-12-31', '2026-09-01'],
      },
      db
    );
    expect(overlapBefore).toBeNull();

    const created = await salaryRepo.createStructure({
      employeeId: testEmpId,
      clientId: testClientId,
      salaryType: 'monthly_fixed',
      baseRatePaise: 1495100,
      basicPaise: 1000000,
      daPaise: 285600,
      hraPaise: 209500,
      otherAllowancePaise: 0,
      elWagesPaise: 0,
      totalActualEarningsPaise: 1495100,
      grossSalaryPaise: 1495100,
      totalDeductionsPaise: 0,
      netSalaryPaise: 1495100,
      employerCostPaise: 1495100,
      effectiveFrom: '2026-09-01',
      effectiveTo: null,
      ratePerDayPaise: 57500,
      incentiveRatePerHourPaise: 6200,
      status: 'active',
    });

    expect(created.id).toBeTruthy();
    expect(created.effective_from).toBe('2026-09-01');
    expect(created.effective_to).toBeNull();
    expect(created.rate_per_day_paise).toBe(57500);
    expect(created.incentive_rate_per_hour_paise).toBe(6200);
  });

  it('3. Detects overlapping active salary master and allows saving non-overlapping range with Effective From & Effective To', async () => {
    const overlap = await queryOne<{ id: string; effective_from: string }>(
      {
        sql: `SELECT id, COALESCE(effective_from_date, effective_from) as effective_from FROM salary_structures
              WHERE employee_id = ? AND is_active = 1
                AND COALESCE(effective_from_date, effective_from) <= ?
                AND COALESCE(effective_to, '9999-12-31') >= ?
              LIMIT 1`,
        args: [testEmpId, '2026-10-31', '2026-10-01'],
      },
      db
    );
    expect(overlap).not.toBeNull();

    // Edit/create new version with both Effective From and Effective To
    const updated = await salaryRepo.createStructure({
      employeeId: testEmpId,
      clientId: testClientId,
      salaryType: 'monthly_fixed',
      baseRatePaise: 1500000,
      basicPaise: 1000000,
      daPaise: 300000,
      hraPaise: 200000,
      otherAllowancePaise: 0,
      elWagesPaise: 0,
      totalActualEarningsPaise: 1500000,
      grossSalaryPaise: 1500000,
      totalDeductionsPaise: 0,
      netSalaryPaise: 1500000,
      employerCostPaise: 1500000,
      effectiveFrom: '2026-10-01',
      effectiveTo: '2026-12-31',
      ratePerDayPaise: 55600,
      incentiveRatePerHourPaise: 6000,
      status: 'active',
    });

    expect(updated.effective_from).toBe('2026-10-01');
    expect(updated.effective_to).toBe('2026-12-31');
    expect(updated.version).toBe(2);
  });
});
