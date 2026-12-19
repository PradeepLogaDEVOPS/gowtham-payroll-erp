import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import {
  EmployeeRepository,
  compareEmployeeCodesNumeric,
} from '@/lib/db/repositories/employeeRepository';

const SCRATCH_DB_PATH = path.resolve(
  'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\emp_sorting_test.sqlite'
);

describe('Employee Management — Numeric Employee ID Sorting & Pagination', () => {
  let db: Client;
  let repo: EmployeeRepository;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.executeMultiple(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        status TEXT DEFAULT 'active'
      );
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT NOT NULL,
        old_code TEXT,
        current_client_id TEXT NOT NULL,
        name TEXT NOT NULL,
        gender TEXT DEFAULT '',
        date_of_birth TEXT,
        date_of_joining TEXT,
        father_name TEXT,
        husband_name TEXT,
        designation TEXT,
        department TEXT,
        work_location TEXT,
        mobile TEXT,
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
        status TEXT DEFAULT 'active',
        actual_gross_salary_paise INTEGER DEFAULT 0,
        notice_given_date TEXT,
        spot_resignation_date TEXT,
        relieving_date TEXT,
        reason_for_leaving TEXT,
        remarks TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO client_companies (id, name, code) VALUES ('comp_p', 'Paharpur', 'CC-001');
    `);

    // Insert 182 employees in shuffled order + unpadded PPE2/PPE10 edge case
    for (let i = 182; i >= 1; i--) {
      const code = `PPE${String(i).padStart(3, '0')}`;
      await db.execute({
        sql: `INSERT INTO employees (id, employee_code, current_client_id, name, status) VALUES (?, ?, 'comp_p', ?, 'active')`,
        args: [`emp_${i}`, code, `Employee ${i}`],
      });
    }
    repo = new EmployeeRepository(db);
  });

  afterAll(async () => {
    db.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {}
  });

  it('compares employee codes numerically rather than lexicographically', () => {
    const sample = ['PPE100', 'PPE009', 'PPE010', 'PPE001', 'PPE182', 'PPE099', 'PPE002', 'PPE2', 'PPE10'];
    const sorted = [...sample].sort(compareEmployeeCodesNumeric);
    expect(sorted[0]).toBe('PPE001');
    expect(sorted[sorted.length - 1]).toBe('PPE182');
    expect(sorted.indexOf('PPE2')).toBeLessThan(sorted.indexOf('PPE10'));
    expect(sorted.indexOf('PPE009')).toBeLessThan(sorted.indexOf('PPE010'));
    expect(sorted.indexOf('PPE099')).toBeLessThan(sorted.indexOf('PPE100'));
  });

  it('sorts PPE001..PPE182 numerically across 50-row pagination pages', async () => {
    const p1 = await repo.list({ clientId: 'comp_p', status: 'active', limit: 50, offset: 0, sortBy: 'code' });
    const p2 = await repo.list({ clientId: 'comp_p', status: 'active', limit: 50, offset: 50, sortBy: 'code' });
    const p3 = await repo.list({ clientId: 'comp_p', status: 'active', limit: 50, offset: 100, sortBy: 'code' });
    const p4 = await repo.list({ clientId: 'comp_p', status: 'active', limit: 50, offset: 150, sortBy: 'code' });

    expect(p1.total).toBe(182);
    expect(p1.employees[0].employee_code).toBe('PPE001');
    expect(p1.employees[49].employee_code).toBe('PPE050');
    expect(p2.employees[0].employee_code).toBe('PPE051');
    expect(p2.employees[49].employee_code).toBe('PPE100');
    expect(p3.employees[0].employee_code).toBe('PPE101');
    expect(p3.employees[49].employee_code).toBe('PPE150');
    expect(p4.employees[0].employee_code).toBe('PPE151');
    expect(p4.employees[31].employee_code).toBe('PPE182');
  });

  it('updates an employee on a later page to relieved without affecting sort order of remaining active employees', async () => {
    await repo.update('emp_120', { status: 'relieved', relieving_date: '2026-09-30' });
    const activeAfter = await repo.list({ clientId: 'comp_p', status: 'active', limit: 200, offset: 0, sortBy: 'code' });
    expect(activeAfter.total).toBe(181);
    expect(activeAfter.employees.some((e) => e.id === 'emp_120')).toBe(false);
    expect(activeAfter.employees[0].employee_code).toBe('PPE001');
    expect(activeAfter.employees[180].employee_code).toBe('PPE182');
  });
});
