import { describe, it, expect } from 'vitest';
import { createClient, type Client, type InStatement } from '@libsql/client';
import { SalaryRepository } from '../lib/db/repositories/salaryRepository';
import { EmployeeRepository } from '../lib/db/repositories/employeeRepository';

const SNAPSHOT_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/rollback_test/case_with_shm/gowtham_erp.sqlite';
const PAHARPUR_ID = 'comp_1795676712883_t7la6';

function instrumentClient(raw: Client) {
  let queryCount = 0;
  const wrapped = new Proxy(raw, {
    get(target, prop) {
      if (prop === 'execute') {
        return async (stmt: InStatement) => {
          queryCount += 1;
          return target.execute(stmt);
        };
      }
      const val = Reflect.get(target, prop);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
  return {
    client: wrapped,
    reset: () => { queryCount = 0; },
    getCount: () => queryCount,
  };
}

describe('P2 Verification — Batch Component Query, Pagination & Summary Projection', () => {
  it('replaces 168 per-structure component queries with 1 batch query and accounts for all 168 structures and 780 components', async () => {
    process.env.PAYROLL_DB_PATH = SNAPSHOT_DB;
    const rawDb = createClient({ url: `file:${SNAPSHOT_DB}` });
    const inst = instrumentClient(rawDb);
    try {
      const repo = new SalaryRepository(inst.client);
      inst.reset();
      const t0 = performance.now();
      const activeAll = await repo.listStructures({ status: 'active', limit: 1000 });
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      const queries = inst.getCount();

      expect(queries).toBe(3); // COUNT + structures + 1 batch IN (...) components
      expect(activeAll.total).toBe(166);
      expect(activeAll.structures.length).toBe(166);

      const all = await repo.listStructures({ status: 'all', limit: 1000 });
      expect(all.total).toBe(168);
      expect(all.structures.length).toBe(168);

      const paharpurStructs = all.structures.filter((s) => s.client_id === PAHARPUR_ID);
      const syntheticStructs = all.structures.filter((s) => s.client_id !== PAHARPUR_ID);
      expect(paharpurStructs.length).toBe(156);
      expect(syntheticStructs.length).toBe(12);
      expect(syntheticStructs.filter((s) => s.status === 'approved').length).toBe(2);

      const totalComponents = all.structures.reduce((sum, s) => sum + (s.components?.length || 0), 0);
      expect(totalComponents).toBe(780);

      // Verify sort_order preservation on every structure
      for (const s of all.structures) {
        const orders = (s.components || []).map((c) => c.sort_order);
        const sorted = [...orders].sort((a, b) => a - b);
        expect(orders).toEqual(sorted);
      }

      // Verify pagination completeness across pages of 25
      const pagedIds = new Set<string>();
      for (let offset = 0; offset < all.total; offset += 25) {
        const page = await repo.listStructures({ status: 'all', limit: 25, offset });
        for (const s of page.structures) pagedIds.add(s.id);
      }
      expect(pagedIds.size).toBe(168);

      const payloadKB = Math.round((Buffer.byteLength(JSON.stringify(activeAll), 'utf8') / 1024) * 10) / 10;
      const page25 = await repo.listStructures({ status: 'active', limit: 25, offset: 0 });
      const page25KB = Math.round((Buffer.byteLength(JSON.stringify(page25), 'utf8') / 1024) * 10) / 10;
      console.log('P2_SALARY_METRICS:', JSON.stringify({ queries, ms, activeTotal: activeAll.total, allTotal: all.total, totalComponents, payload1000KB: payloadKB, page25KB }));
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      rawDb.close();
    }
  });

  it('verifies EmployeeRepository pagination completeness and PII-free summary projection', async () => {
    process.env.PAYROLL_DB_PATH = SNAPSHOT_DB;
    const rawDb = createClient({ url: `file:${SNAPSHOT_DB}` });
    try {
      const empRepo = new EmployeeRepository(rawDb);

      const fullAll = await empRepo.list({ status: 'active', limit: 1000, fields: 'full' });
      const summaryAll = await empRepo.list({ status: 'active', limit: 1000, fields: 'summary' });
      expect(fullAll.total).toBe(304);
      expect(summaryAll.total).toBe(304);
      expect(summaryAll.employees.length).toBe(304);

      const fullKB = Math.round((Buffer.byteLength(JSON.stringify(fullAll), 'utf8') / 1024) * 10) / 10;
      const summaryKB = Math.round((Buffer.byteLength(JSON.stringify(summaryAll), 'utf8') / 1024) * 10) / 10;
      expect(summaryKB).toBeLessThan(fullKB);

      const sample: any = summaryAll.employees[0];
      expect(sample.id).toBeTruthy();
      expect(sample.employee_code).toBeTruthy();
      expect(sample.name).toBeTruthy();
      for (const forbidden of ['pan', 'aadhar_card', 'bank_account_no', 'ifsc_code', 'bank_name', 'esi_number', 'uan', 'pf_number', 'present_address', 'permanent_address', 'mobile', 'email']) {
        expect(sample[forbidden]).toBeUndefined();
      }

      // Pagination completeness across pages of 25
      const pagedIds = new Set<string>();
      for (let offset = 0; offset < summaryAll.total; offset += 25) {
        const page = await empRepo.list({ status: 'active', limit: 25, offset, fields: 'summary' });
        for (const e of page.employees) pagedIds.add(e.id);
      }
      expect(pagedIds.size).toBe(304);

      // Search & client filter regression
      const ppe004 = await empRepo.list({ clientId: PAHARPUR_ID, search: 'PPE004', fields: 'summary' });
      expect(ppe004.employees.length).toBe(1);
      expect(ppe004.employees[0].employee_code).toBe('PPE004');

      console.log('P2_EMPLOYEE_METRICS:', JSON.stringify({ total: summaryAll.total, fullKB, summaryKB }));
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      rawDb.close();
    }
  });
});
