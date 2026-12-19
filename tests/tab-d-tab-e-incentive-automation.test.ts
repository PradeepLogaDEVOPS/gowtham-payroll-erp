import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { getDatabaseClient } from '../lib/db/sqlite';
import { EarningsEngine } from '../lib/salary/earningsEngine';
import { recalculateRowEarnings } from '../lib/salary/tabDRecalculator';

describe('Tab D & Tab E - Automatic Incentive Calculation & Column Cleanup', () => {
  const db = getDatabaseClient();

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. UI Table Structure Verification (No Inc. Hours Column)
  // ─────────────────────────────────────────────────────────────────────────────
  it('should remove Inc. Hours column and manual input from Tab D and Tab E in page.tsx', () => {
    const pagePath = path.resolve(__dirname, '../app/(app)/salary/page.tsx');
    const content = fs.readFileSync(pagePath, 'utf8');

    // Tab D: Group header must be colSpan={11} (not 12)
    expect(content).toContain('colSpan={11} className="py-1.5 px-3 text-center bg-indigo-50/80 text-indigo-950 font-bold border-r border-indigo-200"');
    
    // Tab D: Inc. Hours header must NOT exist
    expect(content).not.toMatch(/<th[^>]*title="Total Monthly Incentive Hours[^>]*>[\s\S]*?Inc\. Hours[\s\S]*?<\/th>/);

    // Tab D: Manual input for incentiveHours must NOT exist
    expect(content).not.toContain("handleGridCellChange(r.employeeId, 'incentiveHours'");

    // Tab E: Group header must be colSpan={11} (not 12)
    expect(content).toContain('colSpan={11} className="py-1.5 px-3 text-center bg-indigo-50 text-indigo-950 font-bold"');

    // Tab E: Inc. Hours header must NOT exist
    expect(content).not.toMatch(/<th[^>]*title="Monthly Incentive Hours[^>]*>[\s\S]*?Inc\. Hours[\s\S]*?<\/th>/);

    // Tab E: Inc. Hours cell {r.incentiveHours || 0} must NOT exist in attendance group
    expect(content).not.toContain('{r.incentiveHours || 0}');

    // OT Hours must be preserved in both Tab D and Tab E
    expect(content).toContain('{formatOtHours(r.otHours, r.hasAttendance)}');
    expect(content).toContain('title="Overtime Hours (from Attendance)">OT Hours</th>');
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Automatic Calculation in tabDRecalculator
  // ─────────────────────────────────────────────────────────────────────────────
  it('should automatically calculate incentive earnings from otHours and incentiveRatePerHour', () => {
    const mockRow: any = {
      employeeId: 'emp_001',
      employeeCode: 'EMP0001',
      employeeName: 'ROJA',
      designation: 'Helper',
      department: 'House KeePing',
      clientId: 'client_001',
      clientName: 'Paharpur',
      periodDays: 30,
      scheduledWorkingDays: 26,
      workingDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      payableDays: 26,
      otHours: 44, // 44 OT hours from attendance
      eligiblePaidDays: 26,
      applicableWorkingDays: 26,
      actualBasic: 5579,
      actualDa: 7048,
      actualBasicPlusDa: 12627,
      actualHra: 0,
      actualOther: 1500,
      actualEl: 607,
      totalActual: 14734,
      ratePerDay: 567,
      incentiveRatePerHour: 61, // ₹61/hr
      incentiveHours: '', // No manual input provided
      earnedBasic: '5579',
      earnedDa: '7048',
      earnedHra: '0',
      earnedOther: '1500',
      earnedEl: '607',
      attendanceBonus: '500',
      incentive: '',
      bonus: '1052',
      isIncentiveOverridden: false,
    };

    const recalculated = recalculateRowEarnings(mockRow, [
      {
        id: 'cmp_incentive',
        code: 'incentive',
        name: 'Incentive Earnings',
        category: 'earning',
        inputMethod: 'formula',
        formulaText: 'ot_hours * incentive_rate',
        formulaDefinition: { rateMultiplier: 61 },
      } as any,
    ]);

    // 44 hours * ₹61/hr = ₹2,684
    expect(recalculated.incentive).toBe('2684');
    expect(recalculated.isIncentiveAutoCalculated).toBe(true);
  });

  it('should preserve manual override for incentive when isIncentiveOverridden is true', () => {
    const mockRow: any = {
      employeeId: 'emp_002',
      employeeCode: 'EMP0002',
      employeeName: 'CUSTOM OVERRIDE',
      designation: 'Staff',
      department: 'Operations',
      clientId: 'client_001',
      clientName: 'Paharpur',
      periodDays: 30,
      scheduledWorkingDays: 26,
      workingDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      payableDays: 26,
      otHours: 44,
      eligiblePaidDays: 26,
      applicableWorkingDays: 26,
      actualBasic: 5579,
      actualDa: 7048,
      actualBasicPlusDa: 12627,
      actualHra: 0,
      actualOther: 1500,
      actualEl: 607,
      totalActual: 14734,
      ratePerDay: 567,
      incentiveRatePerHour: 61,
      incentiveHours: '',
      earnedBasic: '5579',
      earnedDa: '7048',
      earnedHra: '0',
      earnedOther: '1500',
      earnedEl: '607',
      attendanceBonus: '500',
      incentive: '3500', // Manually entered custom incentive
      bonus: '1052',
      isIncentiveOverridden: true, // Manual override active
    };

    const recalculated = recalculateRowEarnings(mockRow, []);
    expect(recalculated.incentive).toBe('3500');
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Backend Ledger Verification Across All 156 Employees
  // ─────────────────────────────────────────────────────────────────────────────
  it('should calculate and return identical incentive earnings in Monthly Earnings Ledger', async () => {
    const pClient = await db.execute("SELECT id FROM client_companies WHERE name LIKE '%Paharpur%'");
    expect(pClient.rows.length).toBeGreaterThan(0);
    const clientId = pClient.rows[0].id as string;

    const earningsEngine = new EarningsEngine(db);
    const ledger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId,
    });

    expect(ledger.results.length).toBe(156);

    // Verify Roja (EMP0001): otHours = 44.05, rate = 61 -> incentive = ROUND(44.05 * 61) = 2687
    const roja = ledger.results.find((r) => r.employeeCode === 'EMP0001');
    expect(roja).toBeDefined();
    expect(Math.round(roja?.otHours || 0)).toBe(44);
    expect(roja?.incentiveRatePerHour).toBe(61);
    expect(roja?.incentiveEarnings).toBe(Math.round((roja?.otHours || 0) * (roja?.incentiveRatePerHour || 0)));

    // Verify ChinnaKanu (EMP0002): otHours = 0, rate = 72 -> incentive = 0
    const chinna = ledger.results.find((r) => r.employeeCode === 'EMP0002');
    expect(chinna).toBeDefined();
    expect(chinna?.otHours).toBe(0);
    expect(chinna?.incentiveEarnings).toBe(0);

    // Verify Bhagyalakshmi (EMP0003): otHours = 20, rate = 72 -> incentive = ROUND(otHours * rate)
    const bhagya = ledger.results.find((r) => r.employeeCode === 'EMP0003');
    expect(bhagya).toBeDefined();
    expect(Math.round(bhagya?.otHours || 0)).toBe(20);
    expect(bhagya?.incentiveRatePerHour).toBe(72);
    expect(bhagya?.incentiveEarnings).toBe(Math.round((bhagya?.otHours || 0) * (bhagya?.incentiveRatePerHour || 0)));

    // Verify Pramod (EMP0006): otHours = 40, rate = 72 -> incentive = ROUND(otHours * rate)
    const pramod = ledger.results.find((r) => r.employeeCode === 'EMP0006');
    expect(pramod).toBeDefined();
    expect(Math.round(pramod?.otHours || 0)).toBe(40);
    expect(pramod?.incentiveRatePerHour).toBe(72);
    expect(pramod?.incentiveEarnings).toBe(Math.round((pramod?.otHours || 0) * (pramod?.incentiveRatePerHour || 0)));

    // Verify Srinivasulu (EMP0016): otHours = 72, rate = 61 -> incentive = ROUND(otHours * rate)
    const srini = ledger.results.find((r) => r.employeeName?.includes('SRINIVASULU'));
    expect(srini).toBeDefined();
    expect(Math.round(srini?.otHours || 0)).toBe(72);
    expect(srini?.incentiveRatePerHour).toBe(61);
    expect(srini?.incentiveEarnings).toBe(Math.round((srini?.otHours || 0) * (srini?.incentiveRatePerHour || 0)));
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. Excel Export Verification (No Incentive Hours Column)
  // ─────────────────────────────────────────────────────────────────────────────
  it('should exclude Incentive Hours from Excel export while keeping OT Hours and Incentive Earnings', () => {
    const exportPath = path.resolve(__dirname, '../lib/excel/salaryExport.ts');
    const content = fs.readFileSync(exportPath, 'utf8');

    // Headers in exportMonthlyEarningsExcel must NOT have 'Incentive Hours'
    expect(content).not.toContain("'Incentive Hours'");

    // Must have 'OT Hours' and 'Incentive Earnings (₹)'
    expect(content).toContain("'OT Hours'");
    expect(content).toContain("'Incentive Earnings (₹)'");
  });
});
