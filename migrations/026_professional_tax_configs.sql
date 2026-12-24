-- Migration 026: Dedicated Professional Tax (PT) Configuration
-- Supports Global PT defaults (client_scope='all', client_id=NULL)
-- and Company-specific overrides (client_scope='company', client_id=<company_id>),
-- with Draft/Active/Inactive lifecycle, Effective From/To, Versioning, and Audit safety.

CREATE TABLE IF NOT EXISTS payroll_pt_configs (
    id TEXT PRIMARY KEY,
    client_scope TEXT NOT NULL CHECK(client_scope IN ('all', 'company')),
    client_id TEXT REFERENCES client_companies(id) ON DELETE RESTRICT,
    version INTEGER NOT NULL DEFAULT 1,
    name TEXT NOT NULL,
    slabs_json TEXT NOT NULL,
    effective_from TEXT NOT NULL,
    effective_to TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'inactive')),
    is_active INTEGER NOT NULL DEFAULT 0 CHECK(is_active IN (0, 1)),
    reason TEXT,
    created_by TEXT,
    updated_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (
        (client_scope = 'all' AND client_id IS NULL) OR
        (client_scope = 'company' AND client_id IS NOT NULL)
    ),
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
    CHECK (
        (status = 'active' AND is_active = 1) OR
        (status IN ('draft', 'inactive') AND is_active = 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_payroll_pt_configs_scope_active
ON payroll_pt_configs(client_scope, client_id, status, is_active, effective_from, effective_to);

CREATE INDEX IF NOT EXISTS idx_payroll_pt_configs_version
ON payroll_pt_configs(client_scope, client_id, version DESC);
