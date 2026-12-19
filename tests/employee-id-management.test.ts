import { describe, it, expect } from 'vitest';
import { EmployeeRepository } from '../lib/db/repositories/employeeRepository';
import { getDatabaseClient, queryAll, queryOne } from '../lib/db/sqlite';

describe('Employee ID Management & Controlled Mapping System', () => {
  const employeeRepo = new EmployeeRepository();

  it('1. Verifies all 156 employees have sequential ERP IDs (EMP0001 to EMP0156)', async () => {
    const { employees, total } = await employeeRepo.list({ limit: 200 });
    expect(total).toBe(156);
    expect(employees.length).toBe(156);

    // Verify format and sequential ordering
    for (let i = 0; i < employees.length; i++) {
      const expectedCode = `EMP${String(i + 1).padStart(4, '0')}`;
      expect(employees[i].employee_code).toBe(expectedCode);
      expect(employees[i].old_code).toBeTruthy();
      expect(employees[i].old_code?.startsWith('GE3P')).toBe(true);
    }
  });

  it('2. Automatically generates next sequential ERP ID (EMP0157) without reusing IDs', async () => {
    const nextCode = await employeeRepo.generateNextCode();
    expect(nextCode).toBe('EMP0157');
  });

  it('3. Finds employee by new ERP ID and by legacy Client ID', async () => {
    // Lookup by new ERP ID
    const empByNew = await employeeRepo.findByCode('EMP0001');
    expect(empByNew).not.toBeNull();
    expect(empByNew?.employee_code).toBe('EMP0001');
    expect(empByNew?.name).toBe('ROJA');
    expect(empByNew?.old_code).toBe('GE3P0007');

    // Search query finds employee using new ERP ID
    const searchNew = await employeeRepo.list({ search: 'EMP0001' });
    expect(searchNew.employees.length).toBeGreaterThanOrEqual(1);
    expect(searchNew.employees[0].id).toBe(empByNew?.id);

    // Search query finds employee using legacy Client ID
    const searchOld = await employeeRepo.list({ search: 'GE3P0007' });
    expect(searchOld.employees.length).toBeGreaterThanOrEqual(1);
    expect(searchOld.employees[0].id).toBe(empByNew?.id);
  });

  it('4. Preserves employee salary structures and attendance associations via internal UUID', async () => {
    const emp = await employeeRepo.findByCode('EMP0001');
    expect(emp).not.toBeNull();

    // Check salary structure mapping
    const struct = await queryOne<{ employee_id: string; total_actual_earnings_paise: number }>(
      'SELECT employee_id, total_actual_earnings_paise FROM salary_structures WHERE employee_id = ? AND is_active = 1',
      [emp!.id]
    );
    expect(struct).not.toBeNull();
    expect(struct?.employee_id).toBe(emp!.id);

    // Check attendance records mapping
    const attCount = await queryOne<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM daily_attendance WHERE employee_id = ?',
      [emp!.id]
    );
    expect(attCount?.cnt).toBeGreaterThan(0);

    // Check monthly earnings records mapping
    const mer = await queryOne<{ employee_id: string; total_earnings_paise: number }>(
      'SELECT employee_id, total_earnings_paise FROM monthly_earnings_records WHERE employee_id = ? AND month = ?',
      [emp!.id, '2026-09']
    );
    expect(mer).not.toBeNull();
    expect(mer?.employee_id).toBe(emp!.id);
  });

  it('5. Confirms zero loss across all financial metrics and record counts', async () => {
    const earningsSum = await queryOne<{
      count: number;
      sum_total_actual: number;
      sum_total_earnings: number;
      sum_bonus: number;
    }>(`
      SELECT 
        COUNT(*) as count,
        SUM(total_actual_earnings_paise) as sum_total_actual,
        SUM(total_earnings_paise) as sum_total_earnings,
        SUM(bonus_paise) as sum_bonus
      FROM monthly_earnings_records
    `);

    expect(earningsSum?.count).toBe(156);
    expect(earningsSum?.sum_total_actual).toBe(213536900); // ₹21,35,369.00
    expect(earningsSum?.sum_total_earnings).toBe(236109400); // ₹23,61,094.00
    expect(earningsSum?.sum_bonus).toBe(15614800); // ₹1,56,148.00
  });
});
