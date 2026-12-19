-- Migration 014: Effective-dated Company Payroll Config, Manual Deductions & Payroll Approvals

CREATE TABLE IF NOT EXISTS payroll_company_configs (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    effective_from TEXT NOT NULL,
    effective_to TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    emp_pf_percent REAL NOT NULL DEFAULT 12.0,
    emp_pf_base TEXT NOT NULL DEFAULT 'earned_basic_da',
    emp_esi_percent REAL NOT NULL DEFAULT 0.75,
    emp_esi_gross_limit_paise INTEGER NOT NULL DEFAULT 2100000,
    emp_esi_base TEXT NOT NULL DEFAULT 'total_earnings',
    pt_slabs_json TEXT NOT NULL,
    canteen_slabs_json TEXT NOT NULL,
    empr_pf_percent REAL NOT NULL DEFAULT 13.0,
    empr_pf_cap_paise INTEGER NOT NULL DEFAULT 1500000,
    empr_esi_percent REAL NOT NULL DEFAULT 3.25,
    empr_esi_gross_limit_paise INTEGER NOT NULL DEFAULT 2100000,
    service_charge_slabs_json TEXT NOT NULL,
    empr_uniform_min_days REAL NOT NULL DEFAULT 10,
    empr_uniform_amount_paise INTEGER NOT NULL DEFAULT 20000,
    rounding_method TEXT NOT NULL DEFAULT 'nearest',
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payroll_company_configs_client_eff
ON payroll_company_configs(client_id, effective_from, is_active);

-- Seed Paharpur's verified September 2026 rules ONLY for Paharpur (if present in client_companies)
INSERT OR IGNORE INTO payroll_company_configs (
    id, client_id, effective_from, effective_to, is_active,
    emp_pf_percent, emp_pf_base, emp_esi_percent, emp_esi_gross_limit_paise, emp_esi_base,
    pt_slabs_json, canteen_slabs_json,
    empr_pf_percent, empr_pf_cap_paise, empr_esi_percent, empr_esi_gross_limit_paise,
    service_charge_slabs_json, empr_uniform_min_days, empr_uniform_amount_paise,
    rounding_method, created_by, created_at, updated_at
)
SELECT
    'pcc_paharpur_2026',
    c.id,
    '2026-01-01',
    NULL,
    1,
    12.0,
    'earned_basic_da',
    0.75,
    2100000,
    'total_earnings',
    '[{"min":0,"max":15000,"amount":0},{"min":15001,"max":20001,"amount":150},{"min":20002,"max":null,"amount":200}]',
    '[{"minDays":16,"maxDays":null,"amount":837},{"minDays":0,"maxDays":15.99,"amount":419}]',
    13.0,
    1500000,
    3.25,
    2100000,
    '[{"minDays":0,"maxDays":9.99,"amount":0},{"minDays":10,"maxDays":15.99,"amount":500},{"minDays":16,"maxDays":null,"amount":1000}]',
    10,
    20000,
    'nearest',
    'system',
    '2026-11-27T00:00:00.000Z',
    '2026-11-27T00:00:00.000Z'
FROM client_companies c
WHERE c.id = 'comp_1795676712883_t7la6';

CREATE TABLE IF NOT EXISTS payroll_manual_deductions (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES client_companies(id) ON DELETE RESTRICT,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    period TEXT NOT NULL,
    uniform_paise INTEGER NOT NULL DEFAULT 0,
    advance_paise INTEGER NOT NULL DEFAULT 0,
    room_paise INTEGER NOT NULL DEFAULT 0,
    lwf_paise INTEGER NOT NULL DEFAULT 0,
    employer_lwf_paise INTEGER NOT NULL DEFAULT 0,
    reason TEXT,
    entered_by TEXT NOT NULL,
    approval_status TEXT NOT NULL DEFAULT 'pending' CHECK(approval_status IN ('pending', 'approved', 'rejected')),
    approved_by TEXT,
    approved_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(client_id, employee_id, period)
);

CREATE INDEX IF NOT EXISTS idx_payroll_manual_ded_client_period
ON payroll_manual_deductions(client_id, period);

CREATE TABLE IF NOT EXISTS payroll_approvals (
    id TEXT PRIMARY KEY,
    payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    from_status TEXT,
    to_status TEXT NOT NULL,
    calculation_version INTEGER NOT NULL DEFAULT 1,
    performed_by TEXT NOT NULL,
    performed_at TEXT NOT NULL,
    remarks TEXT
);

CREATE INDEX IF NOT EXISTS idx_payroll_approvals_run
ON payroll_approvals(payroll_run_id, performed_at);
