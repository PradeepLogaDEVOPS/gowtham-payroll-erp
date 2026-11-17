-- Migration 002: Extended Enterprise Foundation
-- Adds system settings, granular roles/permissions, client contacts, contract rates,
-- employee documents, attendance codes, import templates/batches, approvals, and file storage.

-- 1. SYSTEM SETTINGS
CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    description TEXT,
    updated_at TEXT NOT NULL,
    updated_by TEXT
);

-- 2. GRANULAR ROLES & PERMISSIONS
CREATE TABLE IF NOT EXISTS roles (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    description TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS permissions (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    module TEXT NOT NULL,
    description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_role_assignments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE(user_id, role_id)
);

-- 3. CLIENT CONTACTS & CONTRACT RATES
CREATE TABLE IF NOT EXISTS client_contacts (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    designation TEXT,
    phone TEXT NOT NULL,
    email TEXT,
    is_primary INTEGER DEFAULT 0,
    contact_type TEXT DEFAULT 'operations' CHECK(contact_type IN ('billing', 'operations', 'hr', 'management', 'site_incharge')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS client_contract_rates (
    id TEXT PRIMARY KEY,
    contract_id TEXT NOT NULL REFERENCES client_contracts(id) ON DELETE CASCADE,
    designation TEXT NOT NULL,
    rate_type TEXT NOT NULL CHECK(rate_type IN ('monthly_fixed', 'daily_rate', 'hourly_rate')),
    rate_paise INTEGER NOT NULL,
    ot_hourly_rate_paise INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

-- 4. EMPLOYEE DOCUMENTS
CREATE TABLE IF NOT EXISTS employee_documents (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    document_type TEXT NOT NULL CHECK(document_type IN ('aadhaar', 'pan', 'bank_passbook', 'photo', 'resume', 'qualification', 'appointment_letter', 'other')),
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    mime_type TEXT NOT NULL,
    verification_status TEXT DEFAULT 'pending' CHECK(verification_status IN ('pending', 'verified', 'rejected')),
    verified_by TEXT REFERENCES users(id),
    verified_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL
);

-- 5. ATTENDANCE CODES & IMPORT ENGINE
CREATE TABLE IF NOT EXISTS attendance_codes (
    code TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    short_label TEXT NOT NULL,
    payable_multiplier REAL NOT NULL DEFAULT 1.0,
    is_leave INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS attendance_import_templates (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE CASCADE,
    template_name TEXT NOT NULL,
    sheet_name TEXT,
    header_row INTEGER DEFAULT 1,
    employee_id_col TEXT NOT NULL,
    date_mode TEXT CHECK(date_mode IN ('single_date_col', 'day_columns_1_31', 'transaction_log')),
    date_col TEXT,
    status_col TEXT,
    in_time_col TEXT,
    out_time_col TEXT,
    ot_hours_col TEXT,
    code_mappings_json TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_import_batches (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    period TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    total_rows INTEGER NOT NULL,
    valid_rows INTEGER NOT NULL,
    error_rows INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('uploaded', 'validated', 'committed', 'rejected')),
    uploaded_by TEXT NOT NULL REFERENCES users(id),
    uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_import_errors (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL REFERENCES attendance_import_batches(id) ON DELETE CASCADE,
    row_number INTEGER NOT NULL,
    column_name TEXT,
    raw_value TEXT,
    error_message TEXT NOT NULL,
    severity TEXT DEFAULT 'error' CHECK(severity IN ('warning', 'error'))
);

CREATE TABLE IF NOT EXISTS attendance_approvals (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    period TEXT NOT NULL,
    approved_by TEXT NOT NULL REFERENCES users(id),
    approved_at TEXT NOT NULL,
    notes TEXT,
    is_locked INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE(client_id, period)
);

-- 6. PAYROLL CONFIGURATIONS
CREATE TABLE IF NOT EXISTS payroll_configurations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    effective_from TEXT NOT NULL,
    effective_to TEXT,
    pf_wage_ceiling_paise INTEGER DEFAULT 1500000,
    pf_employee_percent REAL DEFAULT 12.0,
    pf_employer_percent REAL DEFAULT 12.0,
    esi_wage_limit_paise INTEGER DEFAULT 2100000,
    esi_employee_percent REAL DEFAULT 0.75,
    esi_employer_percent REAL DEFAULT 3.25,
    pt_slabs_json TEXT,
    status TEXT DEFAULT 'active' CHECK(status IN ('draft', 'active', 'archived')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 7. SECURE LOCAL FILE STORAGE METADATA
CREATE TABLE IF NOT EXISTS stored_files (
    id TEXT PRIMARY KEY,
    original_name TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    disk_path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('employee_doc', 'attendance_excel', 'paysheet_excel', 'payslip_pdf', 'invoice_pdf', 'client_doc', 'other')),
    related_entity_type TEXT,
    related_entity_id TEXT,
    uploaded_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
);

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_contact_client ON client_contacts(client_id);
CREATE INDEX IF NOT EXISTS idx_doc_emp ON employee_documents(employee_id);
CREATE INDEX IF NOT EXISTS idx_batch_client_period ON attendance_import_batches(client_id, period);
CREATE INDEX IF NOT EXISTS idx_approval_client_period ON attendance_approvals(client_id, period);
CREATE INDEX IF NOT EXISTS idx_file_category_entity ON stored_files(category, related_entity_type, related_entity_id);
