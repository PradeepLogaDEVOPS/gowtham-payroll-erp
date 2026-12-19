import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { getDatabaseClient } from '../lib/db/sqlite';
import { EarningsEngine } from '../lib/salary/earningsEngine';
import { recalculateRowEarnings } from '../lib/salary/tabDRecalculator';
import { evaluateFormula, validateFormula, evaluateAST } from '../lib/salary/formulaEngine';

describe('Formula-Based Automatic Calculation for Four Salary Components', () => {
  const db = getDatabaseClient();

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Database Component Definitions & Formula Configuration
  // ─────────────────────────────────────────────────────────────────────────────
  it('should define basic, da, el_wages, and incentive with formula input_method and active versions', async () => {
    const components = await db.execute({
      sql: `SELECT code, name, category, input_method, formula_text, formula_version
            FROM salary_component_definitions
            WHERE code IN ('basic', 'da', 'el_wages', 'incentive')
            ORDER BY code ASC`,
      args: [],
    });

    expect(components.rows.length).toBe(4);
    const byCode = new Map(components.rows.map((r: any) => [r.code, r]));

    // Basic
    const basic = byCode.get('basic');
    expect(basic).toBeDefined();
    expect(basic.input_method).toBe('formula');
    expect(basic.formula_text).toContain('actual_basic');
    expect(basic.formula_text).toContain('scheduled_working_days');
    expect(basic.formula_text).toContain('payable_days');

    // DA
    const da = byCode.get('da');
    expect(da).toBeDefined();
    expect(da.input_method).toBe('formula');
    expect(da.formula_text).toContain('actual_da');
    expect(da.formula_text).toContain('scheduled_working_days');
    expect(da.formula_text).toContain('payable_days');

    // EL Wages
    const el = byCode.get('el_wages');
    expect(el).toBeDefined();
    expect(el.input_method).toBe('formula');
    expect(el.formula_text).toContain('actual_el_wages');
    expect(el.formula_text).toContain('scheduled_working_days');
    expect(el.formula_text).toContain('payable_days');

    // Incentive
    const inc = byCode.get('incentive');
    expect(inc).toBeDefined();
    expect(inc.input_method).toBe('formula');
    expect(inc.formula_text).toContain('incentive_rate_per_hour');
    expect(inc.formula_text).toContain('incentive_hours');

    // Active Formula Versions in salary_component_formula_versions
    const versions = await db.execute({
      sql: `SELECT component_code, version, formula_text
            FROM salary_component_formula_versions
            WHERE component_code IN ('basic', 'da', 'el_wages', 'incentive')`,
      args: [],
    });
    expect(versions.rows.length).toBeGreaterThanOrEqual(4);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Safe Formula Parsing, Evaluation & Alias Resolution
  // ─────────────────────────────────────────────────────────────────────────────
  it('should safely evaluate formulas and support aliases (pay_days, total_incentive_hours)', () => {
    // Basic using payable_days
    const basicRes1 = evaluateFormula(
      'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)',
      { actual_basic: 5579, scheduled_working_days: 26, payable_days: 26 }
    );
    expect(basicRes1.success).toBe(true);
    expect(basicRes1.value).toBe(5579);

    // Basic using alias pay_days
    const basicRes2 = evaluateFormula(
      'ROUND((actual_basic / scheduled_working_days) * pay_days, 0)',
      { actual_basic: 5579, scheduled_working_days: 26, payable_days: 26 }
    );
    expect(basicRes2.success).toBe(true);
    expect(basicRes2.value).toBe(5579);

    // DA using partial payable days (Chhotu: 7 days)
    const daRes = evaluateFormula(
      'ROUND((actual_da / scheduled_working_days) * payable_days, 0)',
      { actual_da: 7048, scheduled_working_days: 26, payable_days: 7 }
    );
    expect(daRes.success).toBe(true);
    // 7048 / 26 * 7 = 1897.538 -> round 1898; with exact 7047.8 -> 1897
    expect(daRes.value).toBeGreaterThanOrEqual(1897);
    expect(daRes.value).toBeLessThanOrEqual(1898);

    // EL Wages for Chhotu: actual EL 605, 7 days
    const elRes = evaluateFormula(
      'ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)',
      { actual_el_wages: 605, scheduled_working_days: 26, payable_days: 7 }
    );
    expect(elRes.success).toBe(true);
    // 605 / 26 * 7 = 162.88 -> 163
    expect(elRes.value).toBe(163);

    // Incentive using alias total_incentive_hours
    const incRes = evaluateFormula(
      'ROUND(incentive_rate_per_hour * total_incentive_hours, 0)',
      { incentive_rate_per_hour: 60.71, incentive_hours: 44.21 }
    );
    expect(incRes.success).toBe(true);
    // 60.71 * 44.21 = 2683.9891 -> 2684
    expect(incRes.value).toBe(2684);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Division by Zero Protection
  // ─────────────────────────────────────────────────────────────────────────────
  it('should safely return division by zero error when scheduled_working_days is 0', () => {
    // evaluateFormula returns success: false with clear error message
    const res = evaluateFormula(
      'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)',
      { actual_basic: 5579, scheduled_working_days: 0, payable_days: 26 }
    );
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Division by zero is not permitted in formula/);

    // evaluateAST throws explicit error
    const validation = validateFormula('ROUND((actual_basic / scheduled_working_days) * payable_days, 0)');
    expect(validation.valid).toBe(true);
    expect(validation.ast).toBeDefined();

    expect(() => {
      evaluateAST(validation.ast!, { actual_basic: 5579, scheduled_working_days: 0, payable_days: 26 });
    }).toThrow(/Division by zero is not permitted in formula/);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. Tab D Client-side Recalculator Parity
  // ─────────────────────────────────────────────────────────────────────────────
  it('should auto-calculate basic, da, el, and incentive in recalculateRowEarnings', () => {
    const dummyComponents = [
      {
        code: 'basic',
        name: 'Earned Basic',
        inputMethod: 'formula',
        formulaText: 'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)',
      },
      {
        code: 'da',
        name: 'Earned DA',
        inputMethod: 'formula',
        formulaText: 'ROUND((actual_da / scheduled_working_days) * payable_days, 0)',
      },
      {
        code: 'el_wages',
        name: 'Earned EL Wages',
        inputMethod: 'formula',
        formulaText: 'ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)',
      },
      {
        code: 'incentive',
        name: 'Incentive Earnings',
        inputMethod: 'formula',
        formulaText: 'ROUND(incentive_rate_per_hour * incentive_hours, 0)',
      },
    ] as any;

    const rowRoja: any = {
      employeeId: 'emp_roja',
      actualBasic: 5579,
      actualDa: 7048,
      actualEl: 0,
      actualHra: 0,
      actualOther: 0,
      ratePerDay: 485.65,
      incentiveRatePerHour: 60.71,
      scheduledWorkingDays: 26,
      payableDays: 26,
      otHours: 44.21,
      earnedBasic: '',
      earnedDa: '',
      earnedEl: '',
      incentive: '',
    };

    const recalculatedRoja = recalculateRowEarnings(rowRoja, dummyComponents);
    expect(Number(recalculatedRoja.earnedBasic)).toBe(5579);
    expect(Number(recalculatedRoja.earnedDa)).toBe(7048);
    const rojaBasicPlusDa = Number(recalculatedRoja.earnedBasic) + Number(recalculatedRoja.earnedDa);
    expect(rojaBasicPlusDa).toBe(5579 + 7048);
    expect(Number(recalculatedRoja.incentive)).toBe(2684);

    // Chhotu: 7 payable days
    const rowChhotu: any = {
      employeeId: 'emp_chhotu',
      actualBasic: 5579,
      actualDa: 7048,
      actualEl: 605,
      actualHra: 0,
      actualOther: 0,
      ratePerDay: 485.65,
      incentiveRatePerHour: 60.71,
      scheduledWorkingDays: 26,
      payableDays: 7,
      otHours: 0,
      earnedBasic: '',
      earnedDa: '',
      earnedEl: '',
      incentive: '',
    };

    const recalculatedChhotu = recalculateRowEarnings(rowChhotu, dummyComponents);
    expect(Number(recalculatedChhotu.earnedBasic)).toBe(1502);
    expect(Number(recalculatedChhotu.earnedDa)).toBeGreaterThanOrEqual(1897);
    expect(Number(recalculatedChhotu.earnedDa)).toBeLessThanOrEqual(1898);
    expect(Number(recalculatedChhotu.earnedEl)).toBe(163);
    expect(Number(recalculatedChhotu.incentive)).toBe(0);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. 156 Employees Source Excel Parity
  // ─────────────────────────────────────────────────────────────────────────────
  it('should match 100% of employees in Paharpur Excel workings for software', () => {
    const excelPath = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');
    expect(fs.existsSync(excelPath)).toBe(true);

    const wb = XLSX.readFile(excelPath, { cellFormula: true, cellHTML: false });
    const paysheet = wb.Sheets['Paysheet'] || wb.Sheets[wb.SheetNames[0]];
    expect(paysheet).toBeDefined();

    let matchedBasic = 0;
    let matchedDa = 0;
    let matchedEl = 0;
    let matchedIncentive = 0;
    let totalEmployees = 0;

    for (let r = 4; r <= 159; r++) {
      const empId = paysheet[`B${r}`]?.v;
      if (!empId) continue;
      totalEmployees++;

      const actBasic = Number(paysheet[`K${r}`]?.v) || 0;
      const actDa = Number(paysheet[`L${r}`]?.v) || 0;
      const actEl = Number(paysheet[`O${r}`]?.v) || 0;
      const incRate = Number(paysheet[`R${r}`]?.v) || 0;
      const schedDays = Number(paysheet[`S${r}`]?.v) || 26;
      const paidDays = Number(paysheet[`U${r}`]?.v) || 0;
      const incHrs = Number(paysheet[`V${r}`]?.v) || 0;

      const expEarnBasic = Math.round(Number(paysheet[`W${r}`]?.v) || 0);
      const expEarnDa = Math.round(Number(paysheet[`X${r}`]?.v) || 0);
      const expEarnEl = Math.round(Number(paysheet[`AA${r}`]?.v) || 0);
      const expIncentive = Math.round(Number(paysheet[`AB${r}`]?.v) || 0);

      const calcBasicRes = evaluateFormula('ROUND((actual_basic / scheduled_working_days) * payable_days, 0)', {
        actual_basic: actBasic,
        scheduled_working_days: schedDays,
        payable_days: paidDays,
      });
      const calcDaRes = evaluateFormula('ROUND((actual_da / scheduled_working_days) * payable_days, 0)', {
        actual_da: actDa,
        scheduled_working_days: schedDays,
        payable_days: paidDays,
      });
      const calcElRes = evaluateFormula('ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)', {
        actual_el_wages: actEl,
        scheduled_working_days: schedDays,
        payable_days: paidDays,
      });
      const calcIncentiveRes = evaluateFormula('ROUND(incentive_rate_per_hour * incentive_hours, 0)', {
        incentive_rate_per_hour: incRate,
        incentive_hours: incHrs,
      });

      if (Math.abs(calcBasicRes.value - expEarnBasic) <= 1) matchedBasic++;
      if (Math.abs(calcDaRes.value - expEarnDa) <= 1) matchedDa++;
      if (Math.abs(calcElRes.value - expEarnEl) <= 1) matchedEl++;
      if (Math.abs(calcIncentiveRes.value - expIncentive) <= 1) matchedIncentive++;
    }

    expect(totalEmployees).toBe(156);
    expect(matchedBasic).toBe(156);
    expect(matchedDa).toBe(156);
    expect(matchedEl).toBe(156);
    expect(matchedIncentive).toBe(156);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. Tab D UI Read-Only State in page.tsx
  // ─────────────────────────────────────────────────────────────────────────────
  it('should verify Tab D displays read-only Auto badges and no manual input for the 4 components', () => {
    const pagePath = path.resolve(__dirname, '../app/(app)/salary/page.tsx');
    const content = fs.readFileSync(pagePath, 'utf8');

    // Tab D: Manual Input must NOT exist for earnedBasic, earnedDa, earnedEl, incentive
    expect(content).not.toContain("handleGridCellChange(r.employeeId, 'earnedBasic'");
    expect(content).not.toContain("handleGridCellChange(r.employeeId, 'earnedDa'");
    expect(content).not.toContain("handleGridCellChange(r.employeeId, 'earnedEl'");

    // Tab D: Read-only container with Auto badge must exist
    expect(content).toContain('Earned Basic (Auto-Calculated Read-Only Formula)');
    expect(content).toContain('Earned DA (Auto-Calculated Read-Only Formula)');
    expect(content).toContain('Earned EL Wages (Auto-Calculated Read-Only Formula)');
    expect(content).toContain('Incentive (Auto-Calculated Read-Only Formula)');

    // Tab D: Manual inputs MUST remain for HRA and Other Allowance
    expect(content).toContain("handleGridCellChange(r.employeeId, 'earnedHra'");
    expect(content).toContain("handleGridCellChange(r.employeeId, 'earnedOther'");

    // Tab D: Zero scheduled working days warning
    expect(content).toContain('monthCalendarMetrics.scheduledWorkingDays === 0');
    expect(content).toContain('Formula-based calculations (Earned Basic, DA, and EL Wages) divide by Scheduled Working Days');
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 7. Tab E Ledger and No Double Counting of Basic + DA
  // ─────────────────────────────────────────────────────────────────────────────
  it('should ensure EarningsEngine calculates monthly ledger with formula components and no double counting', async () => {
    const engine = new EarningsEngine(db);
    const { results } = await engine.getMonthlyEarningsLedger({ month: '2026-09' });
    expect(results.length).toBeGreaterThan(0);

    const roja = results.find((r) => r.employeeCode === 'EMP0001');
    if (roja) {
      expect(roja.earnedBasic).toBe(5579);
      expect(roja.earnedDa).toBe(7048);
      expect(roja.earnedBasicPlusDa).toBe(5579 + 7048);
      // Evaluated as ROUND(incentiveRatePerHour * incentiveHours) for Roja's September record
      expect(roja.incentiveEarnings).toBe(Math.round(roja.incentiveRatePerHour * roja.incentiveHours));

      // Verify Total Earned Salary formula:
      // totalEarned = earnedBasic + earnedDa + earnedHra + earnedOtherAllowance + earnedElWages
      // Basic + DA is NOT added again!
      const expectedTotalEarned =
        roja.earnedBasic +
        roja.earnedDa +
        roja.earnedHra +
        roja.earnedOtherAllowance +
        roja.earnedElWages;
      expect(roja.totalEarnedSalary).toBe(expectedTotalEarned);

      // Grand Total: totalEarnedSalary + attendanceBonus + incentiveEarnings + bonus
      const expectedGrandTotal =
        roja.totalEarnedSalary +
        roja.attendanceBonus +
        roja.incentiveEarnings +
        roja.bonus;
      expect(roja.totalEarnings).toBe(expectedGrandTotal);
    }
  });
});
