import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';
import { EarningsEngine } from '@/lib/salary/earningsEngine';

const SCRATCH_DB_PATH = path.resolve(
  'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\inactive_emp_exclusion_test.sqlite'
);

describe('Inactive Employee Exclusion — Ammega CC-003 October 2026 & Other Companies', () => {
  let db: Client;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.executeMultiple(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        status TEXT DEFAULT 'active'
      );
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT NOT NULL,
        name TEXT NOT NULL,
        designation TEXT,
        department TEXT,
        current_client_id TEXT,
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
        applicable_working_days REAL DEFAULT 27,
        eligible_paid_days REAL DEFAULT 27,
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

      INSERT INTO client_companies (id, name, code, status) VALUES
        ('comp_ammega', 'Ammega', 'CC-003', 'active'),
        ('comp_paharpur', 'Paharpur', 'CC-001', 'active');

      INSERT INTO payroll_company_configs (id, client_id, effective_from, is_active) VALUES
        ('pcc_paharpur', 'comp_paharpur', '2026-01-01', 1);
    `);

    // Seed 46 active Ammega employees + AME044 inactive
    for (let i = 1; i <= 47; i++) {
      const code = `AME${String(i).padStart(3, '0')}`;
      const id = `emp_a_${i}`;
      const status = i === 44 ? 'inactive' : 'active';
      await db.execute({
        sql: `INSERT INTO employees (id, employee_code, name, designation, department, current_client_id, status)
              VALUES (?, ?, ?, 'Operator', 'Ops', 'comp_ammega', ?)`,
        args: [id, code, i === 44 ? 'NAME' : `Ammega ${code}`, status],
      });
      await db.execute({
        sql: `INSERT INTO salary_structures (id, employee_id, client_id, effective_from, basic_paise, total_actual_earnings_paise, gross_salary_paise, is_active)
              VALUES (?, ?, 'comp_ammega', '2026-09-01', 1000000, 1000000, 1000000, 1)`,
        args: [`ss_a_${i}`, id],
      });
      await db.execute({
        sql: `INSERT INTO payroll_manual_deductions (id, client_id, employee_id, period, is_confirmed, approval_status)
              VALUES (?, 'comp_ammega', ?, '2026-10', 1, 'approved')`,
        args: [`pmd_a_${i}`, id],
      });
      if (i !== 44) {
        await db.execute({
          sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status)
                VALUES (?, ?, 'comp_ammega', '2026-10-01', 'P')`,
          args: [`att_a_${i}`, id],
        });
      }
    }

    // Seed 2 active Paharpur employees
    for (let i = 1; i <= 2; i++) {
      const id = `emp_p_${i}`;
      await db.execute({
        sql: `INSERT INTO employees (id, employee_code, name, designation, department, current_client_id, status)
              VALUES (?, ?, ?, 'Tech', 'Ops', 'comp_paharpur', 'active')`,
        args: [id, `PPE00${i}`, `Paharpur ${i}`],
      });
      await db.execute({
        sql: `INSERT INTO salary_structures (id, employee_id, client_id, effective_from, basic_paise, total_actual_earnings_paise, gross_salary_paise, is_active)
              VALUES (?, ?, 'comp_paharpur', '2026-09-01', 1200000, 1200000, 1200000, 1)`,
        args: [`ss_p_${i}`, id],
      });
      await db.execute({
        sql: `INSERT INTO payroll_manual_deductions (id, client_id, employee_id, period, is_confirmed, approval_status)
              VALUES (?, 'comp_paharpur', ?, '2026-09', 1, 'approved')`,
        args: [`pmd_p_${i}`, id],
      });
      await db.execute({
        sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status)
              VALUES (?, ?, 'comp_paharpur', '2026-09-01', 'P')`,
        args: [`att_p_${i}`, id],
      });
    }
  });

  afterAll(async () => {
    db.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {
      // Ignore Windows handle release delay
    }
  });

  it('excludes inactive AME044 from Ammega 2026-10 earnings ledger & payroll preview while keeping 46 active employees', async () => {
    const earningsEngine = new EarningsEngine(db);
    const ledger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-10',
      clientId: 'comp_ammega',
    });
    expect(ledger.results).toHaveLength(46);
    expect(ledger.results.some((r) => r.employeeCode === 'AME044')).toBe(false);

    const payrollEngine = new PayrollProcessingEngine(db);
    const preview = await payrollEngine.previewCompanyPayroll({
      clientId: 'comp_ammega',
      period: '2026-10',
    });

    expect(preview.rows).toHaveLength(46);
    expect(preview.rows.some((r) => r.employeeCode === 'AME044')).toBe(false);
    expect(preview.summary.totalEmployees).toBe(46);
    expect(preview.summary.withValidAttendance).toBe(46);
    expect(preview.summary.blockedByReason.attendanceMissing).toBe(0);
    expect(preview.summary.deductionCompletion.earningsComplete).toBe(46);
    expect(preview.summary.deductionCompletion.deductionsComplete).toBe(46);
    expect(preview.summary.deductionCompletion.pendingConfirmations).toBe(0);
    // Still blocked solely by missing Ammega payroll_company_configs
    expect(preview.summary.deductionCompletion.validationErrors).toBe(46);
    expect(preview.summary.deductionCompletion.netPayReady).toBe(0);
  });

  it('preserves AME044 historical records and leaves Paharpur employee selection unchanged', async () => {
    const ame044 = (await db.execute("SELECT status FROM employees WHERE employee_code = 'AME044'")).rows[0];
    expect(ame044.status).toBe('inactive');
    const ss044 = (await db.execute("SELECT COUNT(*) as cnt FROM salary_structures WHERE employee_id = 'emp_a_44'")).rows[0];
    expect(Number(ss044.cnt)).toBe(1);

    const payrollEngine = new PayrollProcessingEngine(db);
    const paharpur = await payrollEngine.previewCompanyPayroll({
      clientId: 'comp_paharpur',
      period: '2026-09',
    });
    expect(paharpur.rows).toHaveLength(2);
    expect(paharpur.summary.readyCount).toBe(2);
  });
});
