import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { EarningsEngine, invalidateEarningsLedgerCache } from '@/lib/salary/earningsEngine';
import { recalculateRowEarnings, type EmployeeEarnedGridRow } from '@/lib/salary/tabDRecalculator';

describe('Persistent Manual Override for Attendance Bonus & Bonus 8.33%', () => {
  let db: Client;
  let dbPath: string;

  beforeAll(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-bonus-ovr-'));
    dbPath = path.join(tmpDir, 'test.sqlite');
    db = createClient({ url: `file:${dbPath}` });

    await db.executeMultiple(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE,
        name TEXT,
        status TEXT DEFAULT 'active'
      );
      INSERT INTO client_companies (id, code, name) VALUES ('c1', 'CC-001', 'Test Co');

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
        spot_resignation_date TEXT
      );
      INSERT INTO employees (id, employee_code, name, current_client_id) VALUES
        ('emp_a', 'EMP001', 'Employee A', 'c1'),
        ('emp_b', 'EMP002', 'Employee B', 'c1');

      CREATE TABLE salary_structures (
        id TEXT PRIMARY KEY,
        employee_id TEXT,
        client_id TEXT,
        basic_paise INTEGER,
        da_paise INTEGER,
        hra_paise INTEGER,
        other_allowance_paise INTEGER,
        el_wages_paise INTEGER,
        total_actual_earnings_paise INTEGER,
        rate_per_day_paise INTEGER,
        incentive_rate_per_hour_paise INTEGER,
        effective_from TEXT,
        status TEXT,
        is_active INTEGER,
        version INTEGER
      );
      INSERT INTO salary_structures (
        id, employee_id, client_id, basic_paise, da_paise, hra_paise,
        other_allowance_paise, el_wages_paise, total_actual_earnings_paise,
        rate_per_day_paise, incentive_rate_per_hour_paise, effective_from, status, is_active, version
      ) VALUES
        ('sal_a', 'emp_a', 'c1', 1000000, 500000, 0, 0, 0, 1500000, 57700, 7200, '2026-01-01', 'active', 1, 1),
        ('sal_b', 'emp_b', 'c1', 1000000, 500000, 0, 0, 0, 1500000, 57700, 7200, '2026-01-01', 'active', 1, 1);

      CREATE TABLE salary_structure_components (
        id TEXT PRIMARY KEY,
        structure_id TEXT,
        code TEXT,
        name TEXT,
        category TEXT,
        calc_type TEXT,
        amount_paise INTEGER,
        formula_expression TEXT,
        sort_order INTEGER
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

      CREATE TABLE audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT,
        actor_email TEXT,
        action TEXT,
        entity_type TEXT,
        entity_id TEXT,
        details TEXT,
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

    await db.execute({
      sql: `INSERT INTO salary_component_definitions (
        id, code, name, category, input_method, is_overridable, description, sort_order, is_active,
        created_at, updated_at, formula_text, formula_definition_json, client_scope, effective_from, formula_version
      ) VALUES (
        'cmp_def_statutory_bonus', 'statutory_bonus', 'Bonus (8.33%)', 'earning', 'formula', 1,
        'Statutory 8.33% bonus', 8, 1, '2026-01-01', '2026-01-01',
        'ROUND(wage_base * (percentage_rate / 100), 0)',
        '{"formulaName":"Statutory Bonus (8.33%)","formulaText":"ROUND(wage_base * (percentage_rate / 100), 0)","variables":["wage_base","percentage_rate"],"bonusConfig":{"percentageRate":8.33,"wageBase":"earned_basic_da","eligibilityConditions":[{"id":"cond_1","field":"payable_days","operator":">=","value":1}],"roundingRule":"nearest","allowOverride":true}}',
        'all', '2026-01-01', 1
      )`,
      args: [],
    });

    // 26 present days in 2026-10 and 2026-11 for emp_a & emp_b (auto Attendance Bonus = 500)
    for (const m of ['2026-10', '2026-11']) {
      for (const empId of ['emp_a', 'emp_b']) {
        for (let d = 1; d <= 26; d++) {
          await db.execute({
            sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status) VALUES (?, ?, 'c1', ?, 'P')`,
            args: [`att_${m}_${empId}_${d}`, empId, `${m}-${String(d).padStart(2, '0')}`],
          });
        }
      }
    }
  });

  afterAll(() => {
    try {
      db.close();
      fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
    } catch {}
  });

  it('1-3 & 7-8: persists ₹0 and ₹500 manual overrides across refresh, re-instantiation, employees, and months', async () => {
    const engine = new EarningsEngine(db);

    // Scenario 1 & 2: Set emp_a Attendance Bonus = 0 and Bonus 8.33% = 0 in 2026-10
    await engine.saveMonthlyEarnedEntries(
      [
        {
          employeeId: 'emp_a',
          month: '2026-10',
          clientId: 'c1',
          earnedBasic: 9630,
          earnedDa: 4815,
          earnedHra: 0,
          earnedOtherAllowance: 0,
          earnedElWages: 0,
          attendanceBonus: 0,
          bonus: 0,
          isAttendanceBonusOverridden: true,
          isBonusOverridden: true,
          status: 'draft',
        },
      ],
      'admin@test.local'
    );

    invalidateEarningsLedgerCache();
    const afterZeroSave = await new EarningsEngine(db).getMonthlyEarningsLedger({
      month: '2026-10',
      clientId: 'c1',
    });

    const empA = afterZeroSave.results.find((r) => r.employeeId === 'emp_a')!;
    const empB = afterZeroSave.results.find((r) => r.employeeId === 'emp_b')!;

    expect(empA.attendanceBonus).toBe(0);
    expect(empA.isAttendanceBonusOverridden).toBe(true);
    expect(empA.bonus).toBe(0);
    expect(empA.isBonusOverridden).toBe(true);

    // Scenario 7: emp_b remains AUTO (₹500 Attendance Bonus for 26 paid days, >0 Bonus 8.33%)
    expect(empB.isAttendanceBonusOverridden).toBe(false);
    expect(empB.attendanceBonus).toBe(500);
    expect(empB.isBonusOverridden).toBe(false);
    expect(empB.bonus).toBeGreaterThan(0);

    // Scenario 8: 2026-11 for emp_a remains independent (AUTO)
    invalidateEarningsLedgerCache();
    const novLedger = await new EarningsEngine(db).getMonthlyEarningsLedger({
      month: '2026-11',
      clientId: 'c1',
    });
    const empANov = novLedger.results.find((r) => r.employeeId === 'emp_a')!;
    expect(empANov.isAttendanceBonusOverridden).toBe(false);
    expect(empANov.attendanceBonus).toBe(500);

    // Scenario 3: Set both to ₹500, save, simulate logout/login (fresh Engine + cleared cache)
    await engine.saveMonthlyEarnedEntries(
      [
        {
          employeeId: 'emp_a',
          month: '2026-10',
          clientId: 'c1',
          earnedBasic: 9630,
          earnedDa: 4815,
          earnedHra: 0,
          earnedOtherAllowance: 0,
          earnedElWages: 0,
          attendanceBonus: 500,
          bonus: 500,
          isAttendanceBonusOverridden: true,
          isBonusOverridden: true,
          status: 'submitted',
        },
      ],
      'admin@test.local'
    );

    invalidateEarningsLedgerCache();
    const freshLoginLedger = await new EarningsEngine(db).getMonthlyEarningsLedger({
      month: '2026-10',
      clientId: 'c1',
    });
    const empAFresh = freshLoginLedger.results.find((r) => r.employeeId === 'emp_a')!;
    expect(empAFresh.attendanceBonus).toBe(500);
    expect(empAFresh.bonus).toBe(500);
    expect(empAFresh.isAttendanceBonusOverridden).toBe(true);
    expect(empAFresh.isBonusOverridden).toBe(true);
    expect(empAFresh.status).toBe('submitted');
  });

  it('4-6: preserves MANUAL overrides when Basic/DA/PaidDays change and recalculates when switched to AUTO', () => {
    const baseRow: EmployeeEarnedGridRow = {
      employeeId: 'emp_a',
      employeeCode: 'EMP001',
      employeeName: 'Employee A',
      designation: 'Operator',
      department: 'Ops',
      clientId: 'c1',
      clientName: 'Test Co',
      periodDays: 31,
      totalCalendarDays: 31,
      scheduledWorkingDays: 27,
      workingDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 1,
      weeklyOffs: 4,
      halfDays: 0,
      payableDays: 26,
      otHours: 0,
      eligiblePaidDays: 26,
      applicableWorkingDays: 26,
      actualBasic: 10000,
      actualDa: 5000,
      actualBasicPlusDa: 15000,
      actualHra: 0,
      actualOther: 0,
      actualEl: 0,
      totalActual: 15000,
      incentiveHours: '',
      earnedBasic: '9630',
      earnedDa: '4815',
      earnedHra: '',
      earnedOther: '',
      earnedEl: '',
      attendanceBonus: '0',
      incentive: '',
      bonus: '0',
      isBonusOverridden: true,
      isBonusAutoCalculated: false,
      isAttendanceBonusOverridden: true,
      isAttendanceBonusAutoCalculated: false,
      status: 'draft',
      remarks: '',
      isModified: true,
      hasRecord: true,
      hasStructure: true,
      hasAttendance: true,
      warnings: [],
    };

    // Scenario 4: Change Basic and DA while Bonus 8.33% is MANUAL
    const afterBasicChange = recalculateRowEarnings(
      { ...baseRow, earnedBasic: '12000', earnedDa: '6000' },
      [],
      'earnedBasic'
    );
    expect(afterBasicChange.bonus).toBe('0');
    expect(afterBasicChange.isBonusOverridden).toBe(true);

    // Scenario 5: Change Paid Days while Attendance Bonus is MANUAL
    const afterPaidDaysChange = recalculateRowEarnings(
      { ...baseRow, payableDays: 27, eligiblePaidDays: 27 },
      []
    );
    expect(afterPaidDaysChange.attendanceBonus).toBe('0');
    expect(afterPaidDaysChange.isAttendanceBonusOverridden).toBe(true);

    // Scenario 6: Switch both back to AUTO
    const resetAtt = recalculateRowEarnings(afterPaidDaysChange, [], undefined, 'attendanceBonus');
    expect(resetAtt.isAttendanceBonusOverridden).toBe(false);
    expect(resetAtt.attendanceBonus).toBe('750');

    const resetBonus = recalculateRowEarnings(afterBasicChange, [], undefined, 'bonus');
    expect(resetBonus.isBonusOverridden).toBe(false);
    expect(resetBonus.bonus).toBe(String(Math.round(18000 * 0.0833)));
  });
});
