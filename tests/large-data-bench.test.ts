import { describe, it, expect } from 'vitest';
import { createClient, type Client, type InStatement } from '@libsql/client';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDatabase } from '../lib/db/schema';
import { AttendanceRepository } from '../lib/db/repositories/attendanceRepository';
import { EmployeeRepository } from '../lib/db/repositories/employeeRepository';
import { SalaryRepository } from '../lib/db/repositories/salaryRepository';

const BENCH_10K_DB = path.join(os.tmpdir(), 'bench_10k.sqlite');
const CID = 'comp_10k_bench';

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
  return { client: wrapped, reset: () => { queryCount = 0; }, getCount: () => queryCount };
}

describe('Large-Data 10,000-Employee Benchmark', () => {
  it('seeds 10,000 synthetic employees, salary structures, and 30,000 attendance rows in isolated DB and measures baseline', async () => {
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(BENCH_10K_DB + ext)) fs.unlinkSync(BENCH_10K_DB + ext);
    }
    process.env.PAYROLL_DB_PATH = BENCH_10K_DB;
    const rawDb = createClient({ url: `file:${BENCH_10K_DB}` });
    await initDatabase(rawDb);

    try {
      const now = new Date().toISOString();
      await rawDb.execute({
        sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at) VALUES (?, 'CC-10K', 'Scale Test 10K Co', 'Admin', '9999999999', '10k@test.local', 'active', ?, ?)`,
        args: [CID, now, now],
      });

      const tx = await rawDb.transaction('write');
      for (let i = 0; i < 10000; i++) {
        const eid = `emp_10k_${i}`;
        const code = `SK${String(i + 1).padStart(5, '0')}`;
        await tx.execute({
          sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, actual_gross_salary_paise, created_at, updated_at)
                VALUES (?, ?, ?, ?, '2026-01-01', 'Operator', 'Ops', '9876543210', 'active', 1500000, ?, ?)`,
          args: [eid, code, CID, `Scale Worker ${i + 1}`, now, now],
        });
        await tx.execute({
          sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date, status, is_active, version, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise, created_at, updated_at)
                VALUES (?, ?, ?, 'monthly_fixed', 1500000, 1500000, 0, 1500000, 1500000, '2026-01-01', '2026-01-01', 'active', 1, 1, 800000, 400000, 200000, 100000, 0, 1500000, ?, ?)`,
          args: [`sal_10k_${i}`, eid, CID, now, now],
        });
        // 3 days of Oct attendance per employee = 30,000 rows
        for (const d of ['2026-10-01', '2026-10-02', '2026-10-03']) {
          await tx.execute({
            sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, ot_hours, created_at, updated_at)
                  VALUES (?, ?, ?, ?, 'P', 8, 1, ?, ?)`,
            args: [`att_${eid}_${d}`, eid, CID, d, now, now],
          });
        }
      }
      await tx.commit();

      const inst = instrumentClient(rawDb);
      const empRepo = new EmployeeRepository(inst.client);
      const attRepo = new AttendanceRepository(inst.client);
      const salRepo = new SalaryRepository(inst.client);

      const measure = async (label: string, fn: () => Promise<any>) => {
        inst.reset();
        const t0 = performance.now();
        const res = await fn();
        const ms = Math.round((performance.now() - t0) * 100) / 100;
        const payloadKB = Math.round((Buffer.byteLength(JSON.stringify(res), 'utf8') / 1024) * 10) / 10;
        return { label, ms, queries: inst.getCount(), payloadKB };
      };

      const m1 = await measure('BEFORE_emp_list_5000_full', () => empRepo.list({ clientId: CID, limit: 5000 }));
      const m2 = await measure('BEFORE_att_getDailyRecords_30k', () => attRepo.getDailyRecords({ clientId: CID, month: '2026-10' }));
      const m3 = await measure('BEFORE_sal_listStructures_1000', () => salRepo.listStructures({ clientId: CID, status: 'active', limit: 1000 }));

      // AFTER optimizations on 10,000-employee isolated dataset:
      const a1 = await measure('AFTER_emp_list_10000_summary_unlimited', () => empRepo.list({ clientId: CID, fields: 'summary' }));
      const a2 = await measure('AFTER_att_getExistingDateKeys_30k', async () => {
        const keys = await attRepo.getExistingDateKeys({ clientId: CID, month: '2026-10' });
        return { keyCount: keys.size };
      });
      const a3 = await measure('AFTER_att_listDailyRecordsPaginated_50', () => attRepo.listDailyRecordsPaginated({ clientId: CID, month: '2026-10', date: '2026-10-01', limit: 50, offset: 0 }));
      const a4 = await measure('AFTER_sal_listStructures_50', () => salRepo.listStructures({ clientId: CID, status: 'active', limit: 50, offset: 0 }));

      // Verify exact counts & company isolation
      const empAll = await empRepo.list({ clientId: CID, fields: 'summary' });
      expect(empAll.employees.length).toBe(10000);
      expect(empAll.total).toBe(10000);

      const keys = await attRepo.getExistingDateKeys({ clientId: CID, month: '2026-10' });
      expect(keys.size).toBe(30000);

      const attPage = await attRepo.listDailyRecordsPaginated({ clientId: CID, month: '2026-10', date: '2026-10-01', limit: 50, offset: 0 });
      expect(attPage.records.length).toBe(50);
      expect(attPage.total).toBe(10000);
      expect(attPage.hasMore).toBe(true);

      const salPage = await salRepo.listStructures({ clientId: CID, status: 'active', limit: 50, offset: 0 });
      expect(salPage.structures.length).toBe(50);
      expect(salPage.total).toBe(10000);

      const isolatedOther = await empRepo.list({ clientId: 'comp_other_isolated', fields: 'summary' });
      expect(isolatedOther.total).toBe(0);

      console.log('LARGE_10K_BENCHMARK:', JSON.stringify({ before: [m1, m2, m3], after: [a1, a2, a3, a4] }, null, 2));
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      rawDb.close();
      for (const ext of ['', '-wal', '-shm']) {
        try {
          if (fs.existsSync(BENCH_10K_DB + ext)) fs.unlinkSync(BENCH_10K_DB + ext);
        } catch {
          // Ignore Windows handle release delay
        }
      }
    }
  }, 60000);
});
