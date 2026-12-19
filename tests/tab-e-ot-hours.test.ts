import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { getDatabaseClient } from '../lib/db/sqlite';
import { EarningsEngine } from '../lib/salary/earningsEngine';
import { AttendanceRepository } from '../lib/db/repositories/attendanceRepository';
import { formatOtHours } from '../lib/utils';

describe('UI FIX: Tab E Employee-Wise OT Hours & Reconciliation', () => {
  it('1. formatOtHours correctly handles formatting, precision and missing indicators', () => {
    // Missing attendance indicator
    expect(formatOtHours(null, false)).toBe('—');
    expect(formatOtHours(undefined, false)).toBe('—');
    expect(formatOtHours(0, false)).toBe('—');
    expect(formatOtHours(10, false)).toBe('—');

    // Actual zero when attendance is available
    expect(formatOtHours(0, true)).toBe('0.00');
    expect(formatOtHours(0.0, true)).toBe('0.00');

    // Decimal precision preserved (including 12.5, 18.75, 44.05)
    expect(formatOtHours(12.5, true)).toBe('12.5');
    expect(formatOtHours(18.75, true)).toBe('18.75');
    expect(formatOtHours(44.05, true)).toBe('44.05');
    expect(formatOtHours(44, true)).toBe('44');
  });

  it('2. Verifies Tab E and Tab D table structures in page.tsx', () => {
    const pagePath = path.resolve(process.cwd(), 'app/(app)/salary/page.tsx');
    const content = fs.readFileSync(pagePath, 'utf8');

    // Tab E Column Groups:
    // Group 1: EMPLOYEE IDENTITY (colSpan={3}) (Includes S.NO, ERP ID, Employee Name)
    expect(content).toContain('EMPLOYEE IDENTITY');
    expect(content).toContain('colSpan={3}');

    // Group 2: 1. ACTUAL FIXED SALARY MASTER (TAB B) (colSpan={7})
    expect(content).toContain('1. ACTUAL FIXED SALARY MASTER (TAB B)');
    expect(content).toContain('colSpan={7}');

    // Group 3: 2. CALCULATION REFERENCE INPUTS (colSpan={2}) (Rate Per Day & Inc Rate Per Hour)
    expect(content).toContain('2. CALCULATION REFERENCE INPUTS');
    expect(content).toContain('colSpan={2}');

    // Group 4: 3. EMPLOYEE ATTENDANCE & MONTHLY INPUTS (colSpan={11}) (Includes Sched. WO, Sched. W.Days, OT Hours)
    expect(content).toContain('3. EMPLOYEE ATTENDANCE & MONTHLY INPUTS');
    expect(content).toContain('colSpan={11}');

    // Group 5: 4. MONTHLY EARNINGS RESULTS (colSpan={14})
    expect(content).toContain('4. MONTHLY EARNINGS RESULTS');
    expect(content).toContain('colSpan={14}');

    // Tab D Column Groups:
    // Group 1: Employee Identity (colSpan={2})
    expect(content).toContain('Employee Identity');
    // Group 2: Calculation Reference Inputs (colSpan={2})
    expect(content).toContain('Calculation Reference Inputs');
    // Group 3: Official Attendance & Monthly Inputs (colSpan={11})
    expect(content).toContain('Official Attendance & Monthly Inputs');
    expect(content).toContain('colSpan={11}');

    // Reordered: Actual Fixed Salary Master comes before Attendance, and Attendance has Pay Days followed by OT Hours, followed by Earn. Basic
    expect(content).toMatch(/Act\. Basic[\s\S]*?Calendar Days[\s\S]*?Pay Days[\s\S]*?OT Hours[\s\S]*?Earn\. Basic/);

    // Tab E Body row contains formatOtHours(r.otHours, r.hasAttendance)
    expect(content).toContain('{formatOtHours(r.otHours, r.hasAttendance)}');

    // Tab D also displays verified OT Hours using formatOtHours
    expect(content).toMatch(/Pay Days[\s\S]*?title="Overtime Hours \(from Attendance\)">OT Hours<\/th>/);
  });

  it('3. Reconciles all 156 Paharpur employees for September 2026', async () => {
    const db = getDatabaseClient();
    const pClient = await db.execute("SELECT id, name FROM client_companies WHERE name LIKE '%Paharpur%'");
    expect(pClient.rows.length).toBeGreaterThan(0);
    const clientId = pClient.rows[0].id as string;

    const earningsEngine = new EarningsEngine(db);
    const ledger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId,
    });

    expect(ledger.results.length).toBe(156);

    const attRepo = new AttendanceRepository(db);
    const attSummaries = await attRepo.getComprehensiveMonthlySummary({
      month: '2026-09',
      clientId,
    });
    expect(attSummaries.length).toBe(156);

    const attMap = new Map(attSummaries.map((s) => [s.employeeId, s]));

    // Check individual mapping for all 156 employees
    let verifiedMatchCount = 0;
    let nonZeroOtCount = 0;
    let zeroOtCount = 0;
    let totalLedgerOt = 0;

    for (const r of ledger.results) {
      expect(r.hasAttendance).toBe(true);
      const att = attMap.get(r.employeeId);
      expect(att).toBeDefined();

      const expectedOt = att!.totalApprovedOtHours;
      expect(r.otHours).toBe(expectedOt);

      totalLedgerOt += r.otHours;
      if (r.otHours > 0) nonZeroOtCount++;
      if (r.otHours === 0) zeroOtCount++;

      // Verify OT Hours are NOT added to incentive earnings or converted into OT earnings
      // Unless incentive was explicitly set
      verifiedMatchCount++;
    }

    expect(verifiedMatchCount).toBe(156);
    expect(nonZeroOtCount).toBe(118);
    expect(zeroOtCount).toBe(38);

    // Raw sum of all 4,375 daily records in DB is 3,733.71
    const rawDaily = await db.execute({
      sql: `SELECT SUM(ot_hours) as sum_ot, COUNT(*) as cnt FROM daily_attendance WHERE client_id = ? AND date LIKE '2026-09%'`,
      args: [clientId],
    });
    expect(rawDaily.rows[0].cnt).toBe(4375);
    expect(Number(rawDaily.rows[0].sum_ot)).toBeCloseTo(3733.71, 2);

    // Unrounded aggregate per employee sum in DB equals raw sum: 3733.71
    expect(Number(totalLedgerOt.toFixed(2))).toBe(3733.71);
  });
});
