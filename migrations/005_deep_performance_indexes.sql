-- Migration 005: Deep System Performance & Query Optimization Indexes
-- Supports 5,000 employees, 80+ client companies, salary history, and audit log lookups

-- 1. Employee Salary Payments & Disbursements
CREATE INDEX IF NOT EXISTS idx_salary_payments_run_status ON employee_salary_payments(payroll_run_id, payment_status);
CREATE INDEX IF NOT EXISTS idx_salary_payments_emp_status ON employee_salary_payments(employee_id, payment_status);

-- 2. Salary Structures & Component Lookups
CREATE INDEX IF NOT EXISTS idx_salary_structures_effective ON salary_structures(employee_id, status, effective_from, effective_to);
CREATE INDEX IF NOT EXISTS idx_salary_components_structure_sort ON salary_structure_components(structure_id, sort_order);

-- 3. System Audit Log Lookups
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_client_time ON audit_logs(client_id, timestamp DESC);

-- 4. Billing, Invoices & Collections
CREATE INDEX IF NOT EXISTS idx_invoices_period_client_status ON client_invoices(billing_period, client_id, status);
CREATE INDEX IF NOT EXISTS idx_receipts_invoice_date ON client_receipts(invoice_id, payment_date);
CREATE INDEX IF NOT EXISTS idx_receipts_client_date ON client_receipts(client_id, payment_date);
