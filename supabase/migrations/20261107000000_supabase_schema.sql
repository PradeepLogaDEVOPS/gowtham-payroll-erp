-- ==============================================================================
-- GOWTHAM ENTERPRISES MANPOWER & PAYROLL ERP
-- Complete Supabase PostgreSQL Schema, Indexes, RLS Policies & Triggers
-- Target Scale: 80+ Client Companies, 3000-5000 Employees, 4 Internal Roles
-- ==============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 1. PROFILES & USER AUTHORIZATION
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('superAdmin', 'hrAdmin', 'operations', 'payrollFinance')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_client_access (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(user_id, client_id)
);

-- ==============================================================================
-- 2. CLIENT COMPANIES & CONTRACTS
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.client_companies (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    contact_person TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    address TEXT,
    gstin TEXT,
    contract_start_date DATE,
    contract_end_date DATE,
    billing_details JSONB DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.client_contacts (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    designation TEXT,
    phone TEXT NOT NULL,
    email TEXT,
    is_primary BOOLEAN DEFAULT false,
    contact_type TEXT DEFAULT 'operations' CHECK (contact_type IN ('billing', 'operations', 'hr', 'management', 'site_incharge')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.client_contracts (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    contract_number TEXT UNIQUE NOT NULL,
    billing_model TEXT NOT NULL CHECK (billing_model IN ('fixed_monthly', 'per_employee', 'per_day', 'per_hour', 'cost_plus_service_charge', 'custom')),
    service_charge_percent NUMERIC(5,2) DEFAULT 0.0,
    fixed_monthly_amount_paise BIGINT DEFAULT 0,
    ot_billing_rate_multiplier NUMERIC(4,2) DEFAULT 1.0,
    start_date DATE NOT NULL,
    end_date DATE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'terminated')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.client_contract_rates (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    contract_id TEXT NOT NULL REFERENCES public.client_contracts(id) ON DELETE CASCADE,
    designation TEXT NOT NULL,
    rate_type TEXT NOT NULL CHECK (rate_type IN ('monthly_fixed', 'daily_rate', 'hourly_rate')),
    rate_paise BIGINT NOT NULL,
    ot_hourly_rate_paise BIGINT DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 3. EMPLOYEES & WORKFORCE MANAGEMENT
-- ==============================================================================

CREATE SEQUENCE IF NOT EXISTS public.emp_code_seq START WITH 1;

CREATE TABLE IF NOT EXISTS public.employees (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    employee_code TEXT UNIQUE NOT NULL,
    old_code TEXT,
    current_client_id TEXT REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    gender TEXT CHECK (gender IN ('male', 'female', 'other', '')),
    date_of_birth DATE,
    date_of_joining DATE NOT NULL,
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
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'resigned', 'relieved', 'archived')),
    actual_gross_salary_paise BIGINT DEFAULT 0,
    notice_given_date DATE,
    spot_resignation_date DATE,
    relieving_date DATE,
    reason_for_leaving TEXT,
    remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.employee_deployments (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    location TEXT NOT NULL,
    designation TEXT NOT NULL,
    department TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'transferred')),
    transfer_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.employee_documents (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    document_type TEXT NOT NULL CHECK (document_type IN ('aadhaar', 'pan', 'bank_passbook', 'photo', 'resume', 'qualification', 'appointment_letter', 'other')),
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    mime_type TEXT NOT NULL,
    verification_status TEXT DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
    verified_by UUID REFERENCES public.profiles(id),
    verified_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 4. SALARY POLICIES & SALARY STRUCTURES
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.company_salary_policies (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    client_id TEXT UNIQUE NOT NULL REFERENCES public.client_companies(id) ON DELETE CASCADE,
    salary_divisor_type TEXT NOT NULL DEFAULT 'calendar_days' CHECK (salary_divisor_type IN ('calendar_days', 'standard_26', 'standard_30', 'working_days_only', 'custom')),
    custom_divisor INTEGER DEFAULT 26,
    rounding_method TEXT NOT NULL DEFAULT 'nearest' CHECK (rounding_method IN ('nearest', 'floor', 'ceil', 'exact_paise')),
    ot_rate_multiplier NUMERIC(4,2) DEFAULT 1.0,
    ot_standard_hours_per_day NUMERIC(4,2) DEFAULT 8.0,
    pf_wage_ceiling_paise BIGINT DEFAULT 1500000,
    pf_employee_percent NUMERIC(5,2) DEFAULT 12.0,
    pf_employer_percent NUMERIC(5,2) DEFAULT 12.0,
    esi_wage_limit_paise BIGINT DEFAULT 2100000,
    esi_employee_percent NUMERIC(5,2) DEFAULT 0.75,
    esi_employer_percent NUMERIC(5,2) DEFAULT 3.25,
    pt_slabs_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.salary_structures (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    client_id TEXT REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    salary_type TEXT NOT NULL CHECK (salary_type IN ('monthly_fixed', 'daily_wage', 'hourly_wage', 'monthly_rate', 'custom')),
    base_rate_paise BIGINT NOT NULL,
    gross_salary_paise BIGINT NOT NULL,
    total_deductions_paise BIGINT NOT NULL,
    net_salary_paise BIGINT NOT NULL,
    employer_cost_paise BIGINT NOT NULL,
    effective_from DATE NOT NULL,
    effective_to DATE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'pending_approval', 'approved', 'active', 'superseded', 'inactive', 'rejected')),
    version INTEGER NOT NULL DEFAULT 1,
    approved_by UUID REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.salary_structure_components (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    structure_id TEXT NOT NULL REFERENCES public.salary_structures(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('earning', 'deduction', 'employer_contribution')),
    calc_type TEXT NOT NULL CHECK (calc_type IN ('fixed', 'percentage', 'formula')),
    amount_paise BIGINT NOT NULL DEFAULT 0,
    percentage NUMERIC(5,2) DEFAULT 0.0,
    base_component_code TEXT,
    formula_expression TEXT,
    is_attendance_dependent BOOLEAN NOT NULL DEFAULT true,
    is_statutory BOOLEAN NOT NULL DEFAULT false,
    sort_order INTEGER NOT NULL DEFAULT 0
);

-- ==============================================================================
-- 5. ATTENDANCE MANAGEMENT & EXCEL INTEGRATION
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.attendance_codes (
    code TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    short_label TEXT NOT NULL,
    payable_multiplier NUMERIC(3,2) NOT NULL DEFAULT 1.0,
    is_leave BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.attendance_import_templates (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE CASCADE,
    template_name TEXT NOT NULL,
    sheet_name TEXT,
    header_row INTEGER DEFAULT 1,
    employee_id_col TEXT NOT NULL,
    date_mode TEXT CHECK (date_mode IN ('single_date_col', 'day_columns_1_31', 'transaction_log')),
    date_col TEXT,
    status_col TEXT,
    in_time_col TEXT,
    out_time_col TEXT,
    ot_hours_col TEXT,
    code_mappings_json JSONB,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_import_batches (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    period TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    total_rows INTEGER NOT NULL,
    valid_rows INTEGER NOT NULL,
    error_rows INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('uploaded', 'validated', 'committed', 'rejected')),
    uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_import_errors (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    batch_id TEXT NOT NULL REFERENCES public.attendance_import_batches(id) ON DELETE CASCADE,
    row_number INTEGER NOT NULL,
    column_name TEXT,
    raw_value TEXT,
    error_message TEXT NOT NULL,
    severity TEXT DEFAULT 'error' CHECK (severity IN ('warning', 'error'))
);

CREATE TABLE IF NOT EXISTS public.daily_attendance (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    date DATE NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('UNMARKED', 'P', 'A', 'HD', 'WO', 'PL', 'SL', 'CL', 'H', 'LWP', 'PH', 'NH', 'CO')),
    in_time TEXT,
    out_time TEXT,
    is_next_day BOOLEAN NOT NULL DEFAULT false,
    working_hours NUMERIC(4,2) NOT NULL DEFAULT 0.0,
    ot_hours NUMERIC(4,2) NOT NULL DEFAULT 0.0,
    remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(employee_id, date)
);

CREATE TABLE IF NOT EXISTS public.attendance_corrections (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    attendance_id TEXT NOT NULL REFERENCES public.daily_attendance(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    date DATE NOT NULL,
    old_status TEXT NOT NULL,
    new_status TEXT NOT NULL,
    reason TEXT NOT NULL,
    changed_by UUID NOT NULL REFERENCES public.profiles(id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_approvals (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    period TEXT NOT NULL,
    approved_by UUID NOT NULL REFERENCES public.profiles(id),
    approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    notes TEXT,
    is_locked BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(client_id, period)
);

-- ==============================================================================
-- 6. PAYROLL PROCESSING & DISBURSEMENT
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.payroll_configurations (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    name TEXT NOT NULL,
    effective_from DATE NOT NULL,
    effective_to DATE,
    pf_wage_ceiling_paise BIGINT DEFAULT 1500000,
    pf_employee_percent NUMERIC(5,2) DEFAULT 12.0,
    pf_employer_percent NUMERIC(5,2) DEFAULT 12.0,
    esi_wage_limit_paise BIGINT DEFAULT 2100000,
    esi_employee_percent NUMERIC(5,2) DEFAULT 0.75,
    esi_employer_percent NUMERIC(5,2) DEFAULT 3.25,
    pt_slabs_json JSONB,
    status TEXT DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payroll_runs (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    payroll_period TEXT NOT NULL,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'processing', 'validationRequired', 'readyForReview', 'finalized', 'locked', 'cancelled')),
    total_gross_paise BIGINT NOT NULL DEFAULT 0,
    total_earned_gross_paise BIGINT NOT NULL DEFAULT 0,
    total_deductions_paise BIGINT NOT NULL DEFAULT 0,
    total_net_payable_paise BIGINT NOT NULL DEFAULT 0,
    total_employer_cost_paise BIGINT NOT NULL DEFAULT 0,
    employee_count INTEGER NOT NULL DEFAULT 0,
    finalized_by UUID REFERENCES public.profiles(id),
    finalized_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(payroll_period, client_id)
);

CREATE TABLE IF NOT EXISTS public.payroll_employee_details (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    payroll_run_id TEXT NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    structure_id TEXT NOT NULL REFERENCES public.salary_structures(id) ON DELETE RESTRICT,
    fixed_gross_paise BIGINT NOT NULL,
    earned_gross_paise BIGINT NOT NULL,
    total_deductions_paise BIGINT NOT NULL,
    net_payable_paise BIGINT NOT NULL,
    employer_cost_paise BIGINT NOT NULL,
    present_days NUMERIC(4,2) NOT NULL,
    absent_days NUMERIC(4,2) NOT NULL,
    half_days NUMERIC(4,2) NOT NULL,
    paid_leaves NUMERIC(4,2) NOT NULL,
    weekly_offs NUMERIC(4,2) NOT NULL,
    holidays NUMERIC(4,2) NOT NULL,
    payable_days NUMERIC(4,2) NOT NULL,
    ot_hours NUMERIC(5,2) NOT NULL,
    snapshot_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(payroll_run_id, employee_id)
);

CREATE TABLE IF NOT EXISTS public.employee_salary_payments (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    payroll_run_id TEXT NOT NULL REFERENCES public.payroll_runs(id) ON DELETE RESTRICT,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    net_salary_paise BIGINT NOT NULL,
    amount_paid_paise BIGINT NOT NULL DEFAULT 0,
    pending_amount_paise BIGINT NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'processing', 'partial', 'paid', 'failed')),
    payment_method TEXT CHECK (payment_method IN ('bank_transfer', 'cheque', 'cash', 'neft_rtgs')),
    transaction_reference TEXT,
    payment_date DATE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(payroll_run_id, employee_id)
);

CREATE TABLE IF NOT EXISTS public.payslips (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    payroll_run_id TEXT NOT NULL REFERENCES public.payroll_runs(id) ON DELETE RESTRICT,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    month_year TEXT NOT NULL,
    payslip_number TEXT UNIQUE NOT NULL,
    gross_earnings_paise BIGINT NOT NULL,
    total_deductions_paise BIGINT NOT NULL,
    net_pay_paise BIGINT NOT NULL,
    file_path TEXT,
    download_count INTEGER DEFAULT 0,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(payroll_run_id, employee_id)
);

-- ==============================================================================
-- 7. CLIENT BILLING & INVOICING
-- ==============================================================================

CREATE SEQUENCE IF NOT EXISTS public.invoice_num_seq START WITH 1001;

CREATE TABLE IF NOT EXISTS public.client_invoices (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    invoice_number TEXT UNIQUE NOT NULL,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    contract_id TEXT REFERENCES public.client_contracts(id) ON DELETE RESTRICT,
    billing_period TEXT NOT NULL,
    invoice_date DATE NOT NULL,
    due_date DATE NOT NULL,
    subtotal_paise BIGINT NOT NULL,
    cgst_rate NUMERIC(5,2) DEFAULT 0.0,
    cgst_amount_paise BIGINT DEFAULT 0,
    sgst_rate NUMERIC(5,2) DEFAULT 0.0,
    sgst_amount_paise BIGINT DEFAULT 0,
    igst_rate NUMERIC(5,2) DEFAULT 0.0,
    igst_amount_paise BIGINT DEFAULT 0,
    total_amount_paise BIGINT NOT NULL,
    paid_amount_paise BIGINT NOT NULL DEFAULT 0,
    outstanding_balance_paise BIGINT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'partially_paid', 'paid', 'overdue', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.client_invoice_items (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    invoice_id TEXT NOT NULL REFERENCES public.client_invoices(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    headcount INTEGER DEFAULT 1,
    quantity NUMERIC(6,2) NOT NULL DEFAULT 1.0,
    unit_rate_paise BIGINT NOT NULL,
    amount_paise BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.client_receipts (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    invoice_id TEXT NOT NULL REFERENCES public.client_invoices(id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL REFERENCES public.client_companies(id) ON DELETE RESTRICT,
    receipt_number TEXT UNIQUE NOT NULL,
    amount_paise BIGINT NOT NULL,
    payment_date DATE NOT NULL,
    payment_mode TEXT NOT NULL CHECK (payment_mode IN ('bank_transfer', 'cheque', 'neft_rtgs', 'upi')),
    reference_number TEXT NOT NULL,
    notes TEXT,
    received_by UUID NOT NULL REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 8. AUDIT LOGS & SYSTEM SETTINGS & STORED FILES
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL REFERENCES public.profiles(id),
    user_email TEXT NOT NULL,
    action TEXT NOT NULL,
    module TEXT NOT NULL,
    record_id TEXT NOT NULL,
    client_id TEXT,
    previous_value JSONB,
    new_value JSONB,
    reason TEXT,
    ip_address TEXT,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.system_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID REFERENCES public.profiles(id)
);

CREATE TABLE IF NOT EXISTS public.stored_files (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    bucket_id TEXT NOT NULL DEFAULT 'documents',
    storage_path TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes BIGINT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('employee_doc', 'attendance_excel', 'paysheet_excel', 'payslip_pdf', 'invoice_pdf', 'client_doc', 'other')),
    related_entity_type TEXT,
    related_entity_id TEXT,
    uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 9. PERFORMANCE INDEXES (Optimized for 80+ Clients & 5,000 Employees)
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_emp_code ON public.employees(employee_code);
CREATE INDEX IF NOT EXISTS idx_emp_status ON public.employees(status);
CREATE INDEX IF NOT EXISTS idx_emp_client ON public.employees(current_client_id);
CREATE INDEX IF NOT EXISTS idx_emp_client_status ON public.employees(current_client_id, status);
CREATE INDEX IF NOT EXISTS idx_emp_search_perf ON public.employees(current_client_id, department, status);

CREATE INDEX IF NOT EXISTS idx_deploy_client ON public.employee_deployments(client_id, status);
CREATE INDEX IF NOT EXISTS idx_deploy_emp ON public.employee_deployments(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_contact_client ON public.client_contacts(client_id);
CREATE INDEX IF NOT EXISTS idx_contract_client ON public.client_contracts(client_id, status);
CREATE INDEX IF NOT EXISTS idx_contract_rate_contract ON public.client_contract_rates(contract_id);
CREATE INDEX IF NOT EXISTS idx_doc_emp ON public.employee_documents(employee_id);

CREATE INDEX IF NOT EXISTS idx_att_date_client ON public.daily_attendance(client_id, date);
CREATE INDEX IF NOT EXISTS idx_att_emp_date ON public.daily_attendance(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_att_client_date_status ON public.daily_attendance(client_id, date, status);
CREATE INDEX IF NOT EXISTS idx_att_batch_client_period ON public.attendance_import_batches(client_id, period);
CREATE INDEX IF NOT EXISTS idx_att_approval_client_period ON public.attendance_approvals(client_id, period);
CREATE INDEX IF NOT EXISTS idx_att_corr_emp_date ON public.attendance_corrections(employee_id, date);

CREATE INDEX IF NOT EXISTS idx_salary_struct_emp ON public.salary_structures(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_salary_struct_client_status ON public.salary_structures(client_id, status);
CREATE INDEX IF NOT EXISTS idx_salary_comp_struct ON public.salary_structure_components(structure_id);

CREATE INDEX IF NOT EXISTS idx_payroll_period_client ON public.payroll_runs(payroll_period, client_id);
CREATE INDEX IF NOT EXISTS idx_payroll_run_status ON public.payroll_runs(status);
CREATE INDEX IF NOT EXISTS idx_payroll_emp_details_run ON public.payroll_employee_details(payroll_run_id);
CREATE INDEX IF NOT EXISTS idx_payroll_emp_details_emp ON public.payroll_employee_details(employee_id);
CREATE INDEX IF NOT EXISTS idx_payroll_payment_run ON public.employee_salary_payments(payroll_run_id, payment_status);
CREATE INDEX IF NOT EXISTS idx_payslips_run_emp ON public.payslips(payroll_run_id, employee_id);

CREATE INDEX IF NOT EXISTS idx_invoice_client_status ON public.client_invoices(client_id, status);
CREATE INDEX IF NOT EXISTS idx_invoice_period ON public.client_invoices(billing_period);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON public.client_invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_receipts_client ON public.client_receipts(client_id);
CREATE INDEX IF NOT EXISTS idx_receipts_invoice ON public.client_receipts(invoice_id);

CREATE INDEX IF NOT EXISTS idx_file_category_entity ON public.stored_files(category, related_entity_type, related_entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_module_rec ON public.audit_logs(module, record_id);
CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON public.audit_logs(timestamp DESC);

-- ==============================================================================
-- 10. ROW LEVEL SECURITY (RLS) HELPER FUNCTIONS & POLICIES
-- ==============================================================================

-- Helper: Get current user role from profiles
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
    SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Helper: Check if user has access to a specific client company
CREATE OR REPLACE FUNCTION public.has_client_access(target_client_id TEXT)
RETURNS BOOLEAN AS $$
DECLARE
    u_role TEXT;
BEGIN
    SELECT role INTO u_role FROM public.profiles WHERE id = auth.uid();
    -- SuperAdmin and HRAdmin have access to all companies
    IF u_role IN ('superAdmin', 'hrAdmin') THEN
        RETURN true;
    END IF;
    -- Operations and PayrollFinance check explicit assignment
    RETURN EXISTS (
        SELECT 1 FROM public.user_client_access
        WHERE user_id = auth.uid() AND client_id = target_client_id
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_client_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_contract_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_deployments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_salary_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_structure_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_import_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_import_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_employee_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_salary_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stored_files ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- PROFILES POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Profiles viewable by authenticated users"
ON public.profiles FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "SuperAdmin can manage profiles"
ON public.profiles FOR ALL
TO authenticated
USING (public.current_user_role() = 'superAdmin');

-- ------------------------------------------------------------------------------
-- CLIENT COMPANIES POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Client companies viewable by authorized users"
ON public.client_companies FOR SELECT
TO authenticated
USING (public.has_client_access(id));

CREATE POLICY "SuperAdmin and HRAdmin can manage client companies"
ON public.client_companies FOR ALL
TO authenticated
USING (public.current_user_role() IN ('superAdmin', 'hrAdmin'));

-- ------------------------------------------------------------------------------
-- EMPLOYEES POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Employees viewable by authorized users"
ON public.employees FOR SELECT
TO authenticated
USING (current_client_id IS NULL OR public.has_client_access(current_client_id));

CREATE POLICY "SuperAdmin and HRAdmin can insert/update employees"
ON public.employees FOR ALL
TO authenticated
USING (public.current_user_role() IN ('superAdmin', 'hrAdmin'));

-- ------------------------------------------------------------------------------
-- ATTENDANCE POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Daily attendance viewable by authorized users"
ON public.daily_attendance FOR SELECT
TO authenticated
USING (public.has_client_access(client_id));

CREATE POLICY "Authorized roles can manage daily attendance"
ON public.daily_attendance FOR ALL
TO authenticated
USING (
    public.current_user_role() IN ('superAdmin', 'hrAdmin', 'operations')
    AND public.has_client_access(client_id)
);

CREATE POLICY "Attendance codes viewable by all authenticated users"
ON public.attendance_codes FOR SELECT
TO authenticated
USING (true);

-- ------------------------------------------------------------------------------
-- PAYROLL POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Payroll runs accessible by SuperAdmin and PayrollFinance"
ON public.payroll_runs FOR ALL
TO authenticated
USING (
    public.current_user_role() IN ('superAdmin', 'payrollFinance')
    AND public.has_client_access(client_id)
);

CREATE POLICY "HRAdmin can view finalized payroll runs"
ON public.payroll_runs FOR SELECT
TO authenticated
USING (public.current_user_role() = 'hrAdmin');

CREATE POLICY "Payroll employee details viewable by authorized payroll users"
ON public.payroll_employee_details FOR ALL
TO authenticated
USING (public.current_user_role() IN ('superAdmin', 'payrollFinance'));

CREATE POLICY "Payslips viewable by authorized users"
ON public.payslips FOR ALL
TO authenticated
USING (public.current_user_role() IN ('superAdmin', 'hrAdmin', 'payrollFinance'));

-- ------------------------------------------------------------------------------
-- INVOICING & RECEIPTS POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Invoices manageable by SuperAdmin and PayrollFinance"
ON public.client_invoices FOR ALL
TO authenticated
USING (
    public.current_user_role() IN ('superAdmin', 'payrollFinance')
    AND public.has_client_access(client_id)
);

CREATE POLICY "Client receipts manageable by SuperAdmin and PayrollFinance"
ON public.client_receipts FOR ALL
TO authenticated
USING (
    public.current_user_role() IN ('superAdmin', 'payrollFinance')
    AND public.has_client_access(client_id)
);

-- ------------------------------------------------------------------------------
-- AUDIT LOGS & SETTINGS POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Audit logs insertable by all authenticated users"
ON public.audit_logs FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Audit logs readable by SuperAdmin and HRAdmin"
ON public.audit_logs FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('superAdmin', 'hrAdmin'));

CREATE POLICY "System settings readable by authenticated users"
ON public.system_settings FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "System settings manageable by SuperAdmin"
ON public.system_settings FOR ALL
TO authenticated
USING (public.current_user_role() = 'superAdmin');

-- ==============================================================================
-- 11. AUTOMATIC PROFILE CREATION TRIGGER (AUTH HOOK)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, email, display_name, role, is_active)
    VALUES (
        new.id,
        new.email,
        COALESCE(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
        COALESCE(new.raw_user_meta_data->>'role', 'operations'),
        true
    )
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        display_name = EXCLUDED.display_name,
        updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT OR UPDATE ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ==============================================================================
-- 12. STORAGE BUCKETS SETUP
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public)
VALUES 
    ('employee-documents', 'employee-documents', false),
    ('attendance-files', 'attendance-files', false),
    ('payroll-sheets', 'payroll-sheets', false),
    ('payslips', 'payslips', false),
    ('client-invoices', 'client-invoices', false)
ON CONFLICT (id) DO NOTHING;
