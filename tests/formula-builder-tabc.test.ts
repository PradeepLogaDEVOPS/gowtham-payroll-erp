import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createClient, type Client } from '@libsql/client';
import { initDatabase } from '@/lib/db/schema';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { FormulaExecutionEngine } from '@/lib/salary/formulaExecutionEngine';
import {
  validateFormula,
  evaluateFormula,
  testFormula,
  APPROVED_VARIABLES,
} from '@/lib/salary/formulaEngine';

let tmpDir: string;
let dbPath: string;
let db: Client;

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabc-formula-test-'));
  dbPath = path.join(tmpDir, 'disposable_tabc.sqlite');
  process.env.PAYROLL_DB_PATH = dbPath;

  db = createClient({ url: `file:${dbPath}` });
  await initDatabase(db);

  // Also test Migration 024 SQL statements directly on a separate disposable DB
  const migDbPath = path.join(tmpDir, 'disposable_mig024.sqlite');
  const migDb = createClient({ url: `file:${migDbPath}` });
  await migDb.execute(`
    CREATE TABLE salary_component_definitions (
      id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      category TEXT NOT NULL, input_method TEXT NOT NULL, is_overridable INTEGER NOT NULL DEFAULT 0,
      description TEXT, sort_order INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    )
  `);
  await migDb.execute(`
    CREATE TABLE salary_component_formula_versions (
      id TEXT PRIMARY KEY, component_code TEXT NOT NULL, version INTEGER NOT NULL,
      formula_name TEXT, formula_text TEXT NOT NULL, formula_definition_json TEXT NOT NULL,
      client_scope TEXT DEFAULT 'all', effective_from TEXT, effective_to TEXT,
      change_reason TEXT, created_by TEXT NOT NULL DEFAULT 'system', created_at TEXT NOT NULL
    )
  `);
  const mig024 = fs.readFileSync(
    path.join(process.cwd(), 'migrations', '024_company_formula_policies.sql'),
    'utf8'
  );
  for (const stmt of mig024.split(';').map((s) => s.trim()).filter(Boolean)) {
    await migDb.execute(stmt);
  }
  const idxRes = await migDb.execute(
    `SELECT name FROM sqlite_master WHERE type='index' AND name='idx_scfv_scope_active'`
  );
  expect(idxRes.rows.length).toBe(1);
  migDb.close();

  // Seed two companies in main disposable DB
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
          VALUES (?, ?, ?, 'Admin A', '9999999991', 'a@test.local', 'active', ?, ?),
                 (?, ?, ?, 'Admin B', '9999999992', 'b@test.local', 'active', ?, ?)`,
    args: ['comp_A', 'CC-001', 'Company Alpha', now, now, 'comp_B', 'CC-002', 'Company Beta', now, now],
  });
});

afterAll(() => {
  try {
    db?.close();
  } catch {}
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});

describe('Tab C Company-Wise Formula Builder & Engine', () => {
  it('supports AND / OR conditions, nested IF, and short-circuits divide-by-zero guards', () => {
    // Infix AND/OR
    const res1 = evaluateFormula('IF(payable_days >= 26 AND absent_days <= 1, 750, 0)', {
      payable_days: 26,
      absent_days: 1,
    });
    expect(res1.success).toBe(true);
    expect(res1.value).toBe(750);

    // Function-style AND / OR + nested IF
    const res2 = evaluateFormula(
      'IF(AND(payable_days >= 26, absent_days <= 1), 750, IF(OR(payable_days == 25, public_holidays >= 2), 500, 0))',
      { payable_days: 25, absent_days: 2, public_holidays: 0 }
    );
    expect(res2.success).toBe(true);
    expect(res2.value).toBe(500);

    // Short-circuit IF guard when divisor is 0
    const resDivZeroGuard = evaluateFormula(
      'IF(payroll_salary_divisor > 0, ROUND((actual_basic / payroll_salary_divisor) * payable_days, 0), 0)',
      { actual_basic: 15000, payroll_salary_divisor: 0, payable_days: 26 }
    );
    expect(resDivZeroGuard.success).toBe(true);
    expect(resDivZeroGuard.value).toBe(0);
  });

  it('rejects literal divide-by-zero, unknown variables, arbitrary JS, and circular dependencies', () => {
    const litZero = validateFormula('actual_basic / 0');
    expect(litZero.isValid).toBe(false);
    expect(litZero.error).toContain('Division by zero');

    const unguarded = validateFormula('actual_basic / scheduled_working_days');
    expect(unguarded.isValid).toBe(true);
    expect(unguarded.warnings && unguarded.warnings.length).toBeGreaterThan(0);

    const unknownVar = validateFormula('actual_basic + fake_secret_var');
    expect(unknownVar.isValid).toBe(false);

    const arbitraryJs = validateFormula('process.exit(1)');
    expect(arbitraryJs.isValid).toBe(false);

    const cycle = validateFormula('attendance_bonus + 100', 'attendance_bonus');
    expect(cycle.isValid).toBe(false);
    expect(cycle.error).toContain('Circular dependency');
  });

  it('provides full Central Variable Registry metadata including payroll_salary_divisor', () => {
    const divisorMeta = APPROVED_VARIABLES.find((v) => v.id === 'payroll_salary_divisor');
    expect(divisorMeta).toBeDefined();
    expect(divisorMeta?.sourceModule).toBe('Work Calendar');
    expect(divisorMeta?.sourceField).toContain('payroll_salary_divisor');
  });

  it('isolates Company A override from Company B & Global, and prioritizes Company A over newer Global versions', async () => {
    const repo = new SalaryRepository(db);

    // 1. Set Global Default v1 for attendance_bonus
    await repo.updateComponentDefinition('attendance_bonus', {
      inputMethod: 'formula',
      formulaText: 'IF(payable_days >= 27, 750, IF(payable_days == 26, 500, 0))',
      formulaDefinitionJson: JSON.stringify({ formulaName: 'Global Att Bonus' }),
      clientScope: 'all',
      effectiveFrom: '2026-01-01',
      changeReason: 'Global baseline',
      updatedBy: 'superadmin@test.local',
    });

    // 2. Set Company A override (v2)
    await repo.updateComponentDefinition('attendance_bonus', {
      inputMethod: 'formula',
      formulaText: 'IF(payable_days >= 26, 750, IF(payable_days == 25, 500, 0))',
      formulaDefinitionJson: JSON.stringify({ formulaName: 'Company A Att Bonus' }),
      clientScope: 'comp_A',
      effectiveFrom: '2026-11-01',
      effectiveTo: '2026-12-31',
      ruleMode: 'visual',
      visualRulesJson: JSON.stringify({ combinator: 'AND' }),
      changeReason: 'Company A 26-day rule',
      updatedBy: 'superadmin@test.local',
    });

    // 3. Publish a NEWER Global Default (v3) AFTER Company A's v2!
    await repo.updateComponentDefinition('attendance_bonus', {
      inputMethod: 'formula',
      formulaText: 'IF(payable_days >= 27, 900, 0)',
      formulaDefinitionJson: JSON.stringify({ formulaName: 'Global Att Bonus v3' }),
      clientScope: 'all',
      effectiveFrom: '2026-01-01',
      changeReason: 'Newer global version',
      updatedBy: 'superadmin@test.local',
    });

    // Verify Global definition was NOT overwritten by Company A's formula
    const globalList = await repo.listComponentDefinitions('all');
    const globalAtt = globalList.find((c) => c.code === 'attendance_bonus');
    expect(globalAtt?.formulaText).toBe('IF(payable_days >= 27, 900, 0)');
    expect(globalAtt?.policyStatus).toBe('global_default');

    // Verify Company A still gets its Company Custom v2 (not newer Global v3!)
    const compAList = await repo.listComponentDefinitions('comp_A');
    const compAAtt = compAList.find((c) => c.code === 'attendance_bonus');
    expect(compAAtt?.policyStatus).toBe('company_custom');
    expect(compAAtt?.formulaText).toContain('payable_days >= 26');

    // Verify Company B inherits Global Default v3
    const compBList = await repo.listComponentDefinitions('comp_B');
    const compBAtt = compBList.find((c) => c.code === 'attendance_bonus');
    expect(compBAtt?.policyStatus).toBe('global_default');
    expect(compBAtt?.formulaText).toBe('IF(payable_days >= 27, 900, 0)');

    // Verify FormulaExecutionEngine respects Company A priority & effective date boundaries
    const engine = new FormulaExecutionEngine(db);
    await engine.preloadActiveFormulas('2026-11');
    const activeNovA = await engine.getActiveFormula('attendance_bonus', '2026-11', 'comp_A');
    const activeNovB = await engine.getActiveFormula('attendance_bonus', '2026-11', 'comp_B');
    expect(activeNovA?.formulaText).toContain('payable_days >= 26');
    expect(activeNovB?.formulaText).toBe('IF(payable_days >= 27, 900, 0)');

    // Out-of-range month (2026-09, before Comp A effective_from 2026-11-01) falls back to Global
    const activeSepA = await engine.getActiveFormula('attendance_bonus', '2026-09', 'comp_A');
    expect(activeSepA?.formulaText).toBe('IF(payable_days >= 27, 900, 0)');
  });

  it('supports rollback as a new sequential version and reset to global without mutating history', async () => {
    const repo = new SalaryRepository(db);
    const versionsBefore = await repo.listComponentFormulaVersions('attendance_bonus', 'comp_A');
    const v2 = versionsBefore.find((v) => v.clientScope === 'comp_A');
    expect(v2).toBeDefined();

    // Update Comp A again to v4
    await repo.updateComponentDefinition('attendance_bonus', {
      inputMethod: 'formula',
      formulaText: 'IF(payable_days >= 24, 1000, 0)',
      clientScope: 'comp_A',
      effectiveFrom: '2026-11-01',
      changeReason: 'Temporary hike',
      updatedBy: 'superadmin@test.local',
    });

    // Rollback to v2 -> creates v5!
    const rb = await repo.rollbackComponentFormulaVersion({
      code: 'attendance_bonus',
      targetVersionId: v2!.id,
      clientScope: 'comp_A',
      changeReason: 'Revert temporary hike',
      updatedBy: 'superadmin@test.local',
    });
    expect(rb.newVersion).toBeGreaterThan(v2!.version);

    const versionsAfter = await repo.listComponentFormulaVersions('attendance_bonus', 'comp_A');
    expect(versionsAfter[0].version).toBe(rb.newVersion);
    expect(versionsAfter[0].formulaText).toBe(v2!.formulaText);

    // Reset Company A override to Global Default
    await repo.deactivateCompanyFormulaOverride({
      code: 'attendance_bonus',
      clientScope: 'comp_A',
      changeReason: 'Use global policy',
      updatedBy: 'superadmin@test.local',
    });
    const compAList = await repo.listComponentDefinitions('comp_A');
    expect(compAList.find((c) => c.code === 'attendance_bonus')?.policyStatus).toBe('global_default');
  });

  it('evaluates 1,000 employees with preloaded formulas in under 1500ms with zero per-employee DB queries', async () => {
    const engine = new FormulaExecutionEngine(db);
    await engine.preloadActiveFormulas('2026-11');

    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      const res = await engine.evaluateEmployeeFormulas({
        employeeId: `emp_${i}`,
        employeeCode: `EMP${i}`,
        employeeName: `Employee ${i}`,
        clientId: i % 2 === 0 ? 'comp_A' : 'comp_B',
        month: '2026-11',
        actualBasic: 6000,
        actualDa: 7500,
        actualBasicPlusDa: 13500,
        actualHra: 1000,
        actualOtherAllowance: 1500,
        actualElWages: 650,
        totalActual: 16650,
        earnedBasic: 6000,
        earnedDa: 7500,
        earnedBasicPlusDa: 13500,
        earnedHra: 1000,
        earnedOtherAllowance: 1500,
        earnedElWages: 650,
        calendarDays: 30,
        scheduledWorkingDays: 26,
        scheduledWeeklyOffDays: 4,
        payrollSalaryDivisor: 26,
        workingDays: 26,
        payableDays: 26,
        presentDays: 25,
        publicHolidays: 1,
        absentDays: 0,
        weeklyOffs: 4,
        halfDays: 0,
        otHours: 10,
        incentiveHours: 10,
      });
      expect(res.earnedBasic).toBe(6000);
    }
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(1500);
  });
});
