import type { Client } from '@libsql/client';
import { getDatabaseClient } from './sqlite';

export const SCHEMA_DDL = `
-- PRAGMA configuration
PRAGMA foreign_keys = ON;

-- 1. USERS & AUTHENTICATION
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('superAdmin', 'hrAdmin', 'operations', 'payrollFinance')),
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
    contact_person TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    address TEXT,
    gstin TEXT,
    contract_start_date TEXT,
    contract_end_date TEXT,
    billing_details TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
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
    total_deductions_paise INTEGER NOT NULL,
    net_salary_paise INTEGER NOT NULL,
    employer_cost_paise INTEGER NOT NULL,
    effective_from TEXT NOT NULL,
    effective_to TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft', 'pending_approval', 'approved', 'active', 'superseded', 'inactive', 'rejected')),
    version INTEGER NOT NULL DEFAULT 1,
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

-- 10. DAILY ATTENDANCE RECORDS
CREATE TABLE IF NOT EXISTS daily_attendance (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('UNMARKED', 'P', 'A', 'HD', 'WO', 'PL', 'SL', 'CL', 'H', 'LWP', 'PH', 'NH', 'CO')),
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

-- PERFORMANCE & INTEGRITY INDEXES
CREATE INDEX IF NOT EXISTS idx_emp_code ON employees(employee_code);
CREATE INDEX IF NOT EXISTS idx_emp_status ON employees(status);
CREATE INDEX IF NOT EXISTS idx_emp_client ON employees(current_client_id);
CREATE INDEX IF NOT EXISTS idx_deploy_client ON employee_deployments(client_id, status);
CREATE INDEX IF NOT EXISTS idx_deploy_emp ON employee_deployments(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_att_date_client ON daily_attendance(client_id, date);
CREATE INDEX IF NOT EXISTS idx_att_emp_date ON daily_attendance(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_payroll_period_client ON payroll_runs(payroll_period, client_id);
CREATE INDEX IF NOT EXISTS idx_salary_struct_emp ON salary_structures(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_invoice_client_status ON client_invoices(client_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_module_rec ON audit_logs(module, record_id);
`;

/**
 * Initializes all database tables and indexes
 */
export async function initDatabase(client?: Client): Promise<void> {
  const c = client || getDatabaseClient();

  // Execute statements one by one or via multi-statement split
  const statements = SCHEMA_DDL
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const stmt of statements) {
    await c.execute(stmt);
  }
}
