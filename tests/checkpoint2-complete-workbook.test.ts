import { describe, it, expect } from 'vitest';
import { createClient } from '@libsql/client';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { PayrollProcessingEngine } from '../lib/payroll/payrollProcessingEngine';
import { buildCompletePayrollWorkbook } from '../lib/excel/payrollExport';

const RECOVERY_SRC_DB =
  'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/pre_oct_cleanup_p4_iso_20261128_2121.sqlite';
const ISO_WB_DB =
  'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/cp2_workbook_iso.sqlite';
const OUT_XLSX =
  'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/Paharpur_Payroll_September_2026.xlsx';
const RUN_ID = 'pr_comp_1795676712883_t7la6_2026-09';

describe('Checkpoint 2 — Complete Payroll Workbook Export (Isolated DB)', () => {
  it('generates and reconciles the 8-sheet Complete Payroll Workbook for all 156 employees and blocks invalid snapshots', async () => {
    for (const ext of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(ISO_WB_DB + ext)) fs.unlinkSync(ISO_WB_DB + ext);
      } catch {}
    }
    fs.copyFileSync(RECOVERY_SRC_DB, ISO_WB_DB);
    process.env.PAYROLL_DB_PATH = ISO_WB_DB;
    const db = createClient({ url: `file:${ISO_WB_DB}` });

    try {
      const engine = new PayrollProcessingEngine(db);
      const snap = await engine.getPayrollRunSnapshot({ runId: RUN_ID });
      expect(snap).not.toBeNull();
      expect(snap!.rows.length).toBe(156);

      const res = await buildCompletePayrollWorkbook({
        rows: snap!.rows,
        run: snap!.run,
        companyName: 'Paharpur',
        period: '2026-09',
        includeBankAccount: true,
      });

      expect(res.fileName).toBe('Paharpur_Payroll_September_2026.xlsx');
      expect(res.sheetNames).toEqual([
        'Employee-wise Complete Payroll',
        'Actual Earnings',
        'Earned Earnings',
        'Employee Deductions',
        'Employer Contributions & CTC',
        'Attendance & Working Days',
        'Payroll Summary',
        'Net Pay Summary',
      ]);
      expect(res.reconciliation.employeeCount).toBe(156);
      expect(res.reconciliation.expectedCount).toBe(156);
      expect(res.reconciliation.totalEarnings).toBe(2458077.94);
      expect(res.reconciliation.totalDeductions).toBe(445095);
      expect(res.reconciliation.totalNetPay).toBe(2012997);
      expect(res.reconciliation.totalCtc).toBe(2927099.94);
      expect(res.reconciliation.reconciled).toBe(true);

      // Write artifact and re-parse with XLSX to verify sheet rows and all required columns
      fs.writeFileSync(OUT_XLSX, res.buffer);
      const parsedWb = XLSX.read(res.buffer, { type: 'buffer' });
      expect(parsedWb.SheetNames).toEqual(res.sheetNames);
      const completeSheet = XLSX.utils.sheet_to_json<any[]>(parsedWb.Sheets['Employee-wise Complete Payroll'], { header: 1 });
      // 1 header + 156 employees + 1 total row = 158 rows
      expect(completeSheet.length).toBe(158);
      const headers = completeSheet[0] as string[];
      for (const requiredCol of [
        'S.No', 'Employee ID', 'Employee Name', 'Company', 'Designation', 'Department', 'Bank Account',
        'Scheduled Working Days', 'Present Days', 'Absent Days', 'Half Days', 'Weekly Off', 'Public Holidays', 'Paid Leave', 'Payable Days', 'Overtime Hours',
        'Actual Basic', 'Actual DA / VDA', 'Actual Basic + DA', 'Actual Other Allowance', 'Actual Leave With Wages', 'Actual Gross',
        'Earned Basic', 'Earned DA / VDA', 'Earned Basic + DA', 'Earned Other Allowance', 'Earned Leave With Wages', 'Overtime / Incentive Earnings', 'Attendance Bonus', 'Bonus 8.33%', 'Other Earnings', 'Total Earnings',
        'Employee PF 12%', 'Employee ESI 0.75%', 'Professional Tax', 'Canteen Deduction', 'Uniform Deduction', 'Advance Deduction', 'Room Deduction', 'Employee LWF', 'Total Deductions',
        'Net Payable', 'Employer PF 13%', 'Employer ESI 3.25%', 'Employer LWF', 'Service Charge', 'Employer Uniform', 'Employer Total', 'Final CTC',
      ]) {
        expect(headers).toContain(requiredCol);
      }
      // Verify Actual Basic & Actual DA are populated from salary_structures for PPE001 (ROJA)
      const rojaRow = completeSheet[1] as any[];
      expect(rojaRow[headers.indexOf('Actual Basic')]).toBe(5579);
      expect(rojaRow[headers.indexOf('Actual DA / VDA')]).toBe(7047.8);
      expect(rojaRow[headers.indexOf('Actual Basic + DA')]).toBe(12626.8);

      // Missing snapshot must be blocked
      await expect(
        buildCompletePayrollWorkbook({
          rows: snap!.rows.slice(0, 155),
          run: snap!.run,
          companyName: 'Paharpur',
          period: '2026-09',
        })
      ).rejects.toThrow(/expects 156 employees, but 155/);

      // Duplicate snapshot must be blocked
      await expect(
        buildCompletePayrollWorkbook({
          rows: [...snap!.rows.slice(0, 155), snap!.rows[0]],
          run: snap!.run,
          companyName: 'Paharpur',
          period: '2026-09',
        })
      ).rejects.toThrow(/Duplicate employee snapshot/);

      // Mismatched header totals must be blocked
      await expect(
        buildCompletePayrollWorkbook({
          rows: snap!.rows,
          run: { ...snap!.run, total_net_payable_paise: 100 },
          companyName: 'Paharpur',
          period: '2026-09',
        })
      ).rejects.toThrow(/Reconciliation Failed/);

      console.log('CP2_WORKBOOK_VERIFIED:', JSON.stringify({
        fileName: res.fileName,
        artifactPath: OUT_XLSX,
        sheetNames: res.sheetNames,
        reconciliation: res.reconciliation,
      }));
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
      for (const ext of ['', '-wal', '-shm']) {
        try {
          if (fs.existsSync(ISO_WB_DB + ext)) fs.unlinkSync(ISO_WB_DB + ext);
        } catch {}
      }
    }
  });
});
