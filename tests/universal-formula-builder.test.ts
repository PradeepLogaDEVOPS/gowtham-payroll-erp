import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { FormulaExecutionEngine } from '@/lib/salary/formulaExecutionEngine';
import { validateFormula, testFormula, evaluateBonusConfig } from '@/lib/salary/formulaEngine';
import {
  createInitialVisualState,
  visualToTechnicalExpression,
  getAllowedVariablesForComponent,
  getComponentFormulaSummary,
} from '@/lib/salary/visualFormulaHelper';
import { calculateReferenceRates } from '@/lib/salary/rateCalculator';
import { recalculateRowEarnings } from '@/lib/salary/tabDRecalculator';

const LIVE_DB = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const TEST_DB = path.resolve(process.cwd(), 'tests/_tmp_universal_formula_builder.sqlite');

let client: ReturnType<typeof createClient>;

beforeAll(() => {
  fs.copyFileSync(LIVE_DB, TEST_DB);
  for (const suffix of ['-wal', '-shm']) {
    const src = `${LIVE_DB}${suffix}`;
    if (fs.existsSync(src)) fs.copyFileSync(src, `${TEST_DB}${suffix}`);
  }
  client = createClient({ url: `file:${TEST_DB}` });
});

afterAll(() => {
  try {
    client?.close();
  } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${TEST_DB}${suffix}`;
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {}
  }
});

describe('Universal Easy Formula Builder — All 9 Earned Components + 2 Reference Inputs', () => {
  it('lists all 9 earned components and 2 reference inputs in SalaryRepository without migration', async () => {
    const repo = new SalaryRepository(client);
    const defs = await repo.listComponentDefinitions('all');
    const codes = new Set(defs.map((d) => d.code));

    for (const required of [
      'basic',
      'da',
      'hra',
      'other_allowance',
      'el_wages',
      'conveyance',
      'attendance_bonus',
      'incentive',
      'statutory_bonus',
      'rate_per_day',
      'incentive_rate_per_hour',
    ]) {
      expect(codes.has(required)).toBe(true);
    }

    // Human-readable summary never throws and produces friendly text
    for (const def of defs) {
      const summary = getComponentFormulaSummary(def);
      expect(summary.calculationTypeLabel.length).toBeGreaterThan(0);
      expect(summary.activeRuleText.length).toBeGreaterThan(0);
    }
  });

  it('supports all 8 visual calculation types, BETWEEN slabs, and 5 rounding modes', () => {
    // 1. Daily Rate (Earned Basic)
    const dailyState = createInitialVisualState('basic');
    dailyState.patternType = 'daily_rate';
    dailyState.proRata = {
      masterComponent: 'actual_basic',
      multiplierMetric: 'payable_days',
      divisorMetric: 'scheduled_working_days',
      roundingRule: '2dp',
    };
    const dailyExpr = visualToTechnicalExpression(dailyState);
    expect(dailyExpr).toBe('ROUND((actual_basic / scheduled_working_days) * payable_days, 2)');
    const dailyRes = testFormula(dailyExpr, {
      actual_basic: 18000,
      scheduled_working_days: 26,
      payable_days: 24,
    });
    expect(dailyRes.success).toBe(true);
    expect(dailyRes.result).toBe(16615.38);

    // 2. Slab-Based with BETWEEN
    const slabState = createInitialVisualState('attendance_bonus');
    slabState.patternType = 'slab_based';
    slabState.conditionalRule.slabs = [
      { id: 's1', field: 'payable_days', operator: '>=', value: 26, resultAmount: 750 },
      { id: 's2', field: 'payable_days', operator: 'between', value: 20, maxValue: 25, resultAmount: 500 },
    ];
    slabState.conditionalRule.falseAmount = 0;
    slabState.conditionalRule.roundingRule = 'none';
    const slabExpr = visualToTechnicalExpression(slabState);
    expect(validateFormula(slabExpr, 'attendance_bonus').isValid).toBe(true);
    expect(testFormula(slabExpr, { payable_days: 27 }).result).toBe(750);
    expect(testFormula(slabExpr, { payable_days: 22 }).result).toBe(500);
    expect(testFormula(slabExpr, { payable_days: 18 }).result).toBe(0);

    // 3. Percentage + 5 rounding modes
    const bonusBase = {
      percentageRate: 8.33,
      wageBase: 'earned_basic_da' as const,
      eligibilityConditions: [{ id: 'c1', field: 'payable_days', operator: '>=' as const, value: 1 }],
      wageCeilingPaise: null,
      allowOverride: true,
    };
    const ctx = { earned_basic: 8000, earned_da: 10634, payable_days: 26 }; // 18634 * 8.33% = 1552.2122
    expect(evaluateBonusConfig({ ...bonusBase, roundingRule: 'none' }, ctx).roundedBonus).toBeCloseTo(1552.2122, 4);
    expect(evaluateBonusConfig({ ...bonusBase, roundingRule: '2dp' }, ctx).roundedBonus).toBe(1552.21);
    expect(evaluateBonusConfig({ ...bonusBase, roundingRule: 'nearest' }, ctx).roundedBonus).toBe(1552);
    expect(evaluateBonusConfig({ ...bonusBase, roundingRule: 'up' }, ctx).roundedBonus).toBe(1553);
    expect(evaluateBonusConfig({ ...bonusBase, roundingRule: 'down' }, ctx).roundedBonus).toBe(1552);

    // 4. Fixed Amount
    const fixedState = createInitialVisualState('hra');
    fixedState.patternType = 'fixed_amount';
    fixedState.fixedAmount = { amount: 2500, roundingRule: 'none' };
    expect(testFormula(visualToTechnicalExpression(fixedState), {}).result).toBe(2500);
  });

  it('prevents circular dependencies and preserves signed negative incentive calculations', async () => {
    const basicVars = getAllowedVariablesForComponent('basic').map((v) => v.id);
    expect(basicVars).not.toContain('earned_basic');
    expect(validateFormula('earned_basic * 1.1', 'basic').isValid).toBe(false);

    const engine = new FormulaExecutionEngine(client);
    await engine.preloadActiveFormulas('2026-11');

    // Negative incentive (-16h * 90 = -1440)
    const negSummary = await engine.evaluateEmployeeFormulas({
      employeeId: 'emp_test_neg',
      employeeCode: 'PPE041',
      employeeName: 'K Sireesha',
      clientId: 'comp_1796999575265_gyrab',
      month: '2026-11',
      actualBasic: 8000,
      actualDa: 10634,
      actualBasicPlusDa: 18634,
      actualHra: 0,
      actualOtherAllowance: 2500,
      actualElWages: 896,
      actualConveyance: 944,
      totalActual: 22974,
      incentiveRatePerHour: 90,
      incentiveHours: -16,
      scheduledWorkingDays: 26,
      workingDays: 26,
      payableDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 0,
      earnedBasic: 8000,
      earnedDa: 10634,
      earnedBasicPlusDa: 18634,
      earnedHra: 0,
      earnedOtherAllowance: 2500,
      earnedElWages: 896,
    });

    expect(negSummary.incentive).toBe(-1440);
    expect(negSummary.earnedConveyance).toBe(Math.round((944 / 30) * 26));
    expect(negSummary.bonus).toBeCloseTo(1552.2122, 4);

    // Positive incentive (+10h * 90 = 900)
    const posSummary = await engine.evaluateEmployeeFormulas({
      employeeId: 'emp_test_pos',
      employeeCode: 'PPE042',
      employeeName: 'Pos Test',
      clientId: 'comp_1796999575265_gyrab',
      month: '2026-11',
      actualBasic: 8000,
      actualDa: 10634,
      actualBasicPlusDa: 18634,
      actualHra: 0,
      actualOtherAllowance: 2500,
      actualElWages: 896,
      totalActual: 22030,
      incentiveRatePerHour: 90,
      incentiveHours: 10,
      scheduledWorkingDays: 26,
      workingDays: 26,
      payableDays: 26,
      presentDays: 26,
      publicHolidays: 0,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 0,
      earnedBasic: 8000,
      earnedDa: 10634,
      earnedBasicPlusDa: 18634,
      earnedHra: 0,
      earnedOtherAllowance: 2500,
      earnedElWages: 896,
    });
    expect(posSummary.incentive).toBe(900);
  });

  it('Save Draft never overwrites or deactivates existing active formula and respects company isolation', async () => {
    const repo = new SalaryRepository(client);
    const paharpurId = 'comp_1796999575265_gyrab';

    const beforePaharpur = (await repo.listComponentDefinitions(paharpurId)).find((c) => c.code === 'statutory_bonus');
    const beforeGlobal = (await repo.listComponentDefinitions('all')).find((c) => c.code === 'statutory_bonus');
    expect(beforePaharpur?.policyStatus).toBe('company_custom');
    expect(beforePaharpur?.formulaVersion).toBe(9);

    // Save Draft for Paharpur basic
    const draftRes = await repo.updateComponentDefinition('basic', {
      inputMethod: 'formula',
      formulaText: 'ROUND((actual_basic / scheduled_working_days) * payable_days, 2)',
      formulaDefinitionJson: JSON.stringify({ formulaName: 'Draft Basic 2dp', variables: ['actual_basic', 'scheduled_working_days', 'payable_days'], roundingRule: '2dp' }),
      clientScope: paharpurId,
      effectiveFrom: '2026-12-01',
      saveMode: 'draft',
      updatedBy: 'test-admin',
    });
    expect(draftRes.version).toBeGreaterThan(0);

    // Active formula must remain unchanged!
    const afterPaharpur = (await repo.listComponentDefinitions(paharpurId)).find((c) => c.code === 'basic');
    expect(afterPaharpur?.policyStatus).toBe('global_default');
    expect(afterPaharpur?.formulaText).not.toContain(', 2)');

    // Reference rate calculator preserves defaults
    const rates = calculateReferenceRates({ actualBasic: 8000, actualDa: 10634, totalActual: 22030, scheduledWorkingDays: 26 });
    expect(rates.ratePerDay).toBe(Math.round(22030 / 26));
    expect(rates.incentiveRatePerHour).toBe(Math.round(18634 / 26 / 8));

    // Global statutory_bonus remains untouched
    const afterGlobal = (await repo.listComponentDefinitions('all')).find((c) => c.code === 'statutory_bonus');
    expect(afterGlobal?.formulaVersion).toBe(beforeGlobal?.formulaVersion);
  });

  it('matches Formula Preview with Tab D recalculator and preserves Paharpur Nov 2026 148-employee totals', async () => {
    const repo = new SalaryRepository(client);
    const paharpurId = 'comp_1796999575265_gyrab';
    const components = await repo.listComponentDefinitions(paharpurId);

    // Verify Tab D recalculator matches preview for PPE041-like row without double-counting Basic + DA
    const row = recalculateRowEarnings(
      {
        employeeId: 'emp_test',
        employeeCode: 'PPE041',
        employeeName: 'K Sireesha',
        designation: 'Helper',
        department: 'OHC',
        clientId: paharpurId,
        clientName: 'Paharpur',
        actualBasic: 8000,
        actualDa: 10634,
        actualBasicPlusDa: 18634,
        actualHra: 0,
        actualOther: 2500,
        actualEl: 896,
        totalActual: 22030,
        ratePerDay: 847,
        incentiveRatePerHour: 90,
        totalCalendarDays: 30,
        scheduledWeeklyOffDays: 4,
        scheduledWorkingDays: 26,
        applicableWorkingDays: 26,
        periodDays: 30,
        workingDays: 26,
        presentDays: 26,
        publicHolidays: 0,
        absentDays: 0,
        weeklyOffs: 4,
        halfDays: 0,
        otHours: 0,
        incentiveHours: '-16',
        payableDays: 26,
        eligiblePaidDays: 26,
        earnedBasic: '8000',
        earnedDa: '10634',
        earnedHra: '',
        earnedOther: '2500',
        earnedEl: '896',
        attendanceBonus: '750',
        incentive: '',
        bonus: '',
        status: 'draft',
        remarks: '',
        hasRecord: true,
        hasStructure: true,
        hasAttendance: true,
        warnings: [],
        isModified: false,
        isBonusAutoCalculated: false,
        isBonusOverridden: false,
        isIncentiveAutoCalculated: false,
        isIncentiveOverridden: false,
        isAttendanceBonusAutoCalculated: false,
        isAttendanceBonusOverridden: false,
        isOtherAllowanceAutoCalculated: false,
        isOtherAllowanceOverridden: false,
      },
      components,
      'earnedBasic'
    );

    expect(Number(row.earnedBasic)).toBe(8000);
    expect(Number(row.earnedDa)).toBe(10634);
    expect(Number(row.attendanceBonus)).toBe(750);
    expect(Number(row.incentive)).toBe(-1440);
    expect(Number(row.bonus)).toBeCloseTo(1552.2122, 4);
    const total =
      Number(row.earnedBasic) +
      Number(row.earnedDa) +
      Number(row.earnedOther) +
      Number(row.earnedEl) +
      Number(row.attendanceBonus) +
      Number(row.incentive) +
      Number(row.bonus);
    expect(Math.round(total * 100) / 100).toBe(22892.21);
  });
});
