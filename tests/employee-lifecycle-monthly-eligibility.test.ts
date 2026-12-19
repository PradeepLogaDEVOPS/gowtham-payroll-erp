import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';
import { EarningsEngine, isEmployeeEligibleForPayrollPeriod } from '@/lib/salary/earningsEngine';

const SCRATCH_DB_PATH = path.resolve(
  'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\emp_lifecycle_eligibility_test.sqlite'
);

describe('Date-Based Monthly Employee Eligibility (DOJ & Relieving Date)', () => {
  let db: Client;
  let payrollEngine: PayrollProcessingEngine;
  let earningsEngine: EarningsEngine;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.executeMultiple(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT DEFAULT 'active'
      );
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT NOT NULL,
        name TEXT NOT NULL,
        designation TEXT,
        department TEXT,
        current_client_id TEXT NOT NULL,
        status TEXT DEFAULT 'active',
        date_of_joining TEXT,
        relieving_date TEXT,
        spot_resignation_date TEXT
      );
      CREATE TABLE salary_structures (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        effective_from TEXT NOT NULL,
        basic_paise INTEGER DEFAULT 0,
        da_paise INTEGER DEFAULT 0,
        hra_paise INTEGER DEFAULT 0,
        other_allowance_paise INTEGER DEFAULT 0,
        el_wages_paise INTEGER DEFAULT 0,
        total_actual_earnings_paise INTEGER DEFAULT 0,
        gross_salary_paise INTEGER DEFAULT 0,
        rate_per_day_paise INTEGER DEFAULT 0,
        incentive_rate_per_hour_paise INTEGER DEFAULT 0,
        version INTEGER DEFAULT 1,
        is_active INTEGER DEFAULT 1
      );
      CREATE TABLE daily_attendance (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        client_id TEXT,
        date TEXT NOT NULL,
        status TEXT NOT NULL,
        in_time TEXT,
        out_time TEXT,
        is_next_day INTEGER DEFAULT 0,
        working_hours REAL DEFAULT 8,
        regular_hours REAL DEFAULT 8,
        ot_hours REAL DEFAULT 0,
        approved_ot_hours REAL DEFAULT 0
      );
      CREATE TABLE monthly_earnings_records (
        id TEXT PRIMARY KEY,
        month TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        client_id TEXT,
        actual_basic_paise INTEGER DEFAULT 0,
        actual_da_paise INTEGER DEFAULT 0,
        actual_hra_paise INTEGER DEFAULT 0,
        actual_other_allowance_paise INTEGER DEFAULT 0,
        actual_el_wages_paise INTEGER DEFAULT 0,
        total_actual_earnings_paise INTEGER DEFAULT 0,
        applicable_working_days REAL DEFAULT 26,
        eligible_paid_days REAL DEFAULT 26,
        earned_basic_paise INTEGER DEFAULT 0,
        earned_da_paise INTEGER DEFAULT 0,
        earned_hra_paise INTEGER DEFAULT 0,
        earned_other_allowance_paise INTEGER DEFAULT 0,
        earned_el_wages_paise INTEGER DEFAULT 0,
        attendance_bonus_paise INTEGER DEFAULT 0,
        incentive_paise INTEGER DEFAULT 0,
        bonus_paise INTEGER DEFAULT 0,
        total_earnings_paise INTEGER DEFAULT 0,
        status TEXT DEFAULT 'draft',
        remarks TEXT,
        rate_per_day_paise INTEGER DEFAULT 0,
        incentive_rate_per_hour_paise INTEGER DEFAULT 0,
        incentive_hours REAL DEFAULT 0,
        formula_versions_json TEXT,
        calculation_details_json TEXT,
        is_bonus_overridden INTEGER DEFAULT 0,
        is_incentive_overridden INTEGER DEFAULT 0,
        is_attendance_bonus_overridden INTEGER DEFAULT 0,
        is_other_allowance_overridden INTEGER DEFAULT 0
      );
      CREATE TABLE salary_component_definitions (
        id TEXT PRIMARY KEY,
        client_id TEXT,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT,
        calc_type TEXT,
        formula_expression TEXT,
        is_active INTEGER DEFAULT 1,
        sort_order INTEGER DEFAULT 0
      );
      CREATE TABLE salary_component_formula_versions (
        id TEXT PRIMARY KEY,
        component_code TEXT NOT NULL,
        version INTEGER DEFAULT 1,
        formula_name TEXT,
        formula_text TEXT,
        formula_definition_json TEXT,
        client_scope TEXT,
        is_active INTEGER DEFAULT 1,
        effective_from TEXT,
        effective_to TEXT,
        created_at TEXT
      );
      CREATE TABLE company_work_calendar_configs (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        month TEXT,
        weekly_off_days_json TEXT,
        is_active INTEGER DEFAULT 1
      );
      CREATE TABLE company_work_calendar_holidays (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        date TEXT NOT NULL,
        name TEXT
      );
      CREATE TABLE payroll_company_configs (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        effective_from TEXT NOT NULL,
        effective_to TEXT,
        is_active INTEGER DEFAULT 1,
        emp_pf_percent REAL DEFAULT 12,
        emp_pf_base TEXT DEFAULT 'earned_basic_da',
        emp_esi_percent REAL DEFAULT 0.75,
        emp_esi_gross_limit_paise INTEGER DEFAULT 2100000,
        emp_esi_base TEXT DEFAULT 'total_earnings',
        pt_slabs_json TEXT DEFAULT '[]',
        canteen_slabs_json TEXT DEFAULT '[]',
        empr_pf_percent REAL DEFAULT 13,
        empr_pf_cap_paise INTEGER DEFAULT 1500000,
        empr_esi_percent REAL DEFAULT 3.25,
        empr_esi_gross_limit_paise INTEGER DEFAULT 2100000,
        service_charge_slabs_json TEXT DEFAULT '[]',
        empr_uniform_min_days INTEGER DEFAULT 0,
        empr_uniform_amount_paise INTEGER DEFAULT 0,
        rounding_method TEXT DEFAULT 'nearest'
      );
      CREATE TABLE payroll_manual_deductions (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        period TEXT NOT NULL,
        uniform_paise INTEGER DEFAULT 0,
        advance_paise INTEGER DEFAULT 0,
        room_paise INTEGER DEFAULT 0,
        lwf_paise INTEGER DEFAULT 0,
        employer_lwf_paise INTEGER DEFAULT 0,
        canteen_override_paise INTEGER,
        canteen_override_reason TEXT,
        is_confirmed INTEGER DEFAULT 0,
        source TEXT,
        reason TEXT,
        approval_status TEXT DEFAULT 'pending'
      );
      CREATE TABLE payroll_runs (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        payroll_period TEXT NOT NULL,
        status TEXT NOT NULL,
        submitted_by TEXT
      );

      INSERT INTO client_companies (id, code, name, status) VALUES ('comp_p', 'CC-001', 'Paharpur', 'active');
      INSERT INTO payroll_company_configs (id, client_id, effective_from, is_active) VALUES ('pcc_p', 'comp_p', '2026-01-01', 1);

      -- 1. Relieved before Oct (2026-09-30) -> eligible in 2026-09, excluded in 2026-10
      INSERT INTO employees (id, employee_code, name, current_client_id, status, date_of_joining, relieving_date)
      VALUES ('e_left_sep', 'PPE002', 'Left Sept', 'comp_p', 'relieved', '2023-06-15', '2026-09-30');

      -- 2. Relieved mid-Oct (2026-10-15) -> eligible in 2026-10, excluded in 2026-11
      INSERT INTO employees (id, employee_code, name, current_client_id, status, date_of_joining, relieving_date)
      VALUES ('e_left_oct', 'PPE010', 'Left Mid Oct', 'comp_p', 'relieved', '2024-01-01', '2026-10-15');

      -- 3. Newly joined mid-Oct (2026-10-15) -> eligible in 2026-10
      INSERT INTO employees (id, employee_code, name, current_client_id, status, date_of_joining)
      VALUES ('e_join_oct', 'PPE160', 'Joined Oct', 'comp_p', 'active', '2026-10-15');

      -- 4. Future joiner (2026-11-01) -> excluded in 2026-10, eligible in 2026-11
      INSERT INTO employees (id, employee_code, name, current_client_id, status, date_of_joining)
      VALUES ('e_join_nov', 'PPE190', 'Joined Nov', 'comp_p', 'active', '2026-11-01');

      -- 5. Active employee with 0 Oct attendance -> eligible and Blocked (Attendance Missing) in 2026-10
      INSERT INTO employees (id, employee_code, name, current_client_id, status, date_of_joining)
      VALUES ('e_active_miss', 'PPE050', 'Active Missing Att', 'comp_p', 'active', '2026-01-01');

      INSERT INTO salary_structures (id, employee_id, client_id, effective_from, basic_paise, total_actual_earnings_paise, gross_salary_paise, is_active) VALUES
        ('ss_1', 'e_left_sep', 'comp_p', '2026-09-01', 1200000, 1200000, 1200000, 1),
        ('ss_2', 'e_left_oct', 'comp_p', '2026-09-01', 1200000, 1200000, 1200000, 1),
        ('ss_3', 'e_join_oct', 'comp_p', '2026-10-15', 1200000, 1200000, 1200000, 1),
        ('ss_4', 'e_join_nov', 'comp_p', '2026-11-01', 1200000, 1200000, 1200000, 1),
        ('ss_5', 'e_active_miss', 'comp_p', '2026-09-01', 1200000, 1200000, 1200000, 1);

      INSERT INTO payroll_manual_deductions (id, client_id, employee_id, period, is_confirmed, approval_status) VALUES
        ('pmd_1', 'comp_p', 'e_left_sep', '2026-09', 1, 'approved'),
        ('pmd_2', 'comp_p', 'e_left_oct', '2026-10', 1, 'approved'),
        ('pmd_3', 'comp_p', 'e_join_oct', '2026-10', 1, 'approved'),
        ('pmd_4', 'comp_p', 'e_join_nov', '2026-11', 1, 'approved'),
        ('pmd_5', 'comp_p', 'e_active_miss', '2026-10', 1, 'approved');

      INSERT INTO daily_attendance (id, employee_id, client_id, date, status) VALUES
        ('a_sep_1', 'e_left_sep', 'comp_p', '2026-09-10', 'P'),
        ('a_oct_2', 'e_left_oct', 'comp_p', '2026-10-10', 'P'),
        ('a_oct_3', 'e_join_oct', 'comp_p', '2026-10-16', 'P'),
        ('a_nov_4', 'e_join_nov', 'comp_p', '2026-11-02', 'P');
    `);
    payrollEngine = new PayrollProcessingEngine(db);
    earningsEngine = new EarningsEngine(db);
  });

  afterAll(async () => {
    db.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {}
  });

  it('unit: isEmployeeEligibleForPayrollPeriod handles DOJ, pre-month relieving, and mid-month relieving', () => {
    expect(isEmployeeEligibleForPayrollPeriod({ status: 'relieved', date_of_joining: '2023-06-15', relieving_date: '2026-09-30' }, '2026-09')).toBe(true);
    expect(isEmployeeEligibleForPayrollPeriod({ status: 'relieved', date_of_joining: '2023-06-15', relieving_date: '2026-09-30' }, '2026-10')).toBe(false);
    expect(isEmployeeEligibleForPayrollPeriod({ status: 'relieved', date_of_joining: '2024-01-01', relieving_date: '2026-10-15' }, '2026-10')).toBe(true);
    expect(isEmployeeEligibleForPayrollPeriod({ status: 'relieved', date_of_joining: '2024-01-01', relieving_date: '2026-10-15' }, '2026-11')).toBe(false);
    expect(isEmployeeEligibleForPayrollPeriod({ status: 'active', date_of_joining: '2026-11-01' }, '2026-10')).toBe(false);
    expect(isEmployeeEligibleForPayrollPeriod({ status: 'active', date_of_joining: '2026-10-15' }, '2026-10')).toBe(true);
  });

  it('excludes Sept-relieved & Nov-joining employees from Oct preview while keeping mid-Oct relieved, mid-Oct joined, and active-missing-attendance', async () => {
    const octPreview = await payrollEngine.previewCompanyPayroll({
      clientId: 'comp_p',
      period: '2026-10',
    });

    const codes = octPreview.rows.map((r) => r.employeeCode).sort();
    // Excluded: PPE002 (relieved 2026-09-30), PPE190 (DOJ 2026-11-01)
    // Included: PPE010 (relieved 2026-10-15 -> Ready), PPE160 (DOJ 2026-10-15 -> Ready), PPE050 (active, 0 att -> Blocked)
    expect(codes).toEqual(['PPE010', 'PPE050', 'PPE160']);

    const ppe010 = octPreview.rows.find((r) => r.employeeCode === 'PPE010')!;
    const ppe160 = octPreview.rows.find((r) => r.employeeCode === 'PPE160')!;
    const ppe050 = octPreview.rows.find((r) => r.employeeCode === 'PPE050')!;

    expect(ppe010.validationStatus).toBe('Ready');
    expect(ppe160.validationStatus).toBe('Ready');
    expect(ppe050.validationStatus).toBe('Blocked');
    expect(ppe050.validationMessages).toContain('Attendance Missing');

    // EarningsEngine also excludes PPE002 & PPE190 in 2026-10
    const octLedger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-10',
      clientId: 'comp_p',
    });
    expect(octLedger.results.map((r) => r.employeeCode).sort()).toEqual(['PPE010', 'PPE160']);

    // September history remains intact for PPE002
    const sepLedger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: 'comp_p',
    });
    expect(sepLedger.results.map((r) => r.employeeCode)).toEqual(['PPE002']);
  });
});
