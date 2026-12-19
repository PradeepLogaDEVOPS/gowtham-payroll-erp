import { describe, it, expect } from 'vitest';
import { createClient } from '@libsql/client';
import fs from 'node:fs';
import { EmployeeRepository } from '../lib/db/repositories/employeeRepository';

const ISO_SRC_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/pre_oct_cleanup_p4_iso_20261128_2121.sqlite';
const ISO_EMP_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/emp_creation_isolated.sqlite';
const PAHARPUR_ID = 'comp_1795676712883_t7la6';
const GOWTHAM_ID = 'comp_1795676828823_nkww6';
const AMMEGA_ID = 'comp_1795688144189_0bm6w';

describe('Production Cleanup & Employee Creation Verification (Isolated DB)', () => {
  it('retains CC-001, CC-002, CC-003 and makes newly created employees immediately visible via sortBy=recent with strict company isolation', async () => {
    for (const ext of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(ISO_EMP_DB + ext)) fs.unlinkSync(ISO_EMP_DB + ext);
      } catch {}
    }
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(ISO_SRC_DB + ext)) fs.copyFileSync(ISO_SRC_DB + ext, ISO_EMP_DB + ext);
    }
    process.env.PAYROLL_DB_PATH = ISO_EMP_DB;
    const db = createClient({ url: `file:${ISO_EMP_DB}` });

    try {
      const companiesRes = await db.execute({
        sql: 'SELECT id, code, name FROM client_companies ORDER BY code ASC',
      });
      const codes = companiesRes.rows.map((r: any) => r.code);
      expect(codes).toContain('CC-001');
      expect(codes).toContain('CC-002');
      expect(codes).toContain('CC-003');

      const repo = new EmployeeRepository(db);
      const beforePaharpur = await repo.list({ clientId: PAHARPUR_ID, limit: 50, offset: 0, sortBy: 'recent' });
      const beforeCount = beforePaharpur.total;
      expect(beforeCount).toBe(156);

      const created = await repo.create({
        current_client_id: PAHARPUR_ID,
        name: 'Isolated Test New Joiner',
        date_of_joining: '2026-11-29',
        designation: 'Technician',
        department: 'Operations',
        mobile: '9876543211',
        status: 'active',
      });

      expect(created.id).toBeTruthy();
      expect(created.employee_code).toBeTruthy();
      expect(created.current_client_id).toBe(PAHARPUR_ID);

      // Immediately visible at index 0 when sortBy='recent' even with 157 employees & limit=50
      const afterPaharpur = await repo.list({ clientId: PAHARPUR_ID, limit: 50, offset: 0, sortBy: 'recent' });
      expect(afterPaharpur.total).toBe(157);
      expect(afterPaharpur.employees[0].id).toBe(created.id);
      expect(afterPaharpur.employees[0].employee_code).toBe(created.employee_code);

      // Search & status filters
      const searchHit = await repo.list({ clientId: PAHARPUR_ID, search: created.employee_code, limit: 50, offset: 0 });
      expect(searchHit.total).toBe(1);
      expect(searchHit.employees[0].id).toBe(created.id);

      const inactiveSearch = await repo.list({ clientId: PAHARPUR_ID, status: 'inactive', search: created.employee_code, limit: 50, offset: 0 });
      expect(inactiveSearch.total).toBe(0);

      // Strict company isolation: must NOT appear in CC-002 or CC-003
      const gowthamList = await repo.list({ clientId: GOWTHAM_ID, limit: 500, offset: 0 });
      const ammegaList = await repo.list({ clientId: AMMEGA_ID, limit: 500, offset: 0 });
      expect(gowthamList.total).toBe(94);
      expect(ammegaList.total).toBe(47);
      expect(gowthamList.employees.some((e) => e.id === created.id)).toBe(false);
      expect(ammegaList.employees.some((e) => e.id === created.id)).toBe(false);
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
      for (const ext of ['', '-wal', '-shm']) {
        try {
          if (fs.existsSync(ISO_EMP_DB + ext)) fs.unlinkSync(ISO_EMP_DB + ext);
        } catch {}
      }
    }
  });
});
