import { describe, it, expect } from 'vitest';
import { createClient, type Client, type InStatement } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { EarningsEngine, invalidateEarningsLedgerCache } from '../lib/salary/earningsEngine';
import { PayrollProcessingEngine } from '../lib/payroll/payrollProcessingEngine';

const SNAPSHOT_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/rollback_test/case_with_shm/gowtham_erp.sqlite';
const REHEARSAL_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/recovery_rehearsal_final_20261128.sqlite';
const XLSX_PATH = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');
const PAHARPUR_ID = 'comp_1795676712883_t7la6';

function instrumentClient(raw: Client) {
  let queryCount = 0;
  let formulaQueries = 0;
  const wrapped = new Proxy(raw, {
    get(target, prop) {
      if (prop === 'execute') {
        return async (stmt: InStatement) => {
          queryCount += 1;
          const sql = typeof stmt === 'string' ? stmt : stmt.sql;
          if (sql.includes('salary_component_formula_versions') || sql.includes('salary_component_definitions')) {
            formulaQueries += 1;
          }
          return target.execute(stmt);
        };
      }
      const val = Reflect.get(target, prop);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
  return {
    client: wrapped,
    reset: () => { queryCount = 0; formulaQueries = 0; },
    getCounts: () => ({ queryCount, formulaQueries }),
  };
}

describe('P1 Verification — Formula N+1 Elimination & 156-Employee Parity', () => {
  it('reduces formula queries below 15 for both EarningsEngine and PayrollProcessingEngine', async () => {
    process.env.PAYROLL_DB_PATH = SNAPSHOT_DB;
    const rawDb = createClient({ url: `file:${SNAPSHOT_DB}` });
    const inst = instrumentClient(rawDb);
    try {
      invalidateEarningsLedgerCache();
      inst.reset();
      const t0 = performance.now();
      const ledger = await new EarningsEngine(inst.client).getMonthlyEarningsLedger({ month: '2026-09', weeklyOffWeekdays: [0] });
      const earningsMs = Math.round((performance.now() - t0) * 100) / 100;
      const earningsCounts = inst.getCounts();

      invalidateEarningsLedgerCache();
      inst.reset();
      const t1 = performance.now();
      const preview = await new PayrollProcessingEngine(inst.client).previewCompanyPayroll({ clientId: PAHARPUR_ID, period: '2026-09' });
      const previewMs = Math.round((performance.now() - t1) * 100) / 100;
      const previewCounts = inst.getCounts();

      console.log('P1_METRICS:', JSON.stringify({
        earnings: { ms: earningsMs, ...earningsCounts, rows: ledger.results.length },
        payrollPreview: { ms: previewMs, ...previewCounts, rows: preview.rows.length },
      }));

      expect(earningsCounts.formulaQueries).toBeLessThan(15);
      expect(previewCounts.formulaQueries).toBeLessThan(15);
      expect(ledger.results.length).toBeGreaterThan(0);
      expect(preview.rows.length).toBe(156);
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      rawDb.close();
    }
  });

  it('preserves exact 156-employee Paharpur calculations on isolated recovery rehearsal DB', async () => {
    process.env.PAYROLL_DB_PATH = REHEARSAL_DB;
    const db = createClient({ url: `file:${REHEARSAL_DB}` });
    try {
      invalidateEarningsLedgerCache();
      const preview = await new PayrollProcessingEngine(db).previewCompanyPayroll({ clientId: PAHARPUR_ID, period: '2026-09' });
      expect(preview.rows.length).toBe(156);

      const wb = XLSX.read(fs.readFileSync(XLSX_PATH), { type: 'buffer' });
      const paysheet = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Paysheet'], { header: 1, defval: '' });
      const xlByGe3p = new Map<string, any>();
      for (let i = 2; i < paysheet.length; i++) {
        const r = paysheet[i];
        const ge3p = String(r[1] || '').trim().toUpperCase();
        if (!ge3p.startsWith('GE3P')) continue;
        xlByGe3p.set(ge3p, {
          totalEarnings: Number(r[30] || 0),
          empPf: Number(r[31] || 0),
          empEsi: Number(r[32] || 0),
          pt: Number(r[33] || 0),
          canteen: Number(r[34] || 0),
          uniform: Number(r[35] || 0),
          advance: Number(r[36] || 0),
          room: Number(r[37] || 0),
          lwf: Number(r[38] || 0),
          totalDed: Number(r[39] || 0),
          netPay: Number(r[40] || 0),
          totalCtc: Number(r[47] || 0),
        });
      }

      const emps = (await db.execute({
        sql: `SELECT id, old_code FROM employees WHERE current_client_id = ? AND status != 'archived'`,
        args: [PAHARPUR_ID],
      })).rows as any[];
      const oldCodeMap = new Map(emps.map((e) => [String(e.id), String(e.old_code || '').toUpperCase()]));

      let mismatches = 0;
      let sumEarn = 0, sumDed = 0, sumNet = 0, sumCtc = 0;
      for (const row of preview.rows) {
        const xl = xlByGe3p.get(oldCodeMap.get(row.employeeId) || '');
        expect(xl).toBeDefined();
        sumEarn += row.totalEarnings;
        sumDed += row.totalDeductions;
        sumNet += row.netPay;
        sumCtc += row.totalCtc;
        if (
          Math.abs(row.totalEarnings - xl.totalEarnings) > 0.02 ||
          Math.abs(row.totalDeductions - xl.totalDed) > 0.01 ||
          Math.abs(row.netPay - xl.netPay) > 0.02 ||
          Math.abs(row.totalCtc - xl.totalCtc) > 0.02 ||
          Math.abs(row.empPf - xl.empPf) > 0.01 ||
          Math.abs(row.empEsi - xl.empEsi) > 0.01 ||
          Math.abs(row.uniform - xl.uniform) > 0.01 ||
          Math.abs(row.advance - xl.advance) > 0.01 ||
          Math.abs(row.room - xl.room) > 0.01 ||
          Math.abs(row.lwf - xl.lwf) > 0.01
        ) {
          mismatches++;
        }
      }

      const r2 = (n: number) => Math.round(n * 100) / 100;
      expect(mismatches).toBe(0);
      expect(r2(sumEarn)).toBe(2458077.94);
      expect(r2(sumDed)).toBe(445095);
      expect(r2(sumNet)).toBe(2012997);
      expect(r2(sumCtc)).toBe(2927099.94);
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
    }
  });
});
