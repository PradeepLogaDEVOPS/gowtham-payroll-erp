import type { Client } from '@libsql/client';
import { getDatabaseClient, ensureClientPragmas } from './sqlite';

export const SCHEMA_DDL = `
-- PRAGMA configuration
PRAGMA foreign_keys = ON;

-- 1. USERS & AUTHENTICATION
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('superAdmin', 'admin', 'hrAdmin', 'operations', 'payrollFinance')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 2. USER CLIENT PERMISSIONS
CREATE TABLE IF NOT EXISTS user_client_access (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE(user_id, client_id)
);

-- 3. CLIENT COMPANIES (Target: 80+ companies)
CREATE TABLE IF NOT EXISTS client_companies (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    employee_id_prefix TEXT,
    contact_person TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    address TEXT,
    gstin TEXT,
    contract_start_date TEXT,
    contract_end_date TEXT,
    billing_details TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    default_pf_applicable INTEGER DEFAULT NULL,
    default_esi_applicable INTEGER DEFAULT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 4. CLIENT CONTRACTS (Billing models & terms)
CREATE TABLE IF NOT EXISTS client_contracts (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    contract_number TEXT UNIQUE NOT NULL,
    billing_model TEXT NOT NULL CHECK(billing_model IN ('fixed_monthly', 'per_employee', 'per_day', 'per_hour', 'cost_plus_service_charge', 'custom')),
    service_charge_percent REAL DEFAULT 0.0,
    fixed_monthly_amount_paise INTEGER DEFAULT 0,
    ot_billing_rate_multiplier REAL DEFAULT 1.0,
    start_date TEXT NOT NULL,
    end_date TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'expired', 'terminated')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 5. CENTRALIZED EMPLOYEE MASTER (36 Client Fields)
CREATE TABLE IF NOT EXISTS employees (
    id TEXT PRIMARY KEY,
    employee_code TEXT UNIQUE NOT NULL,
    old_code TEXT,
    current_client_id TEXT REFERENCES client_companies(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    gender TEXT CHECK(gender IN ('male', 'female', 'other', '')),
    date_of_birth TEXT,
    date_of_joining TEXT NOT NULL,
    father_name TEXT,
    husband_name TEXT,
    designation TEXT NOT NULL,
    department TEXT NOT NULL,
    work_location TEXT,
    mobile TEXT NOT NULL,
    email TEXT,
    pan TEXT,
    aadhar_card TEXT,
    blood_group TEXT,
    bank_account_no TEXT,
    ifsc_code TEXT,
    bank_name TEXT,
    esi_number TEXT,
    uan TEXT,
    pf_number TEXT,
    pf_applicable INTEGER DEFAULT NULL,
    esi_applicable INTEGER DEFAULT NULL,
    present_address TEXT,
    permanent_address TEXT,
    qualification TEXT,
    reporting_head TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'resigned', 'relieved', 'archived')),
    actual_gross_salary_paise INTEGER DEFAULT 0,
    notice_given_date TEXT,
    spot_resignation_date TEXT,
    relieving_date TEXT,
    reason_for_leaving TEXT,
    remarks TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 6. MANPOWER DEPLOYMENTS (Separating Employee from Client Site)
CREATE TABLE IF NOT EXISTS employee_deployments (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    location TEXT NOT NULL,
    designation TEXT NOT NULL,
    department TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'ended', 'transferred')),
    transfer_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 7. COMPANY SALARY & ATTENDANCE POLICIES
CREATE TABLE IF NOT EXISTS company_salary_policies (
    id TEXT PRIMARY KEY,
    client_id TEXT UNIQUE NOT NULL REFERENCES client_companies(id) ON DELETE CASCADE,
    salary_divisor_type TEXT NOT NULL DEFAULT 'calendar_days' CHECK(salary_divisor_type IN ('calendar_days', 'standard_26', 'standard_30', 'working_days_only', 'custom')),
    custom_divisor INTEGER DEFAULT 26,
    rounding_method TEXT NOT NULL DEFAULT 'nearest' CHECK(rounding_method IN ('nearest', 'floor', 'ceil', 'exact_paise')),
    ot_rate_multiplier REAL DEFAULT 1.0,
    ot_standard_hours_per_day REAL DEFAULT 8.0,
    pf_wage_ceiling_paise INTEGER DEFAULT 1500000,
    pf_employee_percent REAL DEFAULT 12.0,
    pf_employer_percent REAL DEFAULT 12.0,
    esi_wage_limit_paise INTEGER DEFAULT 2100000,
    esi_employee_percent REAL DEFAULT 0.75,
    esi_employer_percent REAL DEFAULT 3.25,
    pt_slabs_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 8. EMPLOYEE SALARY STRUCTURES (Independent & Versioned)
CREATE TABLE IF NOT EXISTS salary_structures (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    client_id TEXT REFERENCES client_companies(id) ON DELETE RESTRICT,
    salary_type TEXT NOT NULL CHECK(salary_type IN ('monthly_fixed', 'daily_wage', 'hourly_wage', 'monthly_rate', 'custom')),
    base_rate_paise INTEGER NOT NULL,
    gross_salary_paise INTEGER NOT NULL,
    basic_paise INTEGER NOT NULL DEFAULT 0,
    da_paise INTEGER NOT NULL DEFAULT 0,
    hra_paise INTEGER NOT NULL DEFAULT 0,
    other_allowance_paise INTEGER NOT NULL DEFAULT 0,
    el_wages_paise INTEGER NOT NULL DEFAULT 0,
    total_actual_earnings_paise INTEGER NOT NULL DEFAULT 0,
    rate_per_day_paise INTEGER NOT NULL DEFAULT 0,
    incentive_rate_per_hour_paise INTEGER NOT NULL DEFAULT 0,
    total_deductions_paise INTEGER NOT NULL DEFAULT 0,
    net_salary_paise INTEGER NOT NULL DEFAULT 0,
    employer_cost_paise INTEGER NOT NULL DEFAULT 0,
    effective_from TEXT NOT NULL,
    effective_from_date TEXT,
    effective_to TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft', 'pending_approval', 'approved', 'active', 'superseded', 'inactive', 'rejected')),
    is_active INTEGER NOT NULL DEFAULT 1,
    version INTEGER NOT NULL DEFAULT 1,
    remarks TEXT,
    approved_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 9. SALARY COMPONENTS (Normalized Earning / Deduction / Employer items)
CREATE TABLE IF NOT EXISTS salary_structure_components (
    id TEXT PRIMARY KEY,
    structure_id TEXT NOT NULL REFERENCES salary_structures(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('earning', 'deduction', 'employer_contribution')),
    calc_type TEXT NOT NULL CHECK(calc_type IN ('fixed', 'percentage', 'formula')),
    amount_paise INTEGER NOT NULL DEFAULT 0,
    percentage REAL DEFAULT 0.0,
    base_component_code TEXT,
    formula_expression TEXT,
    is_attendance_dependent INTEGER NOT NULL DEFAULT 1,
    is_statutory INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0
);

-- 9A. SALARY REVISIONS (Historical Track of Component & Gross Revisions)
CREATE TABLE IF NOT EXISTS salary_revisions (
    id TEXT PRIMARY KEY,
    structure_id TEXT NOT NULL REFERENCES salary_structures(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    client_id TEXT REFERENCES client_companies(id),
    revision_number INTEGER NOT NULL DEFAULT 1,
    effective_date TEXT NOT NULL,
    previous_gross_paise INTEGER NOT NULL DEFAULT 0,
    new_gross_paise INTEGER NOT NULL DEFAULT 0,
    previous_components_json TEXT,
    new_components_json TEXT,
    reason TEXT NOT NULL,
    changed_by TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- 9B. MONTHLY VARIABLE EARNINGS (Monthly Salary Overrides)
CREATE TABLE IF NOT EXISTS monthly_salary_inputs (
    id TEXT PRIMARY KEY,
    month TEXT NOT NULL,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    client_id TEXT REFERENCES client_companies(id) ON DELETE RESTRICT,
    component_code TEXT NOT NULL,
    master_amount_paise INTEGER NOT NULL DEFAULT 0,
    override_amount_paise INTEGER NOT NULL DEFAULT 0,
    remarks TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(month, employee_id, component_code)
);

-- 9C. SALARY COMPONENT CONFIGURATION DEFINITIONS
CREATE TABLE IF NOT EXISTS salary_component_definitions (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('earning', 'deduction', 'employer_contribution')),
    input_method TEXT NOT NULL CHECK(input_method IN ('fixed_master', 'monthly_manual', 'formula', 'attendance', 'recurring', 'monthly_override')),
    is_overridable INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 9C-2. SALARY COMPONENT FORMULA VERSIONS (Company-Wise & Global Versioning)
CREATE TABLE IF NOT EXISTS salary_component_formula_versions (
    id TEXT PRIMARY KEY,
    component_code TEXT NOT NULL,
    version INTEGER NOT NULL,
    formula_name TEXT,
    formula_text TEXT NOT NULL,
    formula_definition_json TEXT NOT NULL,
    client_scope TEXT DEFAULT 'all',
    effective_from TEXT,
    effective_to TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    rule_mode TEXT DEFAULT 'advanced',
    visual_rules_json TEXT DEFAULT NULL,
    change_reason TEXT,
    created_by TEXT NOT NULL DEFAULT 'system',
    created_at TEXT NOT NULL,
    FOREIGN KEY(component_code) REFERENCES salary_component_definitions(code)
);

CREATE INDEX IF NOT EXISTS idx_scfv_scope_active
ON salary_component_formula_versions(component_code, client_scope, is_active, effective_from, effective_to);

-- 9C-2. SALARY COMPONENT FORMULA VERSIONS (Company-Wise & Global Versioning)
CREATE TABLE IF NOT EXISTS salary_component_formula_versions (
    id TEXT PRIMARY KEY,
    component_code TEXT NOT NULL,
    version INTEGER NOT NULL,
    formula_name TEXT,
    formula_text TEXT NOT NULL,
    formula_definition_json TEXT NOT NULL,
    client_scope TEXT DEFAULT 'all',
    effective_from TEXT,
    effective_to TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    rule_mode TEXT DEFAULT 'advanced',
    visual_rules_json TEXT DEFAULT NULL,
    change_reason TEXT,
    created_by TEXT NOT NULL DEFAULT 'system',
    created_at TEXT NOT NULL,
    FOREIGN KEY(component_code) REFERENCES salary_component_definitions(code)
);

CREATE INDEX IF NOT EXISTS idx_scfv_scope_active
ON salary_component_formula_versions(component_code, client_scope, is_active, effective_from, effective_to);

-- 9D. MONTHLY EARNINGS RECORDS (Phase 4 Earned & Additional Earnings Results)
CREATE TABLE IF NOT EXISTS monthly_earnings_records (
    id TEXT PRIMARY KEY,
    month TEXT NOT NULL,
    employee_id TEXT NOT NULL REFERENCES employees(id),
    client_id TEXT NOT NULL REFERENCES client_companies(id),
    actual_basic_paise INTEGER NOT NULL DEFAULT 0,
    actual_da_paise INTEGER NOT NULL DEFAULT 0,
    actual_hra_paise INTEGER NOT NULL DEFAULT 0,
    actual_other_allowance_paise INTEGER NOT NULL DEFAULT 0,
    actual_el_wages_paise INTEGER NOT NULL DEFAULT 0,
    total_actual_earnings_paise INTEGER NOT NULL DEFAULT 0,
    rate_per_day_paise INTEGER NOT NULL DEFAULT 0,
    incentive_rate_per_hour_paise INTEGER NOT NULL DEFAULT 0,
    incentive_hours REAL NOT NULL DEFAULT 0,
    applicable_working_days REAL NOT NULL DEFAULT 30,
    eligible_paid_days REAL NOT NULL DEFAULT 0,
    earned_basic_paise INTEGER NOT NULL DEFAULT 0,
    earned_da_paise INTEGER NOT NULL DEFAULT 0,
    earned_hra_paise INTEGER NOT NULL DEFAULT 0,
    earned_other_allowance_paise INTEGER NOT NULL DEFAULT 0,
    earned_el_wages_paise INTEGER NOT NULL DEFAULT 0,
    attendance_bonus_paise INTEGER NOT NULL DEFAULT 0,
    incentive_paise INTEGER NOT NULL DEFAULT 0,
    bonus_paise INTEGER NOT NULL DEFAULT 0,
    total_earnings_paise INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'submitted', 'approved')),
    remarks TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(month, employee_id)
);

-- 10. DAILY ATTENDANCE RECORDS
CREATE TABLE IF NOT EXISTS daily_attendance (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('UNMARKED', 'P', 'A', 'HD', 'WO', 'PL', 'SL', 'CL', 'L', 'H', 'LWP', 'PH', 'NH', 'FH', 'CHD', 'CO')),
    in_time TEXT,
    out_time TEXT,
    is_next_day INTEGER NOT NULL DEFAULT 0,
    break_minutes INTEGER NOT NULL DEFAULT 0,
    shift TEXT,
    working_hours REAL NOT NULL DEFAULT 0.0,
    regular_hours REAL NOT NULL DEFAULT 0.0,
    ot_hours REAL NOT NULL DEFAULT 0.0,
    approved_ot_hours REAL NOT NULL DEFAULT 0.0,
    remarks TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(employee_id, date)
);

-- 10A. MONTH-WISE ATTENDANCE MAPPING LINKAGE (No duplicate daily rows)
CREATE TABLE IF NOT EXISTS monthly_attendance_mappings (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    salary_structure_id TEXT REFERENCES salary_structures(id) ON DELETE SET NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    period TEXT NOT NULL,
    import_batch_id TEXT REFERENCES attendance_import_batches(id) ON DELETE SET NULL,
    source_employee_id TEXT,
    mapping_status TEXT NOT NULL DEFAULT 'Matched' CHECK(mapping_status IN ('Not Imported', 'Matched', 'Confirmed', 'Warning', 'Unmatched')),
    confirmed_by TEXT,
    confirmed_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(client_id, employee_id, period)
);

-- 11. ATTENDANCE CORRECTIONS AUDIT
CREATE TABLE IF NOT EXISTS attendance_corrections (
    id TEXT PRIMARY KEY,
    attendance_id TEXT NOT NULL REFERENCES daily_attendance(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    date TEXT NOT NULL,
    old_status TEXT NOT NULL,
    new_status TEXT NOT NULL,
    reason TEXT NOT NULL,
    changed_by TEXT NOT NULL REFERENCES users(id),
    changed_at TEXT NOT NULL
);

-- 12. PAYROLL RUNS (Period Batches)
CREATE TABLE IF NOT EXISTS payroll_runs (
    id TEXT PRIMARY KEY,
    payroll_period TEXT NOT NULL,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'processing', 'validationRequired', 'readyForReview', 'finalized', 'locked', 'cancelled')),
    total_gross_paise INTEGER NOT NULL DEFAULT 0,
    total_earned_gross_paise INTEGER NOT NULL DEFAULT 0,
    total_deductions_paise INTEGER NOT NULL DEFAULT 0,
    total_net_payable_paise INTEGER NOT NULL DEFAULT 0,
    total_employer_cost_paise INTEGER NOT NULL DEFAULT 0,
    employee_count INTEGER NOT NULL DEFAULT 0,
    finalized_by TEXT REFERENCES users(id),
    finalized_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(payroll_period, client_id)
);

-- 13. PAYROLL EMPLOYEE DETAILS (Snapshot of finalized calculation)
CREATE TABLE IF NOT EXISTS payroll_employee_details (
    id TEXT PRIMARY KEY,
    payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    structure_id TEXT NOT NULL REFERENCES salary_structures(id) ON DELETE RESTRICT,
    fixed_gross_paise INTEGER NOT NULL,
    earned_gross_paise INTEGER NOT NULL,
    total_deductions_paise INTEGER NOT NULL,
    net_payable_paise INTEGER NOT NULL,
    employer_cost_paise INTEGER NOT NULL,
    present_days REAL NOT NULL,
    absent_days REAL NOT NULL,
    half_days REAL NOT NULL,
    paid_leaves REAL NOT NULL,
    weekly_offs REAL NOT NULL,
    holidays REAL NOT NULL,
    payable_days REAL NOT NULL,
    ot_hours REAL NOT NULL,
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(payroll_run_id, employee_id)
);

-- 14. EMPLOYEE SALARY PAYMENTS (Disbursement Tracking)
CREATE TABLE IF NOT EXISTS employee_salary_payments (
    id TEXT PRIMARY KEY,
    payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE RESTRICT,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    net_salary_paise INTEGER NOT NULL,
    amount_paid_paise INTEGER NOT NULL DEFAULT 0,
    pending_amount_paise INTEGER NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending', 'processing', 'partial', 'paid', 'failed')),
    payment_method TEXT CHECK(payment_method IN ('bank_transfer', 'cheque', 'cash', 'neft_rtgs')),
    transaction_reference TEXT,
    payment_date TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(payroll_run_id, employee_id)
);

-- 15. CLIENT INVOICES (Billing Workflow)
CREATE TABLE IF NOT EXISTS client_invoices (
    id TEXT PRIMARY KEY,
    invoice_number TEXT UNIQUE NOT NULL,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    contract_id TEXT REFERENCES client_contracts(id) ON DELETE RESTRICT,
    billing_period TEXT NOT NULL,
    invoice_date TEXT NOT NULL,
    due_date TEXT NOT NULL,
    subtotal_paise INTEGER NOT NULL,
    cgst_rate REAL DEFAULT 0.0,
    cgst_amount_paise INTEGER DEFAULT 0,
    sgst_rate REAL DEFAULT 0.0,
    sgst_amount_paise INTEGER DEFAULT 0,
    igst_rate REAL DEFAULT 0.0,
    igst_amount_paise INTEGER DEFAULT 0,
    total_amount_paise INTEGER NOT NULL,
    paid_amount_paise INTEGER NOT NULL DEFAULT 0,
    outstanding_balance_paise INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'sent', 'partially_paid', 'paid', 'overdue', 'cancelled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 16. CLIENT INVOICE LINE ITEMS
CREATE TABLE IF NOT EXISTS client_invoice_items (
    id TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES client_invoices(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    headcount INTEGER DEFAULT 1,
    quantity REAL NOT NULL DEFAULT 1.0,
    unit_rate_paise INTEGER NOT NULL,
    amount_paise INTEGER NOT NULL
);

-- 17. CLIENT RECEIPTS (Collections)
CREATE TABLE IF NOT EXISTS client_receipts (
    id TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES client_invoices(id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    receipt_number TEXT UNIQUE NOT NULL,
    amount_paise INTEGER NOT NULL,
    payment_date TEXT NOT NULL,
    payment_mode TEXT NOT NULL CHECK(payment_mode IN ('bank_transfer', 'cheque', 'neft_rtgs', 'upi')),
    reference_number TEXT NOT NULL,
    notes TEXT,
    received_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
);

-- 18. SYSTEM AUDIT LOGS (Immutable)
CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user_email TEXT NOT NULL,
    action TEXT NOT NULL,
    module TEXT NOT NULL,
    record_id TEXT NOT NULL,
    client_id TEXT,
    previous_value_json TEXT,
    new_value_json TEXT,
    reason TEXT,
    ip_address TEXT,
    timestamp TEXT NOT NULL
);

-- 19. COMPANY WORK CALENDAR CONFIGURATIONS (Monthly Snapshot & Admin Overrides)
CREATE TABLE IF NOT EXISTS company_work_calendar_configs (
    id TEXT PRIMARY KEY,
    client_id TEXT REFERENCES client_companies(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    total_calendar_days INTEGER NOT NULL,
    weekly_off_days INTEGER NOT NULL DEFAULT 4,
    scheduled_working_days INTEGER NOT NULL,
    policy_type TEXT NOT NULL DEFAULT 'standard_4_offs' CHECK(policy_type IN ('standard_4_offs', 'custom_count', 'weekday_pattern')),
    weekly_off_weekdays_json TEXT,
    payroll_salary_divisor REAL DEFAULT NULL,
    manual_scheduled_working_days REAL DEFAULT NULL,
    notes TEXT,
    created_by TEXT,
    approved_by TEXT,
    is_locked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(client_id, month)
);

-- 20. EMPLOYEE ROSTER CALENDAR EXCEPTIONS (Roster-specific Overrides)
CREATE TABLE IF NOT EXISTS employee_roster_calendar_exceptions (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    client_id TEXT REFERENCES client_companies(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    weekly_off_days INTEGER NOT NULL,
    scheduled_working_days INTEGER NOT NULL,
    reason TEXT NOT NULL,
    approved_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(employee_id, month)
);

-- 21. COMPANY ATTENDANCE CODE MAPPINGS (Company-specific Excel Code -> ERP Standard Code)
CREATE TABLE IF NOT EXISTS company_attendance_code_mappings (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE CASCADE,
    source_code TEXT NOT NULL,
    target_code TEXT NOT NULL CHECK(target_code IN ('UNMARKED', 'P', 'A', 'HD', 'WO', 'PL', 'SL', 'CL', 'L', 'H', 'LWP', 'PH', 'NH', 'FH', 'CHD', 'CO')),
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(client_id, source_code)
);

-- 22. COMPANY WORK CALENDAR HOLIDAYS (Non-working full-day & public holidays by company)
CREATE TABLE IF NOT EXISTS company_work_calendar_holidays (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    holiday_date TEXT NOT NULL,
    holiday_name TEXT NOT NULL,
    is_full_day INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(client_id, holiday_date)
);

-- PERFORMANCE & INTEGRITY INDEXES
CREATE INDEX IF NOT EXISTS idx_emp_code ON employees(employee_code);
CREATE INDEX IF NOT EXISTS idx_emp_status ON employees(status);
CREATE INDEX IF NOT EXISTS idx_emp_client ON employees(current_client_id);
CREATE INDEX IF NOT EXISTS idx_deploy_client ON employee_deployments(client_id, status);
CREATE INDEX IF NOT EXISTS idx_deploy_emp ON employee_deployments(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_att_date_client ON daily_attendance(client_id, date);
CREATE INDEX IF NOT EXISTS idx_att_emp_date ON daily_attendance(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_payroll_period_client ON payroll_runs(payroll_period, client_id);
CREATE INDEX IF NOT EXISTS idx_cal_config_month_client ON company_work_calendar_configs(month, client_id);
CREATE INDEX IF NOT EXISTS idx_roster_exc_emp_month ON employee_roster_calendar_exceptions(employee_id, month);
CREATE INDEX IF NOT EXISTS idx_salary_struct_emp ON salary_structures(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_invoice_client_status ON client_invoices(client_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_module_rec ON audit_logs(module, record_id);

CREATE INDEX IF NOT EXISTS idx_salary_rev_emp ON salary_revisions(employee_id, effective_date);
CREATE INDEX IF NOT EXISTS idx_salary_rev_struct ON salary_revisions(structure_id);
CREATE INDEX IF NOT EXISTS idx_monthly_inputs_month_emp ON monthly_salary_inputs(month, employee_id);
CREATE INDEX IF NOT EXISTS idx_monthly_inputs_month_client ON monthly_salary_inputs(month, client_id);
CREATE INDEX IF NOT EXISTS idx_earnings_month_client ON monthly_earnings_records(month, client_id);

-- DUPLICATE PREVENTION UNIQUE INDEXES
CREATE UNIQUE INDEX IF NOT EXISTS idx_salary_structures_employee_period 
ON salary_structures(employee_id, effective_from_date) 
WHERE is_active = 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_salary_structures_employee_eff_from
ON salary_structures(employee_id, effective_from) 
WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_runs_period 
ON payroll_runs(client_id, payroll_period, status) 
WHERE status NOT IN ('cancelled');

CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_employee_details_unique
ON payroll_employee_details(payroll_run_id, employee_id);
`;

