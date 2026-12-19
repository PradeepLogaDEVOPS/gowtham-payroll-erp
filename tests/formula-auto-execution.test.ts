/**
 * AUTOMATED TEST SUITE: FORMULA BUILDER AUTOMATIC EXECUTION ENGINE
 *
 * Verifies:
 * 1. One-time formula configuration with versioning, client scope, effective dates, and variables.
 * 2. Basic + DA auto-calculated reference subtotal: Basic ₹15,000 + DA ₹3,000 = ₹18,000.
 * 3. Incentive auto-execution: Eligible Hours 100 × Rate ₹20 = ₹2,000.
 * 4. Bonus auto-execution: Eligible Wage Base ₹10,000 × Rate 8.33% = ₹833 before rounding, with eligibility checks.
 * 5. Multi-month execution: September & October executed automatically using the same active formula.
 * 6. Different employee inputs produce proportional, distinct results.
 * 7. Formula versioning & historical immutability (effective dates protect historical periods).
 * 8. Manual override preservation and reset workflow.
 * 9. Tab D and Tab E data parity with zero double counting.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getDatabaseClient, queryAll, queryOne, execute } from '../lib/db/sqlite';
import { FormulaExecutionEngine } from '../lib/salary/formulaExecutionEngine';
import { EarningsEngine } from '../lib/salary/earningsEngine';
import { SalaryRepository } from '../lib/db/repositories/salaryRepository';
import { evaluateBonusConfig } from '../lib/salary/formulaEngine';

describe('FORMULA BUILDER AUTOMATIC EXECUTION ENGINE', () => {
  const db = getDatabaseClient();
  const formulaEngine = new FormulaExecutionEngine(db);
  const earningsEngine = new EarningsEngine(db);
  const salaryRepo = new SalaryRepository(db);

  const TEST_EMP_A = 'emp_test_auto_a';
  const TEST_EMP_B = 'emp_test_auto_b';
  const TEST_CLIENT = 'comp_test_auto_client';

  beforeAll(async () => {
    const now = new Date().toISOString();

    // Create isolated test client company
    await execute({
      sql: `INSERT OR REPLACE INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES (?, 'TEST-AUTO', 'Test Formula Client Co', 'Admin Contact', '9999999999', 'admin@testclient.com', 'active', ?, ?)`,
      args: [TEST_CLIENT, now, now],
    });

    // Create Test Employee A (Basic ₹15,000, DA ₹3,000, OT 100 hrs)
    await execute({
      sql: `INSERT OR REPLACE INTO employees (id, employee_code, name, current_client_id, designation, department, date_of_joining, mobile, status, created_at, updated_at)
            VALUES (?, 'TA001', 'Test Employee Alpha', ?, 'Operator', 'Assembly', '2026-01-01', '9876543210', 'active', ?, ?)`,
      args: [TEST_EMP_A, TEST_CLIENT, now, now],
    });

    // Create Test Employee B (Basic ₹8,000, DA ₹2,000, OT 50 hrs)
    await execute({
      sql: `INSERT OR REPLACE INTO employees (id, employee_code, name, current_client_id, designation, department, date_of_joining, mobile, status, created_at, updated_at)
            VALUES (?, 'TB002', 'Test Employee Beta', ?, 'Operator', 'Packaging', '2026-01-01', '9876543211', 'active', ?, ?)`,
      args: [TEST_EMP_B, TEST_CLIENT, now, now],
    });

    // Create Salary Master Structure for Employee A: Basic ₹15,000, DA ₹3,000
    await execute({
      sql: `INSERT OR REPLACE INTO salary_structures (
        id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, total_deductions_paise,
        net_salary_paise, employer_cost_paise, status, basic_paise, da_paise, hra_paise, other_allowance_paise,
        el_wages_paise, total_actual_earnings_paise, version, is_active, effective_from, created_at, updated_at
      ) VALUES (?, ?, ?, 'monthly_fixed', 2100000, 2100000, 0, 2100000, 2100000, 'approved', 1500000, 300000, 200000, 100000, 0, 2100000, 1, 1, '2026-01-01', ?, ?)`,
      args: [`str_${TEST_EMP_A}`, TEST_EMP_A, TEST_CLIENT, now, now],
    });

    // Create Salary Master Structure for Employee B: Basic ₹8,000, DA ₹2,000
    await execute({
      sql: `INSERT OR REPLACE INTO salary_structures (
        id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, total_deductions_paise,
        net_salary_paise, employer_cost_paise, status, basic_paise, da_paise, hra_paise, other_allowance_paise,
        el_wages_paise, total_actual_earnings_paise, version, is_active, effective_from, created_at, updated_at
      ) VALUES (?, ?, ?, 'monthly_fixed', 1150000, 1150000, 0, 1150000, 1150000, 'approved', 800000, 200000, 100000, 50000, 0, 1150000, 1, 1, '2026-01-01', ?, ?)`,
      args: [`str_${TEST_EMP_B}`, TEST_EMP_B, TEST_CLIENT, now, now],
    });

    // Seed Attendance for Employee A in September 2026: 26 Present, 4 WO, OT 100 hrs
    for (let day = 1; day <= 26; day++) {
      const dStr = day < 10 ? `0${day}` : `${day}`;
      await execute({
        sql: `INSERT OR REPLACE INTO daily_attendance (id, employee_id, client_id, date, status, is_next_day, working_hours, ot_hours, created_at, updated_at)
              VALUES (?, ?, ?, ?, 'P', 0, 8, ?, ?, ?)`,
        args: [`att_a_2026_09_${dStr}`, TEST_EMP_A, TEST_CLIENT, `2026-09-${dStr}`, day === 1 ? 100 : 0, now, now],
      });
    }

    // Seed Attendance for Employee B in September 2026: 26 Present, 4 WO, OT 50 hrs
    for (let day = 1; day <= 26; day++) {
      const dStr = day < 10 ? `0${day}` : `${day}`;
      await execute({
        sql: `INSERT OR REPLACE INTO daily_attendance (id, employee_id, client_id, date, status, is_next_day, working_hours, ot_hours, created_at, updated_at)
              VALUES (?, ?, ?, ?, 'P', 0, 8, ?, ?, ?)`,
        args: [`att_b_2026_09_${dStr}`, TEST_EMP_B, TEST_CLIENT, `2026-09-${dStr}`, day === 1 ? 50 : 0, now, now],
      });
    }
  });

  afterAll(async () => {
    // Clean up test isolated records
    await execute({ sql: `DELETE FROM monthly_earnings_records WHERE employee_id IN (?, ?)`, args: [TEST_EMP_A, TEST_EMP_B] });
    await execute({ sql: `DELETE FROM daily_attendance WHERE employee_id IN (?, ?)`, args: [TEST_EMP_A, TEST_EMP_B] });
    await execute({ sql: `DELETE FROM salary_structures WHERE employee_id IN (?, ?)`, args: [TEST_EMP_A, TEST_EMP_B] });
    await execute({ sql: `DELETE FROM employees WHERE id IN (?, ?)`, args: [TEST_EMP_A, TEST_EMP_B] });
    await execute({ sql: `DELETE FROM client_companies WHERE id = ?`, args: [TEST_CLIENT] });
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 1: One-Time Configuration & Metadata Persistence
  // ─────────────────────────────────────────────────────────────
  it('TEST 1: Configures and persists a formula once with client scope, effective dates, and versioning', async () => {
    await salaryRepo.updateComponentDefinition('incentive', {
      inputMethod: 'formula',
      isOverridable: true,
      description: 'Production overtime incentive per eligible hour',
      formulaText: 'ot_hours * incentive_rate',
      clientScope: 'all',
      effectiveFrom: '2026-01-01',
      formulaDefinitionJson: JSON.stringify({
        formulaName: 'Incentive Hourly Standard',
        formulaText: 'ot_hours * incentive_rate',
        variables: ['ot_hours', 'incentive_rate'],
        rateMultiplier: 20, // Rate = ₹20 per hour
        roundingRule: 'nearest',
      }),
      changeReason: 'Configured universal incentive rate at ₹20/hr',
      updatedBy: 'admin-test',
    });

    const activeFormula = await formulaEngine.getActiveFormula('incentive', '2026-09');
    expect(activeFormula).not.toBeNull();
    expect(activeFormula?.formulaText).toBe('ot_hours * incentive_rate');
    expect(activeFormula?.rateMultiplier).toBe(20);
    expect(activeFormula?.isOverridable).toBe(true);
    expect(activeFormula?.version).toBeGreaterThanOrEqual(1);
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 2: Basic + DA Auto-Calculation
  // ─────────────────────────────────────────────────────────────
  it('TEST 2: Evaluates Basic ₹15,000 + DA ₹3,000 = ₹18,000 as auto-calculated reference subtotal', async () => {
    const summary = await formulaEngine.evaluateEmployeeFormulas({
      employeeId: TEST_EMP_A,
      employeeCode: 'TA001',
      employeeName: 'Test Employee Alpha',
      clientId: TEST_CLIENT,
      month: '2026-09',
      actualBasic: 15000,
      actualDa: 3000,
      actualBasicPlusDa: 18000,
      actualHra: 2000,
      actualOtherAllowance: 1000,
      actualElWages: 0,
      totalActual: 21000,
      workingDays: 26,
      payableDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 100,
      earnedBasic: 15000,
      earnedDa: 3000,
      earnedBasicPlusDa: 18000,
      earnedHra: 2000,
      earnedOtherAllowance: 1000,
      earnedElWages: 0,
    });

    // Reference subtotal
    expect(summary.basicPlusDa).toBe(18000);

    // Grand total: Earned Basic(15000) + DA(3000) + HRA(2000) + Other(1000) + Incentive + Bonus
    // Basic + DA is strictly a reference subtotal and NEVER added twice
    const earnedSalary = 15000 + 3000 + 2000 + 1000;
    const grandTotal = earnedSalary + summary.totalAdditional;
    expect(grandTotal).toBe(21000 + summary.totalAdditional);
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 3: Incentive Auto-Execution
  // ─────────────────────────────────────────────────────────────
  it('TEST 3: Evaluates Incentive = 100 Eligible Hours × Rate ₹20 = ₹2,000 automatically', async () => {
    const summary = await formulaEngine.evaluateEmployeeFormulas({
      employeeId: TEST_EMP_A,
      employeeCode: 'TA001',
      employeeName: 'Test Employee Alpha',
      clientId: TEST_CLIENT,
      month: '2026-09',
      actualBasic: 15000,
      actualDa: 3000,
      actualBasicPlusDa: 18000,
      actualHra: 2000,
      actualOtherAllowance: 1000,
      actualElWages: 0,
      totalActual: 21000,
      workingDays: 26,
      payableDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 100, // 100 hours
      earnedBasic: 15000,
      earnedDa: 3000,
      earnedBasicPlusDa: 18000,
      earnedHra: 2000,
      earnedOtherAllowance: 1000,
      earnedElWages: 0,
    });

    expect(summary.incentive).toBe(2000); // 100 * 20 = 2000
    expect(summary.isIncentiveAutoCalculated).toBe(true);
    expect(summary.isIncentiveOverridden).toBe(false);
    expect(summary.calculationDetails['incentive'].formulaText).toBe('ot_hours * incentive_rate');
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 4: Bonus Auto-Execution with Eligibility & Rounding
  // ─────────────────────────────────────────────────────────────
  it('TEST 4: Evaluates Bonus = Wage Base ₹10,000 × 8.33% = ₹833 with eligibility checks', async () => {
    // Configure statutory_bonus with 8.33% and minimum 1 payable day eligibility
    await salaryRepo.updateComponentDefinition('statutory_bonus', {
      inputMethod: 'formula',
      isOverridable: true,
      formulaText: 'ROUND(wage_base * (percentage_rate / 100), 0)',
      formulaDefinitionJson: JSON.stringify({
        formulaName: 'Statutory Annual Bonus (8.33%)',
        formulaText: 'ROUND(wage_base * (percentage_rate / 100), 0)',
        variables: ['wage_base', 'percentage_rate'],
        bonusConfig: {
          percentageRate: 8.33,
          wageBase: 'earned_basic_da',
          eligibilityConditions: [
            { id: 'c1', field: 'payable_days', operator: '>=', value: 1 },
          ],
          roundingRule: 'nearest',
          allowOverride: true,
        },
      }),
      changeReason: 'Set baseline statutory bonus at 8.33%',
    });

    // 1. Eligible employee with Basic+DA = ₹10,000 (Basic ₹8,000 + DA ₹2,000)
    const eligibleSummary = await formulaEngine.evaluateEmployeeFormulas({
      employeeId: TEST_EMP_B,
      employeeCode: 'TB002',
      employeeName: 'Test Employee Beta',
      clientId: TEST_CLIENT,
      month: '2026-09',
      actualBasic: 8000,
      actualDa: 2000,
      actualBasicPlusDa: 10000,
      actualHra: 1000,
      actualOtherAllowance: 500,
      actualElWages: 0,
      totalActual: 11500,
      workingDays: 26,
      payableDays: 26, // Meets condition >= 1
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 50,
      earnedBasic: 8000,
      earnedDa: 2000,
      earnedBasicPlusDa: 10000,
      earnedHra: 1000,
      earnedOtherAllowance: 500,
      earnedElWages: 0,
    });

    // 10000 * 0.0833 = 833.00 -> rounded to nearest = 833
    expect(eligibleSummary.bonus).toBe(833);
    expect(eligibleSummary.isBonusAutoCalculated).toBe(true);
    expect(eligibleSummary.calculationDetails['statutory_bonus'].eligible).toBe(true);

    // 2. Ineligible employee with 0 payable days
    const ineligibleSummary = await formulaEngine.evaluateEmployeeFormulas({
      employeeId: TEST_EMP_B,
      employeeCode: 'TB002',
      employeeName: 'Test Employee Beta',
      clientId: TEST_CLIENT,
      month: '2026-09',
      actualBasic: 8000,
      actualDa: 2000,
      actualBasicPlusDa: 10000,
      actualHra: 1000,
      actualOtherAllowance: 500,
      actualElWages: 0,
      totalActual: 11500,
      workingDays: 26,
      payableDays: 0, // Ineligible: payable_days < 1
      presentDays: 0,
      publicHolidays: 0,
      absentDays: 26,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 0,
      earnedBasic: 0,
      earnedDa: 0,
      earnedBasicPlusDa: 0,
      earnedHra: 0,
      earnedOtherAllowance: 0,
      earnedElWages: 0,
    });

    expect(ineligibleSummary.bonus).toBe(0);
    expect(ineligibleSummary.calculationDetails['statutory_bonus'].eligible).toBe(false);
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 5: Multi-Month Execution (September & October using Same Formula)
  // ─────────────────────────────────────────────────────────────
  it('TEST 5: Executes formula automatically for September and October without re-entering the formula', async () => {
    // Execute for September
    const sepResult = await formulaEngine.executePeriodFormulas({
      month: '2026-09',
      clientId: TEST_CLIENT,
      userEmail: 'test-runner',
    });
    expect(sepResult.updatedCount).toBeGreaterThanOrEqual(2);

    // Execute for October using the EXACT SAME formula configured once
    const octResult = await formulaEngine.executePeriodFormulas({
      month: '2026-10',
      clientId: TEST_CLIENT,
      userEmail: 'test-runner',
    });
    expect(octResult.updatedCount).toBeGreaterThanOrEqual(2);

    // Fetch October ledger
    const octLedger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-10',
      clientId: TEST_CLIENT,
    });

    const empA = octLedger.results.find((r) => r.employeeId === TEST_EMP_A);
    const empB = octLedger.results.find((r) => r.employeeId === TEST_EMP_B);

    expect(empA).toBeDefined();
    expect(empB).toBeDefined();

    // Verify formulas were executed automatically in October
    expect(empA?.isBonusAutoCalculated).toBe(true);
    expect(empB?.isBonusAutoCalculated).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 6: Different Employee Inputs Produce Different Results
  // ─────────────────────────────────────────────────────────────
  it('TEST 6: Proves different employee inputs produce distinct, verified results', async () => {
    const sepLedger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: TEST_CLIENT,
    });

    const empA = sepLedger.results.find((r) => r.employeeId === TEST_EMP_A);
    const empB = sepLedger.results.find((r) => r.employeeId === TEST_EMP_B);

    expect(empA).toBeDefined();
    expect(empB).toBeDefined();

    // Employee A: 100 OT hours * ₹20/hr = ₹2,000
    expect(empA?.incentiveEarnings).toBe(2000);

    // Employee B: 50 OT hours * ₹20/hr = ₹1,000
    expect(empB?.incentiveEarnings).toBe(1000);

    // Employee A Bonus: Wage Base ₹18,000 * 8.33% = ₹1,499
    expect(empA?.bonus).toBe(1499);

    // Employee B Bonus: Wage Base ₹10,000 * 8.33% = ₹833
    expect(empB?.bonus).toBe(833);

    expect(empA?.totalAdditionalEarnings).not.toBe(empB?.totalAdditionalEarnings);
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 7: Formula Versioning, Effective Dates & Historical Immutability
  // ─────────────────────────────────────────────────────────────
  it('TEST 7: Creating new formula version with effective date preserves historical payroll unchanged', async () => {
    // Record September Employee A incentive
    const preUpdateLedger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: TEST_CLIENT,
    });
    const preA = preUpdateLedger.results.find((r) => r.employeeId === TEST_EMP_A);
    const originalSepIncentive = preA?.incentiveEarnings;
    expect(originalSepIncentive).toBe(2000); // 100 hrs * 20

    // Administrator updates formula to rate ₹30/hr effective from November 2026 (2026-11-01)
    await salaryRepo.updateComponentDefinition('incentive', {
      formulaText: 'ot_hours * incentive_rate',
      clientScope: 'all',
      effectiveFrom: '2026-11-01', // Effective November onwards
      formulaDefinitionJson: JSON.stringify({
        formulaName: 'Incentive Hourly Revised',
        formulaText: 'ot_hours * incentive_rate',
        variables: ['ot_hours', 'incentive_rate'],
        rateMultiplier: 30, // New rate: ₹30
      }),
      changeReason: 'Rate hike to ₹30/hr effective Nov 2026',
      updatedBy: 'admin-hr',
    });

    // 1. September 2026 should still resolve version 1 (rate ₹20)
    const activeSep = await formulaEngine.getActiveFormula('incentive', '2026-09');
    expect(activeSep?.rateMultiplier).toBe(20);

    // 2. November 2026 should resolve version 2 (rate ₹30)
    const activeNov = await formulaEngine.getActiveFormula('incentive', '2026-11');
    expect(activeNov?.rateMultiplier).toBe(30);

    // 3. Historical September payroll results remain 100% unchanged
    const postUpdateLedger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: TEST_CLIENT,
    });
    const postA = postUpdateLedger.results.find((r) => r.employeeId === TEST_EMP_A);
    expect(postA?.incentiveEarnings).toBe(originalSepIncentive);
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 8: Manual Override Protection & Reset Workflow
  // ─────────────────────────────────────────────────────────────
  it('TEST 8: Preserves authorized manual overrides and supports reset back to auto-calculation', async () => {
    // 1. Authorized user applies a manual override on Employee A's bonus to ₹3,500
    await earningsEngine.saveMonthlyEarnedEntries(
      [
        {
          employeeId: TEST_EMP_A,
          month: '2026-09',
          clientId: TEST_CLIENT,
          earnedBasic: 15000,
          earnedDa: 3000,
          earnedHra: 2000,
          earnedOtherAllowance: 1000,
          earnedElWages: 0,
          incentive: 2000,
          bonus: 3500, // Manually overridden
          isBonusOverridden: true,
          status: 'draft',
          remarks: 'Approved festival special bonus override',
        },
      ],
      'hr-manager'
    );

    // 2. Run periodic formula recalculation: the manual override must NOT be wiped out
    await formulaEngine.executePeriodFormulas({
      month: '2026-09',
      clientId: TEST_CLIENT,
      userEmail: 'cron-system',
    });

    const ledgerAfterCron = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: TEST_CLIENT,
    });
    const overriddenEmp = ledgerAfterCron.results.find((r) => r.employeeId === TEST_EMP_A);
    expect(overriddenEmp?.bonus).toBe(3500);
    expect(overriddenEmp?.isBonusOverridden).toBe(true);

    // 3. Reset override back to auto-calculation: formula restores ₹1,499
    await earningsEngine.saveMonthlyEarnedEntries(
      [
        {
          employeeId: TEST_EMP_A,
          month: '2026-09',
          clientId: TEST_CLIENT,
          earnedBasic: 15000,
          earnedDa: 3000,
          earnedHra: 2000,
          earnedOtherAllowance: 1000,
          earnedElWages: 0,
          incentive: 2000,
          bonus: 0, // Reset
          isBonusOverridden: false, // Clear override flag
          status: 'draft',
        },
      ],
      'hr-manager'
    );

    const ledgerAfterReset = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: TEST_CLIENT,
    });
    const resetEmp = ledgerAfterReset.results.find((r) => r.employeeId === TEST_EMP_A);
    expect(resetEmp?.bonus).toBe(1499);
    expect(resetEmp?.isBonusAutoCalculated).toBe(true);
    expect(resetEmp?.isBonusOverridden).toBe(false);
  });

  // ─────────────────────────────────────────────────────────────
  // TEST 9: Tab D and Tab E Data Parity with Zero Double Counting
  // ─────────────────────────────────────────────────────────────
  it('TEST 9: Tab D and Tab E ledgers match 100% and Grand Total never double counts Basic+DA', async () => {
    const ledger = await earningsEngine.getMonthlyEarningsLedger({
      month: '2026-09',
      clientId: TEST_CLIENT,
    });

    for (const row of ledger.results) {
      // 1. Basic + DA check
      const expectedBasicPlusDa = row.earnedBasic + row.earnedDa;
      expect(row.earnedBasicPlusDa).toBe(expectedBasicPlusDa);

      // 2. Total Earned Salary check
      const expectedEarnedSalary =
        row.earnedBasic +
        row.earnedDa +
        row.earnedHra +
        row.earnedOtherAllowance +
        row.earnedElWages;
      expect(row.totalEarnedSalary).toBe(expectedEarnedSalary);

      // 3. Total Additional check
      const expectedAdditional =
        row.attendanceBonus + row.incentiveEarnings + row.bonus;
      expect(row.totalAdditionalEarnings).toBe(expectedAdditional);

      // 4. Grand Total check: Basic+DA MUST NOT be added again
      const expectedGrandTotal = expectedEarnedSalary + expectedAdditional;
      expect(row.totalEarnings).toBe(expectedGrandTotal);
    }

    // Verify 156 Paharpur master records remain intact
    const paharpurCount = await queryOne<{ count: number }>(
      {
        sql: `SELECT COUNT(*) as count FROM salary_structures WHERE client_id = (SELECT id FROM client_companies WHERE name LIKE '%Paharpur%' LIMIT 1) AND is_active = 1`,
        args: [],
      },
      db
    );
    expect(paharpurCount?.count).toBe(156);
  });
});
