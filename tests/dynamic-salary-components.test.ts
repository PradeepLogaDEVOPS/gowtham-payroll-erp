import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  calculateEarnedVariableTransport,
  calculateEarnedWashingAllowance,
  getConfiguredComponentCodes,
  getVisibleComponentCodesFromRows,
} from '@/lib/salary/dynamicComponents';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { EarningsEngine } from '@/lib/salary/earningsEngine';

describe('Dynamic Salary Components + Earned Variable Transport & Washing Allowance', () => {
  let db: Client;
  let dbPath: string;

  beforeAll(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-dyn-sal-'));
    dbPath = path.join(tmpDir, 'test.sqlite');
    db = createClient({ url: `file:${dbPath}` });

    await db.executeMultiple(`
      CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT);
      INSERT INTO users (id, email) VALUES ('u1', 'admin@test.local');

      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE,
        name TEXT,
        status TEXT DEFAULT 'active'
      );
      INSERT INTO client_companies (id, code, name) VALUES
        ('c_alpha', 'CC-001', 'Alpha Corp'),
        ('c_beta', 'CC-002', 'Beta Corp');

      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT,
        name TEXT,
        status TEXT DEFAULT 'active',
        current_client_id TEXT,
        designation TEXT DEFAULT 'Operator',
        department TEXT DEFAULT 'Ops',
        date_of_joining TEXT,
        relieving_date TEXT,
        spot_resignation_date TEXT,
        pf_applicable INTEGER,
        esi_applicable INTEGER
      );
      INSERT INTO employees (id, employee_code, name, current_client_id) VALUES
        ('e1', 'EMP001', 'Basic Only', 'c_alpha'),
        ('e2', 'EMP002', 'Basic + HRA', 'c_alpha'),
        ('e3', 'EMP003', 'VarTrans + Washing', 'c_alpha'),
        ('e4', 'EMP004', 'Other + Conveyance', 'c_beta');

      CREATE TABLE salary_structures (
        id TEXT PRIMARY KEY,
        employee_id TEXT,
        client_id TEXT,
        salary_type TEXT,
        base_rate_paise INTEGER,
        gross_salary_paise INTEGER,
        basic_paise INTEGER,
        da_paise INTEGER,
        hra_paise INTEGER,
        other_allowance_paise INTEGER,
        el_wages_paise INTEGER,
        total_actual_earnings_paise INTEGER,
        rate_per_day_paise INTEGER,
        incentive_rate_per_hour_paise INTEGER,
        total_deductions_paise INTEGER,
        net_salary_paise INTEGER,
        employer_cost_paise INTEGER,
        effective_from TEXT,
        effective_from_date TEXT,
        effective_to TEXT,
        status TEXT,
        is_active INTEGER,
        version INTEGER,
        remarks TEXT,
        approved_by TEXT,
        created_at TEXT,
        updated_at TEXT
      );

      CREATE TABLE salary_structure_components (
        id TEXT PRIMARY KEY,
        structure_id TEXT,
        code TEXT,
        name TEXT,
        category TEXT,
        calc_type TEXT,
        amount_paise INTEGER,
        percentage REAL,
        base_component_code TEXT,
        formula_expression TEXT,
        is_attendance_dependent INTEGER,
        is_statutory INTEGER,
        sort_order INTEGER
      );

      CREATE TABLE salary_revisions (
        id TEXT PRIMARY KEY,
        structure_id TEXT,
        employee_id TEXT,
        client_id TEXT,
        revision_number INTEGER,
        effective_date TEXT,
        previous_gross_paise INTEGER,
        new_gross_paise INTEGER,
        previous_components_json TEXT,
        new_components_json TEXT,
        reason TEXT,
        changed_by TEXT,
        created_at TEXT
      );

      CREATE TABLE company_work_calendar_configs (
        id TEXT PRIMARY KEY,
        client_id TEXT,
        month TEXT,
        weekly_off_weekdays_json TEXT,
        holiday_dates_json TEXT,
        payroll_salary_divisor REAL,
        updated_at TEXT
      );

      CREATE TABLE company_work_calendar_holidays (
        id TEXT PRIMARY KEY,
        client_id TEXT,
        month TEXT,
        holiday_date TEXT,
        name TEXT
      );

      CREATE TABLE daily_attendance (
        id TEXT PRIMARY KEY,
        employee_id TEXT,
        client_id TEXT,
        date TEXT,
        status TEXT,
        in_time TEXT,
        out_time TEXT,
        is_next_day INTEGER DEFAULT 0,
        working_hours REAL DEFAULT 8,
        regular_hours REAL DEFAULT 8,
        ot_hours REAL DEFAULT 0,
        approved_ot_hours REAL DEFAULT 0
      );

      CREATE TABLE salary_component_definitions (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE,
        name TEXT,
        category TEXT,
        input_method TEXT,
        is_overridable INTEGER,
        description TEXT,
        sort_order INTEGER,
        is_active INTEGER,
        created_at TEXT,
        updated_at TEXT,
        formula_text TEXT,
        formula_definition_json TEXT,
        client_scope TEXT,
        effective_from TEXT,
        effective_to TEXT,
        formula_version INTEGER DEFAULT 1
      );

      CREATE TABLE salary_component_formula_versions (
        id TEXT PRIMARY KEY,
        component_code TEXT,
        version INTEGER,
        formula_text TEXT,
        formula_definition_json TEXT,
        client_scope TEXT,
        effective_from TEXT,
        effective_to TEXT,
        created_at TEXT
      );

      CREATE TABLE monthly_earnings_records (
        id TEXT PRIMARY KEY,
        month TEXT,
        employee_id TEXT,
        client_id TEXT,
        actual_basic_paise INTEGER,
        actual_da_paise INTEGER,
        actual_hra_paise INTEGER,
        actual_other_allowance_paise INTEGER,
        actual_el_wages_paise INTEGER,
        total_actual_earnings_paise INTEGER,
        rate_per_day_paise INTEGER,
        incentive_rate_per_hour_paise INTEGER,
        incentive_hours REAL,
        applicable_working_days REAL,
        eligible_paid_days REAL,
        earned_basic_paise INTEGER,
        earned_da_paise INTEGER,
        earned_hra_paise INTEGER,
        earned_other_allowance_paise INTEGER,
        earned_el_wages_paise INTEGER,
        attendance_bonus_paise INTEGER,
        incentive_paise INTEGER,
        bonus_paise INTEGER,
        total_earnings_paise INTEGER,
        status TEXT,
        remarks TEXT,
        created_by TEXT,
        created_at TEXT,
        updated_at TEXT,
        formula_versions_json TEXT,
        calculation_details_json TEXT,
        is_bonus_overridden INTEGER,
        is_incentive_overridden INTEGER,
        is_attendance_bonus_overridden INTEGER,
        is_other_allowance_overridden INTEGER,
        UNIQUE(month, employee_id)
      );
    `);

    // Give e1..e4 26 present days in 2026-10 (31 calendar days)
    for (const [empId, clientId] of [
      ['e1', 'c_alpha'],
      ['e2', 'c_alpha'],
      ['e3', 'c_alpha'],
      ['e4', 'c_beta'],
    ]) {
      for (let d = 1; d <= 26; d++) {
        const dayStr = `2026-10-${String(d).padStart(2, '0')}`;
        await db.execute({
          sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, ot_hours) VALUES (?, ?, ?, ?, 'P', 0)`,
          args: [`att_${empId}_${d}`, empId, clientId, dayStr],
        });
      }
    }
  });

  afterAll(async () => {
    try {
      db.close();
      fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
    } catch {}
  });

  it('calculates Earned Variable Transport & Washing Allowance using actual month calendar days', () => {
    // October 2026 (31 days): =(G4/31)*J4 and =ROUND((H4/31)*J4,0)
    expect(calculateEarnedVariableTransport(1550, 31, 26)).toBe(1300);
    expect(calculateEarnedVariableTransport(1000, 31, 26)).toBe(838.71);
    expect(calculateEarnedWashingAllowance(620, 31, 26)).toBe(520);
    expect(calculateEarnedWashingAllowance(500, 31, 26)).toBe(419);

    // February 2026 (28 days) & November 2026 (30 days)
    expect(calculateEarnedVariableTransport(1400, 28, 24)).toBe(1200);
    expect(calculateEarnedWashingAllowance(700, 28, 24)).toBe(600);
    expect(calculateEarnedVariableTransport(1500, 30, 25)).toBe(1250);
    expect(calculateEarnedWashingAllowance(600, 30, 25)).toBe(500);

    // Zero / edge guards
    expect(calculateEarnedVariableTransport(0, 31, 26)).toBe(0);
    expect(calculateEarnedWashingAllowance(500, 31, 0)).toBe(0);
  });

  it('resolves per-employee dynamic component visibility and isolates multi-company columns', () => {
    const legacyFiveZeroHra = getConfiguredComponentCodes({
      basic_paise: 1000000,
      da_paise: 500000,
      hra_paise: 0,
      other_allowance_paise: 0,
      el_wages_paise: 0,
      components: [
        { code: 'basic', amount_paise: 1000000 },
        { code: 'da', amount_paise: 500000 },
        { code: 'hra', amount_paise: 0 },
        { code: 'other_allowance', amount_paise: 0 },
        { code: 'el_wages', amount_paise: 0 },
      ],
    });
    expect(legacyFiveZeroHra).toEqual(['basic', 'da']);

    const betaVisible = getVisibleComponentCodesFromRows([
      { configuredComponents: ['basic', 'da', 'other_allowance', 'conveyance'] },
    ]);
    expect(betaVisible).toEqual(['basic', 'da', 'other_allowance', 'conveyance']);
    expect(betaVisible).not.toContain('hra');
    expect(betaVisible).not.toContain('variable_transport');
    expect(betaVisible).not.toContain('washing_allowance');
  });

  it('persists dynamic components, calculates earned amounts once without double-counting, and preserves totals', async () => {
    const repo = new SalaryRepository(db);

    await repo.createStructure({
      employeeId: 'e1',
      clientId: 'c_alpha',
      effectiveFrom: '2026-10-01',
      components: [
        { code: 'basic', name: 'Basic', category: 'earning', calcType: 'fixed', amountPaise: 1000000, formulaExpression: 'configured', sortOrder: 1 },
        { code: 'da', name: 'DA', category: 'earning', calcType: 'fixed', amountPaise: 500000, formulaExpression: 'configured', sortOrder: 2 },
      ],
    });

    await repo.createStructure({
      employeeId: 'e2',
      clientId: 'c_alpha',
      effectiveFrom: '2026-10-01',
      components: [
        { code: 'basic', name: 'Basic', category: 'earning', calcType: 'fixed', amountPaise: 1000000, formulaExpression: 'configured', sortOrder: 1 },
        { code: 'da', name: 'DA', category: 'earning', calcType: 'fixed', amountPaise: 500000, formulaExpression: 'configured', sortOrder: 2 },
        { code: 'hra', name: 'HRA', category: 'earning', calcType: 'fixed', amountPaise: 300000, formulaExpression: 'configured', sortOrder: 3 },
      ],
    });

    await repo.createStructure({
      employeeId: 'e3',
      clientId: 'c_alpha',
      effectiveFrom: '2026-10-01',
      components: [
        { code: 'basic', name: 'Basic', category: 'earning', calcType: 'fixed', amountPaise: 1000000, formulaExpression: 'configured', sortOrder: 1 },
        { code: 'da', name: 'DA', category: 'earning', calcType: 'fixed', amountPaise: 500000, formulaExpression: 'configured', sortOrder: 2 },
        { code: 'variable_transport', name: 'Variable Transport Allowance', category: 'earning', calcType: 'formula', amountPaise: 155000, formulaExpression: 'configured', sortOrder: 4 },
        { code: 'washing_allowance', name: 'Washing Allowance', category: 'earning', calcType: 'formula', amountPaise: 62000, formulaExpression: 'configured', sortOrder: 5 },
      ],
    });

    await repo.createStructure({
      employeeId: 'e4',
      clientId: 'c_beta',
      effectiveFrom: '2026-10-01',
      components: [
        { code: 'basic', name: 'Basic', category: 'earning', calcType: 'fixed', amountPaise: 800000, formulaExpression: 'configured', sortOrder: 1 },
        { code: 'da', name: 'DA', category: 'earning', calcType: 'fixed', amountPaise: 400000, formulaExpression: 'configured', sortOrder: 2 },
        { code: 'other_allowance', name: 'Other Allowance', category: 'earning', calcType: 'fixed', amountPaise: 200000, formulaExpression: 'configured', sortOrder: 6 },
        { code: 'conveyance', name: 'Conveyance Allowance', category: 'earning', calcType: 'fixed', amountPaise: 90000, formulaExpression: 'configured', sortOrder: 8 },
      ],
    });

    const alphaList = await repo.listStructures({ clientId: 'c_alpha' });
    expect(alphaList.structures.length).toBe(3);
    const s3 = alphaList.structures.find((s) => s.employee_id === 'e3')!;
    expect(s3.configured_components).toEqual(['basic', 'da', 'variable_transport', 'washing_allowance']);
    expect(s3.variable_transport_paise).toBe(155000);
    expect(s3.washing_allowance_paise).toBe(62000);
    expect(s3.total_actual_earnings_paise).toBe(1717000); // 10000 + 5000 + 1550 + 620 = 17170

    const engine = new EarningsEngine(db);
    const alphaLedger = await engine.getMonthlyEarningsLedger({ month: '2026-10', clientId: 'c_alpha' });
    const r3 = alphaLedger.results.find((r) => r.employeeId === 'e3')!;
    expect(r3.configuredComponents).toEqual(['basic', 'da', 'variable_transport', 'washing_allowance']);
    expect(r3.actualVariableTransport).toBe(1550);
    expect(r3.actualWashingAllowance).toBe(620);
    expect(r3.totalActualEarnings).toBe(17170);
    expect(r3.earnedVariableTransport).toBe(1300); // (1550 / 31) * 26
    expect(r3.earnedWashingAllowance).toBe(520); // ROUND((620 / 31) * 26, 0)
    expect(r3.totalEarnedSalary).toBe(
      r3.earnedBasic + r3.earnedDa + r3.earnedHra + 1300 + 520 + r3.earnedOtherAllowance + r3.earnedElWages + (r3.earnedConveyance || 0)
    );

    const betaLedger = await engine.getMonthlyEarningsLedger({ month: '2026-10', clientId: 'c_beta' });
    const betaCols = getVisibleComponentCodesFromRows(betaLedger.results);
    expect(betaCols).toEqual(['basic', 'da', 'other_allowance', 'conveyance']);
  });
});