const initPromisesByClient = new WeakMap<Client, Promise<void>>();

/**
 * Initializes all database tables and indexes safely once per Client instance.
 * Concurrent callers share the same in-flight promise; failures clear the cache so retries work.
 */
export async function initDatabase(client?: Client): Promise<void> {
  const c = client || getDatabaseClient();
  const existing = initPromisesByClient.get(c);
  if (existing) {
    return existing;
  }

  let initPromise!: Promise<void>;
  initPromise = (async () => {
    try {
      await ensureClientPragmas(c);
      await runInitDatabaseInternal(c);
    } catch (err) {
      if (initPromisesByClient.get(c) === initPromise) {
        initPromisesByClient.delete(c);
      }
      throw err;
    }
  })();

  initPromisesByClient.set(c, initPromise);
  return initPromise;
}

async function runInitDatabaseInternal(c: Client): Promise<void> {
  const statements = SCHEMA_DDL
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const tableStatements: string[] = [];
  const indexStatements: string[] = [];
  for (const stmt of statements) {
    if (/^CREATE\s+(UNIQUE\s+)?INDEX\b/i.test(stmt)) {
      indexStatements.push(stmt);
    } else {
      tableStatements.push(stmt);
    }
  }

  for (const stmt of tableStatements) {
    try {
      await c.execute(stmt);
    } catch (err: any) {
      const msg = String(err?.message || '') + ' ' + String(err?.cause?.message || '');
      if (msg.toLowerCase().includes('duplicate column name') || msg.toLowerCase().includes('already exists')) {
        continue;
      }
      throw err;
    }
  }

  // Safely ensure columns exist on existing tables (runs after CREATE TABLE so fresh DBs get them on first init)
  const salaryStructureColumns = [
    'ALTER TABLE client_companies ADD COLUMN employee_id_prefix TEXT',
    'ALTER TABLE salary_structures ADD COLUMN effective_from_date TEXT',
    'ALTER TABLE salary_structures ADD COLUMN is_active INTEGER DEFAULT 1',
    'ALTER TABLE salary_structures ADD COLUMN basic_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN da_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN hra_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN other_allowance_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN el_wages_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN total_actual_earnings_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN remarks TEXT',
    'ALTER TABLE company_work_calendar_configs ADD COLUMN payroll_salary_divisor REAL DEFAULT NULL',
    'ALTER TABLE company_work_calendar_configs ADD COLUMN manual_scheduled_working_days REAL DEFAULT NULL',
    'ALTER TABLE client_companies ADD COLUMN default_pf_applicable INTEGER DEFAULT NULL',
    'ALTER TABLE client_companies ADD COLUMN default_esi_applicable INTEGER DEFAULT NULL',
    'ALTER TABLE employees ADD COLUMN pf_applicable INTEGER DEFAULT NULL',
    'ALTER TABLE employees ADD COLUMN esi_applicable INTEGER DEFAULT NULL',
    'ALTER TABLE salary_component_definitions ADD COLUMN formula_text TEXT',
    'ALTER TABLE salary_component_definitions ADD COLUMN formula_definition_json TEXT',
    'ALTER TABLE salary_component_definitions ADD COLUMN client_scope TEXT DEFAULT \'all\'',
    'ALTER TABLE salary_component_definitions ADD COLUMN effective_from TEXT',
    'ALTER TABLE salary_component_definitions ADD COLUMN effective_to TEXT',
    'ALTER TABLE salary_component_definitions ADD COLUMN formula_version INTEGER DEFAULT 1',
    'ALTER TABLE salary_component_formula_versions ADD COLUMN client_scope TEXT DEFAULT \'all\'',
    'ALTER TABLE salary_component_formula_versions ADD COLUMN effective_from TEXT',
    'ALTER TABLE salary_component_formula_versions ADD COLUMN effective_to TEXT',
    'ALTER TABLE salary_component_formula_versions ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE salary_component_formula_versions ADD COLUMN rule_mode TEXT DEFAULT \'advanced\'',
    'ALTER TABLE salary_component_formula_versions ADD COLUMN visual_rules_json TEXT DEFAULT NULL',
  ];

  for (const colStmt of salaryStructureColumns) {
    try {
      await c.execute(colStmt);
    } catch {}
  }

  try {
    await c.execute("UPDATE salary_structures SET effective_from_date = effective_from WHERE effective_from_date IS NULL");
    await c.execute("UPDATE salary_structures SET is_active = CASE WHEN status = 'active' THEN 1 ELSE 0 END WHERE is_active IS NULL");
  } catch {}

  for (const stmt of indexStatements) {
    try {
      await c.execute(stmt);
    } catch (err: any) {
      const msg = String(err?.message || '') + ' ' + String(err?.cause?.message || '');
      if (msg.toLowerCase().includes('duplicate column name') || msg.toLowerCase().includes('already exists')) {
        continue;
      }
      throw err;
    }
  }

  // Seed default salary components if empty
  try {
    const existing = await c.execute('SELECT COUNT(*) as cnt FROM salary_component_definitions');
    const count = Number(existing.rows[0]?.cnt || 0);
    if (count === 0) {
      const now = new Date().toISOString();
      const defaultComponents = [
        { id: 'cmp_def_basic', code: 'basic', name: 'Basic', category: 'earning', input_method: 'fixed_master', is_overridable: 0, description: 'Core basic pay fixed in salary master', sort_order: 1 },
        { id: 'cmp_def_da', code: 'da', name: 'DA (Dearness Allowance)', category: 'earning', input_method: 'recurring', is_overridable: 0, description: 'Cost of living allowance fixed in salary master', sort_order: 2 },
        { id: 'cmp_def_hra', code: 'hra', name: 'HRA (House Rent Allowance)', category: 'earning', input_method: 'recurring', is_overridable: 0, description: 'House rent allowance fixed in salary master', sort_order: 3 },
        { id: 'cmp_def_other_allowance', code: 'other_allowance', name: 'Other Allowance', category: 'earning', input_method: 'monthly_override', is_overridable: 1, description: 'Flexible allowance with monthly override capability', sort_order: 4 },
        { id: 'cmp_def_el_wages', code: 'el_wages', name: 'EL Wages', category: 'earning', input_method: 'monthly_override', is_overridable: 1, description: 'Earned leave wages with monthly variable override', sort_order: 5 },
        { id: 'cmp_def_attendance_bonus', code: 'attendance_bonus', name: 'Attendance Bonus', category: 'earning', input_method: 'attendance', is_overridable: 1, description: 'Incentive for 100% full monthly attendance with zero unexcused absences', sort_order: 6 },
        { id: 'cmp_def_incentive', code: 'incentive', name: 'Incentive Earnings', category: 'earning', input_method: 'monthly_manual', is_overridable: 1, description: 'Monthly variable performance or operational incentive', sort_order: 7 },
        { id: 'cmp_def_statutory_bonus', code: 'statutory_bonus', name: 'Bonus (8.33%)', category: 'earning', input_method: 'formula', is_overridable: 1, description: 'Statutory 8.33% bonus allocation or monthly approved payment', sort_order: 8 },
      ];

      for (const comp of defaultComponents) {
        await c.execute({
          sql: `INSERT OR IGNORE INTO salary_component_definitions (
            id, code, name, category, input_method, is_overridable, description, sort_order, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          args: [comp.id, comp.code, comp.name, comp.category, comp.input_method, comp.is_overridable, comp.description, comp.sort_order, now, now]
        });
      }
    }
  } catch (err) {
    console.error('Error seeding salary_component_definitions:', err);
  }
}
