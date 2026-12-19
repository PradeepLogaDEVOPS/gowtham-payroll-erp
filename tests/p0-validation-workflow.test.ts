import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';

const SCRATCH_DB_PATH = path.resolve(
  'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\p0_validation_workflow_test.sqlite'
);

describe('P0-B: Payroll Validation Workflow & Structured Error Reporting', () => {
  let db: Client;
  let engine: PayrollProcessingEngine;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.executeMultiple(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT,
        display_name TEXT,
        email TEXT
      );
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
        spot_resignation_date TEXT,
        bank_account_no TEXT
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
        payroll_period TEXT NOT NULL,
        client_id TEXT NOT NULL,
        status TEXT NOT NULL,
        total_gross_paise INTEGER DEFAULT 0,
        total_earned_gross_paise INTEGER DEFAULT 0,
        total_deductions_paise INTEGER DEFAULT 0,
        total_net_payable_paise INTEGER DEFAULT 0,
        total_employer_cost_paise INTEGER DEFAULT 0,
        employee_count INTEGER DEFAULT 0,
        submitted_by TEXT,
        submitted_at TEXT,
        approved_by TEXT,
        approved_at TEXT,
        finalized_by TEXT,
        finalized_at TEXT,
        locked_by TEXT,
        locked_at TEXT,
        paid_by TEXT,
        paid_at TEXT,
        validation_summary_json TEXT,
        snapshot_hash TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE payroll_employee_details (
        id TEXT PRIMARY KEY,
        payroll_run_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        structure_id TEXT,
        fixed_gross_paise INTEGER DEFAULT 0,
        earned_gross_paise INTEGER DEFAULT 0,
        total_deductions_paise INTEGER DEFAULT 0,
        net_payable_paise INTEGER DEFAULT 0,
        employer_cost_paise INTEGER DEFAULT 0,
        present_days REAL DEFAULT 0,
        absent_days REAL DEFAULT 0,
        half_days REAL DEFAULT 0,
        paid_leaves REAL DEFAULT 0,
        weekly_offs REAL DEFAULT 0,
        holidays REAL DEFAULT 0,
        payable_days REAL DEFAULT 0,
        ot_hours REAL DEFAULT 0,
        snapshot_json TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE payroll_approvals (
        id TEXT PRIMARY KEY,
        payroll_run_id TEXT NOT NULL,
        action TEXT NOT NULL,
        from_status TEXT,
        to_status TEXT NOT NULL,
        performed_by TEXT NOT NULL,
        performed_at TEXT NOT NULL,
        remarks TEXT,
        calculation_version TEXT
      );

      INSERT INTO client_companies (id, code, name, status) VALUES ('comp_v', 'CC-V', 'ValCo', 'active');
      INSERT INTO payroll_company_configs (id, client_id, effective_from, is_active) VALUES ('cfg_v', 'comp_v', '2026-01-01', 1);
      INSERT INTO employees (id, employee_code, name, designation, department, current_client_id, status) VALUES
        ('e_v1', 'VAL001', 'Alice', 'Tech', 'Ops', 'comp_v', 'active'),
        ('e_v2', 'VAL002', 'Bob', 'Tech', 'Ops', 'comp_v', 'active');
      INSERT INTO salary_structures (id, employee_id, client_id, effective_from, basic_paise, total_actual_earnings_paise, gross_salary_paise, is_active) VALUES
        ('ss_v1', 'e_v1', 'comp_v', '2026-09-01', 1200000, 1200000, 1200000, 1),
        ('ss_v2', 'e_v2', 'comp_v', '2026-09-01', 1200000, 1200000, 1200000, 1);
      INSERT INTO daily_attendance (id, employee_id, client_id, date, status) VALUES
        ('att_v1', 'e_v1', 'comp_v', '2026-10-01', 'P'),
        ('att_v2', 'e_v2', 'comp_v', '2026-10-01', 'P');
      INSERT INTO payroll_manual_deductions (id, client_id, employee_id, period, is_confirmed, approval_status) VALUES
        ('pmd_v1', 'comp_v', 'e_v1', '2026-10', 1, 'approved'),
        ('pmd_v2', 'comp_v', 'e_v2', '2026-10', 0, 'pending');
    `);
    engine = new PayrollProcessingEngine(db);
  });

  afterAll(async () => {
    db.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {}
  });

  it('fails validation with structured employee errors and blocks submit/approve/finalize', async () => {
    const draft = await engine.createOrUpdateDraftPayrollRun({
      clientId: 'comp_v',
      period: '2026-10',
      userEmail: 'admin@test',
    });
    const runId = draft.runId;

    const valRes = await engine.transitionPayrollRunStatus({
      runId,
      action: 'validate',
      userId: 'sa',
      userEmail: 'admin@test',
      userRole: 'superAdmin',
    });

    expect(valRes?.toStatus).toBe('Validation Required');
    expect(valRes?.validationPassed).toBe(false);
    expect(valRes?.validationSummary?.valid).toBe(false);
    expect(valRes?.validationSummary?.employeeErrors.length).toBe(1);
    expect(valRes?.validationSummary?.employeeErrors[0].employeeCode).toBe('VAL002');
    expect(valRes?.validationSummary?.employeeErrors[0].messages[0]).toContain('Manual deductions');

    // Submit, approve, finalize must all be blocked
    await expect(
      engine.transitionPayrollRunStatus({
        runId,
        action: 'submit',
        userId: 'sa',
        userEmail: 'admin@test',
        userRole: 'superAdmin',
      })
    ).rejects.toThrow(/Validated before submission/i);
  });

  it('passes validation once confirmations are complete and allows submit -> approve -> finalize', async () => {
    await db.execute({
      sql: `UPDATE payroll_manual_deductions SET is_confirmed = 1, approval_status = 'approved' WHERE employee_id = 'e_v2'`,
      args: [],
    });

    const snap = await engine.getPayrollRunSnapshot({ clientId: 'comp_v', period: '2026-10' });
    const runId = snap!.run.id;

    const valRes = await engine.transitionPayrollRunStatus({
      runId,
      action: 'validate',
      userId: 'sa',
      userEmail: 'admin@test',
      userRole: 'superAdmin',
    });

    expect(valRes?.toStatus).toBe('Validated');
    expect(valRes?.validationPassed).toBe(true);
    expect(valRes?.validationSummary?.valid).toBe(true);
    expect(valRes?.validationSummary?.employeeErrors).toHaveLength(0);
    expect(valRes?.run?.employee_count).toBe(2);

    const sub = await engine.transitionPayrollRunStatus({
      runId,
      action: 'submit',
      userId: 'sa',
      userEmail: 'admin@test',
      userRole: 'superAdmin',
    });
    expect(sub?.toStatus).toBe('Submitted for Approval');

    const app = await engine.transitionPayrollRunStatus({
      runId,
      action: 'approve',
      userId: 'sa',
      userEmail: 'admin@test',
      userRole: 'superAdmin',
    });
    expect(app?.toStatus).toBe('Approved');

    const fin = await engine.transitionPayrollRunStatus({
      runId,
      action: 'finalize',
      userId: 'sa',
      userEmail: 'admin@test',
      userRole: 'superAdmin',
    });
    expect(fin?.toStatus).toBe('Finalized');
  });
});
