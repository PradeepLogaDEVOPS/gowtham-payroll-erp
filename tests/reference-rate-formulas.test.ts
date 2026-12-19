import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { createClient } from '@libsql/client';
import path from 'path';
import {
  APPROVED_VARIABLES,
  APPROVED_COMPONENTS,
  KNOWN_COMPONENT_CODES,
  normalizeHumanReadableFormula,
  validateFormula,
  testFormula,
  evaluateFormula,
} from '../lib/salary/formulaEngine';
import {
  calculateReferenceRates,
  DEFAULT_RATE_PER_DAY_FORMULA,
  DEFAULT_INCENTIVE_RATE_FORMULA,
} from '../lib/salary/rateCalculator';

describe('Automatic Formula Configuration for Rate Per Day and Incentive Rate Per Hour', () => {
  const dbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
  const client = createClient({ url: `file:${dbPath}` });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Component Catalog Registration and Schema Invariants
  // ─────────────────────────────────────────────────────────────────────────────
  it('should register rate_per_day and incentive_rate_per_hour in salary_component_definitions', async () => {
    const rs = await client.execute(`
      SELECT code, name, category, input_method, is_active, sort_order
      FROM salary_component_definitions
      WHERE code IN ('rate_per_day', 'incentive_rate_per_hour')
      ORDER BY sort_order ASC
    `);

    expect(rs.rows.length).toBe(2);

    const ratePerDay = rs.rows.find((r) => r.code === 'rate_per_day');
    expect(ratePerDay).toBeDefined();
    expect(ratePerDay?.name).toContain('Rate Per Day');
    expect(ratePerDay?.input_method).toBe('formula');
    expect(ratePerDay?.is_active).toBe(1);

    const incRate = rs.rows.find((r) => r.code === 'incentive_rate_per_hour');
    expect(incRate).toBeDefined();
    expect(incRate?.name).toContain('Incentive Rate Per Hour');
    expect(incRate?.input_method).toBe('formula');
    expect(incRate?.is_active).toBe(1);
  });

  it('should have active formula versions for both reference components in database', async () => {
    const rs = await client.execute(`
      SELECT component_code, version, formula_text
      FROM salary_component_formula_versions
      WHERE component_code IN ('rate_per_day', 'incentive_rate_per_hour')
    `);

    expect(rs.rows.length).toBe(2);

    const rateRow = rs.rows.find((r) => r.component_code === 'rate_per_day');
    expect(rateRow?.formula_text).toContain('total_actual / scheduled_working_days');

    const incRow = rs.rows.find((r) => r.component_code === 'incentive_rate_per_hour');
    expect(incRow?.formula_text).toContain('basic_plus_da / scheduled_working_days / 8');
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Formula Engine Approval and Normalization
  // ─────────────────────────────────────────────────────────────────────────────
  it('should register scheduled_working_days and basic_plus_da in approved engine variables', () => {
    expect(APPROVED_VARIABLES.some((v) => v.id === 'scheduled_working_days')).toBe(true);
    expect(APPROVED_VARIABLES.some((v) => v.id === 'scheduled_weekly_off_days')).toBe(true);
    expect(APPROVED_VARIABLES.some((v) => v.id === 'basic_plus_da')).toBe(true);
    expect(APPROVED_COMPONENTS).toContain('SCHEDULED_WORKING_DAYS');
    expect(APPROVED_COMPONENTS).toContain('BASIC_PLUS_DA');
    expect(KNOWN_COMPONENT_CODES).toContain('rate_per_day');
    expect(KNOWN_COMPONENT_CODES).toContain('incentive_rate_per_hour');
  });

  it('should normalize human-readable and brackets expressions correctly', () => {
    const rawRateExpr = 'ROUND([Total Actual] / [Scheduled Working Days], 0)';
    const normalizedRate = normalizeHumanReadableFormula(rawRateExpr);
    expect(normalizedRate).toBe('ROUND(total_actual / scheduled_working_days, 0)');

    const rawIncExpr = 'ROUND(([Actual Basic] + [Actual DA]) / [Scheduled Working Days] / 8, 0)';
    const normalizedInc = normalizeHumanReadableFormula(rawIncExpr);
    expect(normalizedInc).toBe('ROUND((actual_basic + actual_da) / scheduled_working_days / 8, 0)');
  });

  it('should evaluate default Paharpur formulas through formulaEngine testFormula', () => {
    const context = {
      total_actual: 14734,
      basic_plus_da: 12629,
      scheduled_working_days: 26,
    };

    const resRate = testFormula(DEFAULT_RATE_PER_DAY_FORMULA, context, 'rate_per_day');
    expect(resRate.success).toBe(true);
    // 14734 / 26 = 566.6923 -> ROUND = 567
    expect(resRate.result).toBe(567);

    const resInc = testFormula(DEFAULT_INCENTIVE_RATE_FORMULA, context, 'incentive_rate_per_hour');
    expect(resInc.success).toBe(true);
    // 12629 / 26 / 8 = 60.716 -> ROUND = 61
    expect(resInc.result).toBe(61);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Verification Across All 156 Employees From Source Excel
  // ─────────────────────────────────────────────────────────────────────────────
  it('should calculate Rate Per Day and Incentive Rate matching 156/156 rows from Paharpur Excel', () => {
    const excelPath = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');
    const wb = XLSX.readFile(excelPath);
    const sheet = wb.Sheets['Paysheet'];
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:A1');

    let totalChecked = 0;
    let ratePerDayMatches = 0;
    let incRateMatches = 0;

    for (let r = 3; r <= range.e.r; r++) {
      const snoCell = sheet[XLSX.utils.encode_cell({ r, c: 0 })];
      if (!snoCell || !snoCell.v) continue;

      const basicCell = sheet[XLSX.utils.encode_cell({ r, c: 10 })]; // Col K
      const daCell = sheet[XLSX.utils.encode_cell({ r, c: 11 })];    // Col L
      const grossCell = sheet[XLSX.utils.encode_cell({ r, c: 15 })]; // Col P
      const totalWdCell = sheet[XLSX.utils.encode_cell({ r, c: 18 })]; // Col S
      const excelRateCell = sheet[XLSX.utils.encode_cell({ r, c: 16 })]; // Col Q
      const excelIncCell = sheet[XLSX.utils.encode_cell({ r, c: 17 })];  // Col R

      const basic = Number(basicCell?.v || 0);
      const da = Number(daCell?.v || 0);
      const gross = Number(grossCell?.v || 0);
      const scheduledDays = Number(totalWdCell?.v || 26);
      const expectedRate = Math.round(Number(excelRateCell?.v || 0));
      const expectedInc = Math.round(Number(excelIncCell?.v || 0));

      const calculated = calculateReferenceRates({
        actualBasic: basic,
        actualDa: da,
        totalActual: gross,
        scheduledWorkingDays: scheduledDays,
      });

      if (calculated.ratePerDay === expectedRate) {
        ratePerDayMatches++;
      }
      if (calculated.incentiveRatePerHour === expectedInc) {
        incRateMatches++;
      }
      totalChecked++;
    }

    expect(totalChecked).toBe(156);
    expect(ratePerDayMatches).toBe(156);
    expect(incRateMatches).toBe(156);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. Real-time Automatic Recalculation Behavior
  // ─────────────────────────────────────────────────────────────────────────────
  it('should immediately recalculate reference rates when salary components change', () => {
    // Initial employee: Basic 15000, DA 3000, Total Actual 26000, Days 26
    const initial = calculateReferenceRates({
      actualBasic: 15000,
      actualDa: 3000,
      totalActual: 26000,
      scheduledWorkingDays: 26,
    });
    // Rate Per Day = ROUND(26000 / 26) = 1000
    expect(initial.ratePerDay).toBe(1000);
    // Incentive Rate = ROUND((15000 + 3000) / 26 / 8) = ROUND(18000 / 208) = ROUND(86.538) = 87
    expect(initial.incentiveRatePerHour).toBe(87);

    // After increment: Basic becomes 20000, DA 4000, Total Actual 32500
    const updated = calculateReferenceRates({
      actualBasic: 20000,
      actualDa: 4000,
      totalActual: 32500,
      scheduledWorkingDays: 26,
    });
    // Rate Per Day = ROUND(32500 / 26) = 1250
    expect(updated.ratePerDay).toBe(1250);
    // Incentive Rate = ROUND(24000 / 26 / 8) = ROUND(24000 / 208) = ROUND(115.38) = 115
    expect(updated.incentiveRatePerHour).toBe(115);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Total Actual Salary and Earned Invariants (Zero Contamination)
  // ─────────────────────────────────────────────────────────────────────────────
  it('should not add Rate Per Day or Incentive Rate Per Hour to Total Actual Gross or Basic', async () => {
    const rs = await client.execute(`
      SELECT 
        SUM(basic_paise) as sum_basic,
        SUM(da_paise) as sum_da,
        SUM(hra_paise) as sum_hra,
        SUM(other_allowance_paise) as sum_other,
        SUM(el_wages_paise) as sum_el,
        SUM(total_actual_earnings_paise) as sum_total_actual,
        SUM(rate_per_day_paise) as sum_rate_per_day,
        SUM(incentive_rate_per_hour_paise) as sum_inc_rate
      FROM salary_structures
      WHERE is_active = 1
    `);

    const row = rs.rows[0];
    const sumActual = Number(row.sum_total_actual);
    const sumBasic = Number(row.sum_basic);
    const sumDa = Number(row.sum_da);
    const sumHra = Number(row.sum_hra);
    const sumOther = Number(row.sum_other);
    const sumEl = Number(row.sum_el);
    const sumRatePerDay = Number(row.sum_rate_per_day);
    const sumIncRate = Number(row.sum_inc_rate);

    // STRICT INVARIANT 1: Total Actual Gross sum must strictly match sum of its 5 component columns
    expect(sumBasic + sumDa + sumHra + sumOther + sumEl).toBe(sumActual);

    // STRICT INVARIANT 2: Total Actual Gross across 156 employees strictly matches database structures sum
    expect(sumActual).toBe(213663900);

    // STRICT INVARIANT 3: Rate Per Day and Incentive Rate are non-zero reference values, NOT added into gross
    expect(sumRatePerDay).toBe(9811700); // ₹98,117.00
    expect(sumIncRate).toBe(1106900);   // ₹11,069.00
    expect(sumActual).not.toBe(sumActual + sumRatePerDay);
    expect(sumActual).not.toBe(sumActual + sumIncRate);
  });
});
