import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getDatabaseClient, queryOne, queryAll } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import fs from 'fs';
import path from 'path';

describe('Performance Optimization & Duplicate Prevention Verification', () => {
  beforeAll(async () => {
    await runMigrations();
  });

  afterAll(async () => {
    const client = getDatabaseClient();
    await client.execute('PRAGMA foreign_keys = OFF;');
    await client.execute("DELETE FROM payroll_employee_details WHERE id LIKE 'ped_%'");
    await client.execute("DELETE FROM payroll_runs WHERE id LIKE 'run_dupe_%'");
    await client.execute("DELETE FROM salary_structures WHERE id LIKE 'sal_1_%' OR id LIKE 'sal_2_%' OR id LIKE 'sal_struct_det_%'");
    await client.execute("DELETE FROM employee_deployments WHERE employee_id LIKE 'emp_%dupe_%' OR client_id LIKE 'client_%dupe_%'");
    await client.execute("DELETE FROM employees WHERE id LIKE 'emp_%dupe_%' OR employee_code LIKE 'E_DUP_%' OR employee_code LIKE 'E_DET_%'");
    await client.execute("DELETE FROM client_companies WHERE id LIKE 'client_%dupe_%' OR code LIKE 'C_DUP_%' OR code LIKE 'C_DET_%'");
    await client.execute('PRAGMA foreign_keys = ON;');
  });

  describe('Part A: Performance Optimization Checks', () => {
    it('should not have transition-[margin] on layout.tsx main wrapper', () => {
      const layoutPath = path.resolve(process.cwd(), 'app/(app)/layout.tsx');
      const content = fs.readFileSync(layoutPath, 'utf-8');
      expect(content).not.toContain('transition-[margin]');
    });

    it('should include AbortController in useAuth.tsx', () => {
      const authPath = path.resolve(process.cwd(), 'lib/hooks/useAuth.tsx');
      const content = fs.readFileSync(authPath, 'utf-8');
      expect(content).toContain('new AbortController()');
      expect(content).toContain('controller.abort()');
    });

    it('should include AbortController in dashboard and detail pages', () => {
      const dashPath = path.resolve(process.cwd(), 'app/(app)/dashboard/page.tsx');
      const clientDetailPath = path.resolve(process.cwd(), 'app/(app)/clients/[id]/page.tsx');
      const empDetailPath = path.resolve(process.cwd(), 'app/(app)/employees/[id]/page.tsx');

      expect(fs.readFileSync(dashPath, 'utf-8')).toContain('new AbortController()');
      expect(fs.readFileSync(clientDetailPath, 'utf-8')).toContain('new AbortController()');
      expect(fs.readFileSync(empDetailPath, 'utf-8')).toContain('new AbortController()');
    });

    it('should have memoized UserDropdown in Header.tsx', () => {
      const headerPath = path.resolve(process.cwd(), 'components/layout/Header.tsx');
      const content = fs.readFileSync(headerPath, 'utf-8');
      expect(content).toContain('const UserDropdown = memo(');
      expect(content).toContain('export const Header = memo(');
    });
  });

  describe('Part B: Database Duplicate Prevention Indexes', () => {
    it('should enforce unique constraint on salary_structures(employee_id, effective_from_date) WHERE is_active = 1', async () => {
      const client = getDatabaseClient();
      const testEmpId = `emp_test_dupe_${Date.now()}`;
      const testClientId = `client_test_dupe_${Date.now()}`;
      const now = new Date().toISOString();

      // Ensure client and employee exist
      await client.execute({
        sql: `INSERT OR IGNORE INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        args: [testClientId, `C_DUP_${Date.now()}`, 'Dupe Test Co', 'Admin', '9999999999', 'test@test.com', now, now],
      });

      await client.execute({
        sql: `INSERT OR IGNORE INTO employees (id, employee_code, current_client_id, name, designation, department, mobile, date_of_joining, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        args: [testEmpId, `E_DUP_${Date.now()}`, testClientId, 'Dupe Emp', 'Worker', 'Ops', '9999999999', '2026-01-01', now, now],
      });

      const effectiveDate = '2026-04-01';

      // First structure
      await client.execute({
        sql: `INSERT INTO salary_structures (
                id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
                total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from,
                effective_from_date, status, is_active, version, created_at, updated_at
              ) VALUES (?, ?, ?, 'monthly_fixed', 2000000, 2000000, 200000, 1800000, 2200000, ?, ?, 'active', 1, 1, ?, ?)`,
        args: [`sal_1_${Date.now()}`, testEmpId, testClientId, effectiveDate, effectiveDate, now, now],
      });

      // Second structure with same employee and effective_from_date while is_active = 1 must fail
      let threw = false;
      try {
        await client.execute({
          sql: `INSERT INTO salary_structures (
                  id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
                  total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from,
                  effective_from_date, status, is_active, version, created_at, updated_at
                ) VALUES (?, ?, ?, 'monthly_fixed', 2500000, 2500000, 250000, 2250000, 2750000, ?, ?, 'active', 1, 2, ?, ?)`,
          args: [`sal_2_${Date.now()}`, testEmpId, testClientId, effectiveDate, effectiveDate, now, now],
        });
      } catch (err: any) {
        threw = true;
        expect(err.message.toLowerCase()).toContain('unique');
      }
      expect(threw).toBe(true);
    });

    it('should enforce unique constraint on payroll_employee_details(payroll_run_id, employee_id)', async () => {
      const client = getDatabaseClient();
      const runId = `run_dupe_${Date.now()}`;
      const empId = `emp_det_dupe_${Date.now()}`;
      const clientId = `client_det_dupe_${Date.now()}`;
      const now = new Date().toISOString();

      await client.execute({
        sql: `INSERT OR IGNORE INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        args: [clientId, `C_DET_${Date.now()}`, 'Det Co', 'Admin', '9999999999', 'test@test.com', now, now],
      });

      await client.execute({
        sql: `INSERT OR IGNORE INTO employees (id, employee_code, current_client_id, name, designation, department, mobile, date_of_joining, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        args: [empId, `E_DET_${Date.now()}`, clientId, 'Det Emp', 'Worker', 'Ops', '9999999999', '2026-01-01', now, now],
      });

      await client.execute({
        sql: `INSERT INTO payroll_runs (id, payroll_period, client_id, status, created_at, updated_at)
              VALUES (?, '2026-11', ?, 'draft', ?, ?)`,
        args: [runId, clientId, now, now],
      });

      const salStructId = `sal_struct_det_${Date.now()}`;
      await client.execute({
        sql: `INSERT INTO salary_structures (
                id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
                total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from,
                effective_from_date, status, is_active, version, created_at, updated_at
              ) VALUES (?, ?, ?, 'monthly_fixed', 2000000, 2000000, 200000, 1800000, 2200000, '2026-11-01', '2026-11-01', 'active', 1, 1, ?, ?)`,
        args: [salStructId, empId, clientId, now, now],
      });

      await client.execute({
        sql: `INSERT INTO payroll_employee_details (
                id, payroll_run_id, employee_id, structure_id, fixed_gross_paise, earned_gross_paise,
                total_deductions_paise, net_payable_paise, employer_cost_paise, present_days,
                absent_days, half_days, paid_leaves, weekly_offs, holidays, payable_days, ot_hours,
                snapshot_json, created_at
              ) VALUES (?, ?, ?, ?, 2000000, 2000000, 200000, 1800000, 2200000, 26, 0, 0, 0, 4, 0, 30, 0, '{}', ?)`,
        args: [`ped_1_${Date.now()}`, runId, empId, salStructId, now],
      });

      let threw = false;
      try {
        await client.execute({
          sql: `INSERT INTO payroll_employee_details (
                  id, payroll_run_id, employee_id, structure_id, fixed_gross_paise, earned_gross_paise,
                  total_deductions_paise, net_payable_paise, employer_cost_paise, present_days,
                  absent_days, half_days, paid_leaves, weekly_offs, holidays, payable_days, ot_hours,
                  snapshot_json, created_at
                ) VALUES (?, ?, ?, ?, 2000000, 2000000, 200000, 1800000, 2200000, 26, 0, 0, 0, 4, 0, 30, 0, '{}', ?)`,
          args: [`ped_2_${Date.now()}`, runId, empId, salStructId, now],
        });
      } catch (err: any) {
        threw = true;
        expect(err.message.toLowerCase()).toContain('unique');
      }
      expect(threw).toBe(true);
    });

    it('should have 409 status check in SalaryStructureFormDialog.tsx', () => {
      const formPath = path.resolve(process.cwd(), 'components/salary/SalaryStructureFormDialog.tsx');
      const content = fs.readFileSync(formPath, 'utf-8');
      expect(content).toContain('status === 409');
      expect(content).toContain('Duplicate Salary Structure');
    });
  });
});
