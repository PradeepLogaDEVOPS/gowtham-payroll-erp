import { describe, it } from 'vitest';
import { createClient, type Client, type InStatement } from '@libsql/client';
import { AttendanceRepository } from '../lib/db/repositories/attendanceRepository';
import { PayrollProcessingEngine } from '../lib/payroll/payrollProcessingEngine';
import { SalaryRepository } from '../lib/db/repositories/salaryRepository';
import { AuditRepository } from '../lib/db/repositories/auditRepository';
import { EarningsEngine, invalidateEarningsLedgerCache } from '../lib/salary/earningsEngine';

const REHEARSAL_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/recovery_rehearsal_final_20261128.sqlite';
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
  return { client: wrapped, reset: () => { queryCount = 0; }, getCount: () => queryCount };
}

describe('Part 1 Deep Performance Audit (Isolated Rehearsal DB)', () => {
  it('benchmarks remaining repositories and engines', async () => {
    process.env.PAYROLL_DB_PATH = REHEARSAL_DB;
    const rawDb = createClient({ url: `file:${REHEARSAL_DB}` });
    const inst = instrumentClient(rawDb);

    async function bench(label: string, fn: () => Promise<any>) {
      inst.reset();
      const t0 = performance.now();
      const res = await fn();
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      const queries = inst.getCount();
      const payloadKB = Math.round((Buffer.byteLength(JSON.stringify(res), 'utf8') / 1024) * 10) / 10;
      return { label, ms, queries, payloadKB };
    }

    try {
      const attRepo = new AttendanceRepository(inst.client);
      const engine = new PayrollProcessingEngine(inst.client);
      const salRepo = new SalaryRepository(inst.client);
      const auditRepo = new AuditRepository(inst.client);

      const out = [];
      out.push(await bench('AttendanceRepository.getDailyRecords(Paharpur, 2026-09)', () => attRepo.getDailyRecords({ clientId: PAHARPUR_ID, month: '2026-09' })));
      out.push(await bench('AttendanceRepository.getComprehensiveMonthlySummary(Paharpur, 2026-09)', () => attRepo.getComprehensiveMonthlySummary({ clientId: PAHARPUR_ID, month: '2026-09' })));
      out.push(await bench('SalaryRepository.listComponentDefinitions', () => salRepo.listComponentDefinitions()));
      out.push(await bench('SalaryRepository.listRevisions(limit=50)', () => salRepo.listRevisions({ limit: 50 })));
      out.push(await bench('SalaryRepository.getKPIs(all)', () => salRepo.getKPIs('all')));
      out.push(await bench('PayrollProcessingEngine.getPayrollRunSnapshot(Paharpur, 2026-09)', () => engine.getPayrollRunSnapshot({ clientId: PAHARPUR_ID, period: '2026-09' })));
      out.push(await bench('PayrollProcessingEngine.listPayrollRuns(Paharpur)', () => engine.listPayrollRuns({ clientId: PAHARPUR_ID })));
      invalidateEarningsLedgerCache();
      out.push(await bench('EarningsEngine.getMonthlyEarningsLedger(Paharpur, 2026-09)', () => new EarningsEngine(inst.client).getMonthlyEarningsLedger({ month: '2026-09', clientId: PAHARPUR_ID, weeklyOffWeekdays: [0] })));
      out.push(await bench('AuditRepository.list(limit=50)', () => auditRepo.list({ limit: 50 })));

      console.log('DEEP_PERF_BENCH:', JSON.stringify(out, null, 2));
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      rawDb.close();
    }
  });
});
