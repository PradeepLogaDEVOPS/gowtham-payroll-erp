import { describe, it, expect } from 'vitest';
import { getDatabaseClient } from '../lib/db/sqlite';
import { EarningsEngine } from '../lib/salary/earningsEngine';
import { recalculateRowEarnings, EmployeeEarnedGridRow } from '../lib/salary/tabDRecalculator';
import { evaluateFormula } from '../lib/salary/formulaEngine';
import { FormulaExecutionEngine } from '../lib/salary/formulaExecutionEngine';

describe('Earned Other Allowance Formula-Based Calculation', () => {
  const db = getDatabaseClient();

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Database Component Definition & Formula Configuration
  // ─────────────────────────────────────────────────────────────────────────────
  it('should have other_allowance configured with formula input_method and active version', async () => {
    const compRes = await db.execute({
      sql: `SELECT code, name, input_method, formula_text, formula_version, is_overridable
            FROM salary_component_definitions
            WHERE code = 'other_allowance'`,
      args: [],
    });

    expect(compRes.rows.length).toBe(1);
    const def = compRes.rows[0] as any;
    expect(def.code).toBe('other_allowance');
    expect(def.input_method).toBe('formula');
    expect(def.formula_text).toContain('actual_other_allowance');
    expect(def.formula_text).toContain('scheduled_working_days');
    expect(def.formula_text).toContain('payable_days');
    expect(def.is_overridable).toBe(1);

    const verRes = await db.execute({
      sql: `SELECT component_code, version, formula_text
            FROM salary_component_formula_versions
            WHERE component_code = 'other_allowance' AND version = 1`,
      args: [],
    });
    expect(verRes.rows.length).toBe(1);
    const ver = verRes.rows[0] as any;
    expect(ver.component_code).toBe('other_allowance');
    expect(ver.version).toBe(1);
    expect(ver.formula_text).toContain('actual_other_allowance');
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Exact Formula Calculation Across Different Payable Days
  // ─────────────────────────────────────────────────────────────────────────────
  it('should calculate Earned Other Allowance correctly for full, half, partial, and zero days', () => {
    const formula = 'ROUND((actual_other_allowance / scheduled_working_days) * payable_days, 0)';

    // Employee 1: Roja (Actual Other Allowance = ₹1,500.00, Scheduled Days = 26)
    // Full month (26/26 days)
    const rojaFull = evaluateFormula(formula, {
      actual_other_allowance: 1500,
      scheduled_working_days: 26,
      payable_days: 26,
    });
    expect(rojaFull.success).toBe(true);
    expect(rojaFull.value).toBe(1500);

    // Half month (13/26 days)
    const rojaHalf = evaluateFormula(formula, {
      actual_other_allowance: 1500,
      scheduled_working_days: 26,
      payable_days: 13,
    });
    expect(rojaHalf.success).toBe(true);
    expect(rojaHalf.value).toBe(750);

    // Partial month (20/26 days) -> ROUND(1500 * 20 / 26) = ROUND(1153.846) = 1154
    const roja20 = evaluateFormula(formula, {
      actual_other_allowance: 1500,
      scheduled_working_days: 26,
      payable_days: 20,
    });
    expect(roja20.success).toBe(true);
    expect(roja20.value).toBe(1154);

    // Zero days (0/26 days)
    const rojaZero = evaluateFormula(formula, {
      actual_other_allowance: 1500,
      scheduled_working_days: 26,
      payable_days: 0,
    });
    expect(rojaZero.success).toBe(true);
    expect(rojaZero.value).toBe(0);

    // Employee 2: Chinnakanu (Actual Other Allowance = ₹1,000.00, Scheduled Days = 26)
    // Full month (26/26 days)
    const chinnaFull = evaluateFormula(formula, {
      actual_other_allowance: 1000,
      scheduled_working_days: 26,
      payable_days: 26,
    });
    expect(chinnaFull.success).toBe(true);
    expect(chinnaFull.value).toBe(1000);

    // Half month (13/26 days)
    const chinnaHalf = evaluateFormula(formula, {
      actual_other_allowance: 1000,
      scheduled_working_days: 26,
      payable_days: 13,
    });
    expect(chinnaHalf.success).toBe(true);
    expect(chinnaHalf.value).toBe(500);

    // Partial month (20/26 days) -> ROUND(1000 * 20 / 26) = ROUND(769.23) = 769
    const chinna20 = evaluateFormula(formula, {
      actual_other_allowance: 1000,
      scheduled_working_days: 26,
      payable_days: 20,
    });
    expect(chinna20.success).toBe(true);
    expect(chinna20.value).toBe(769);

    // Zero days (0/26 days)
    const chinnaZero = evaluateFormula(formula, {
      actual_other_allowance: 1000,
      scheduled_working_days: 26,
      payable_days: 0,
    });
    expect(chinnaZero.success).toBe(true);
    expect(chinnaZero.value).toBe(0);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Tab D Recalculator: Auto-calculation, Overrides & Reset to Auto
  // ─────────────────────────────────────────────────────────────────────────────
  it('should auto-calculate in recalculateRowEarnings, handle manual overrides and reset to auto', () => {
    const components = [
      {
        id: 'cmp_other',
        code: 'other_allowance',
        name: 'Earned Other Allowance',
        category: 'allowance' as const,
        inputMethod: 'formula' as const,
        formulaText: 'ROUND((actual_other_allowance / scheduled_working_days) * payable_days, 0)',
        formulaDefinition: { expression: 'ROUND((actual_other_allowance / scheduled_working_days) * payable_days, 0)' },
        displayOrder: 4,
        isActive: true,
        isSystem: true,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ];

    const mockRow = {
      employeeId: 'EMP0001',
      employeeCode: 'EMP0001',
      employeeName: 'Roja',
      designation: 'Operator',
      department: 'Production',
      clientId: 'client_paharpur',
      clientName: 'Paharpur',
      workingDays: 26,
      periodDays: 30,
      scheduledWorkingDays: 26,
      scheduledWeeklyOffDays: 4,
      payableDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 0,
      incentiveHours: '',
      actualBasic: 5579,
      actualDa: 5214,
      actualHra: 0,
      actualOther: 1500,
      actualEl: 1079,
      totalActual: 13372,
      ratePerDay: 514.31,
      incentiveRatePerHour: 64.29,
      earnedBasic: '5579',
      earnedDa: '5214',
      earnedHra: '0',
      earnedOther: '',
      earnedEl: '1079',
      attendanceBonus: '500',
      incentive: '0',
      bonus: '899',
      status: 'draft',
      remarks: '',
      isModified: false,
      hasRecord: false,
      hasStructure: true,
      hasAttendance: true,
      warnings: [],
    } as unknown as EmployeeEarnedGridRow;

    // 1. Initial recalculation: should calculate 1500 and mark isOtherAllowanceAutoCalculated = true
    const recalc1 = recalculateRowEarnings(mockRow, components as any);
    expect(recalc1.earnedOther).toBe('1500');
    expect(recalc1.isOtherAllowanceAutoCalculated).toBe(true);
    expect(recalc1.isOtherAllowanceOverridden).toBeFalsy();

    // 2. Change payable days to 13: should recalculate to 750
    const rowHalfDays: EmployeeEarnedGridRow = {
      ...recalc1,
      payableDays: 13,
      presentDays: 13,
    };
    const recalcHalf = recalculateRowEarnings(rowHalfDays, components as any, 'payableDays');
    expect(recalcHalf.earnedOther).toBe('750');
    expect(recalcHalf.isOtherAllowanceAutoCalculated).toBe(true);

    // 3. Authorized manual override to 1200: should set isOtherAllowanceOverridden = true
    const rowOverridden: EmployeeEarnedGridRow = {
      ...recalcHalf,
      earnedOther: '1200',
    };
    const recalcOverride = recalculateRowEarnings(rowOverridden, components as any, 'earnedOther');
    expect(recalcOverride.earnedOther).toBe('1200');
    expect(recalcOverride.isOtherAllowanceOverridden).toBe(true);
    expect(recalcOverride.isOtherAllowanceAutoCalculated).toBe(false);

    // 4. Changing payable days while overridden should NOT overwrite manual value
    const rowDaysChange: EmployeeEarnedGridRow = {
      ...recalcOverride,
      payableDays: 20,
    };
    const recalcPreserve = recalculateRowEarnings(rowDaysChange, components as any, 'payableDays');
    expect(recalcPreserve.earnedOther).toBe('1200');
    expect(recalcPreserve.isOtherAllowanceOverridden).toBe(true);

    // 5. Reset to auto (Ovr ↺): should restore formula value for 20 days -> 1154
    const recalcReset = recalculateRowEarnings(recalcPreserve, components as any, undefined, 'earnedOther');
    expect(recalcReset.earnedOther).toBe('1154');
    expect(recalcReset.isOtherAllowanceOverridden).toBe(false);
    expect(recalcReset.isOtherAllowanceAutoCalculated).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. FormulaExecutionEngine & EarningsEngine Integration
  // ─────────────────────────────────────────────────────────────────────────────
  it('should calculate Earned Other Allowance through FormulaExecutionEngine and preserve Tab B masters', async () => {
    const engine = new FormulaExecutionEngine();

    // Evaluate for Roja (EMP0001)
    const resRoja = await engine.evaluateEmployeeFormulas({
      employeeId: 'EMP0001',
      month: '2026-09',
      actualBasic: 5579,
      actualDa: 5214,
      actualHra: 0,
      actualOtherAllowance: 1500,
      actualElWages: 1079,
      totalActual: 13372,
      scheduledWorkingDays: 26,
      payableDays: 26,
      otHours: 0,
      presentDays: 26,
      workingDays: 26,
    } as any);

    expect(resRoja.earnedOtherAllowance).toBe(1500);
    expect(resRoja.isOtherAllowanceAutoCalculated).toBe(true);
    expect(resRoja.isOtherAllowanceOverridden).toBe(false);

    // Verify Tab B master value has NOT been modified
    const masterRes = await db.execute({
      sql: `SELECT s.other_allowance_paise, s.total_actual_earnings_paise
            FROM employees e
            JOIN salary_structures s ON s.employee_id = e.id AND s.is_active = 1
            WHERE e.employee_code = 'EMP0001'`,
      args: [],
    });
    expect(masterRes.rows.length).toBe(1);
    const master = masterRes.rows[0] as any;
    expect(master.other_allowance_paise).toBe(150000); // exactly ₹1,500.00
    expect(master.total_actual_earnings_paise).toBe(1473400); // exactly ₹14,734.00 (Basic 5579 + DA 5214 + HRA 1362 + Other 1500 + EL 1079)
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Parity between Tab D and Tab E
  // ─────────────────────────────────────────────────────────────────────────────
  it('should maintain exact parity between Tab D and Tab E via getMonthlyEarningsLedger', async () => {
    const earningsEngine = new EarningsEngine();
    const ledger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-09' });

    expect(ledger.results.length).toBeGreaterThan(0);

    // Check Roja
    const roja = ledger.results.find((r) => r.employeeCode === 'EMP0001');
    expect(roja).toBeDefined();
    if (roja) {
      expect(roja.actualOtherAllowance).toBe(1500);
      // Scheduled working days in Sep 2026 is 26
      expect(roja.scheduledWorkingDays).toBe(26);
      const schedDays = roja.scheduledWorkingDays || 26;
      if (roja.payableDays === 26) {
        expect(roja.earnedOtherAllowance).toBe(1500);
      } else if (roja.payableDays > 0) {
        const expected = Math.round((1500 / schedDays) * roja.payableDays);
        expect(roja.earnedOtherAllowance).toBe(expected);
      }
      expect(roja.isOtherAllowanceAutoCalculated).toBe(true);
    }

    // Check total earned salary includes earned other allowance
    for (const emp of ledger.results.slice(0, 10)) {
      const computedTotalEarned =
        emp.earnedBasic +
        emp.earnedDa +
        emp.earnedHra +
        emp.earnedOtherAllowance +
        emp.earnedElWages;
      expect(emp.totalEarnedSalary).toBe(computedTotalEarned);
    }
  });
});
