import { describe, it, expect } from 'vitest';
import {
  createInitialVisualState,
  visualToTechnicalExpression,
  technicalToVisualExpression,
  getReadableEnglishFormula,
  getUnderstandableEligibilityText,
  generateLivePreviewCalculation,
  DEFAULT_SAMPLE_TEST_VALUES,
} from '@/lib/salary/visualFormulaHelper';
import {
  testFormula,
  validateFormula,
  formatToHumanReadableFormula,
} from '@/lib/salary/formulaEngine';

describe('VISUAL NO-CODE FORMULA BUILDER TESTS', () => {
  // ── TEST 1: Statutory Bonus 8.33% ────────────────────────────────
  it('TEST 1: Constructs and translates Statutory Bonus (8.33%) correctly', () => {
    const state = createInitialVisualState('statutory_bonus');
    state.patternType = 'percentage_of_base';
    state.percentage.baseComponents = ['earned_basic', 'earned_da'];
    state.percentage.percentageRate = 8.33;
    state.percentage.roundingRule = 'nearest';

    // 1. Technical Expression Generation
    const techExpr = visualToTechnicalExpression(state);
    expect(techExpr).toBe('ROUND((earned_basic + earned_da) * (8.33 / 100), 0)');

    // 2. Technical Validation
    const validation = validateFormula(techExpr);
    expect(validation.isValid).toBe(true);
    expect(validation.variables).toEqual(expect.arrayContaining(['earned_basic', 'earned_da']));

    // 3. Readable English Display
    const english = getReadableEnglishFormula(state, 'Statutory Bonus');
    expect(english.headline).toBe('Statutory Bonus = (Earned Basic + Earned DA) × 8.33%');
    expect(english.mathExpression).toBe('(Earned Basic + Earned DA) × 8.33%');

    // 4. Live Calculation Preview with prompt-specified values:
    // Earned Basic: ₹13,000, Earned DA: ₹2,600, Bonus Rate: 8.33% -> Expected: ₹1,299
    const preview = generateLivePreviewCalculation(state, {
      earned_basic: 13000,
      earned_da: 2600,
    });
    expect(preview.expectedFinal).toBe(1299);
    expect(preview.expectedFormatted).toBe('₹ 1,299');
    expect(preview.explanationNote).toContain('Expected Bonus: ₹1,299 after nearest rounding');

    // 5. Test with Engine
    const testRes = testFormula(techExpr, {
      earned_basic: 13000,
      earned_da: 2600,
    });
    expect(testRes.success).toBe(true);
    expect(testRes.result).toBe(1299);
  });

  // ── TEST 2: Statutory Bonus with Wage Ceiling Cap ────────────────
  it('TEST 2: Applies ₹7,000 statutory ceiling cap to Bonus calculation', () => {
    const state = createInitialVisualState('statutory_bonus');
    state.patternType = 'percentage_of_base';
    state.percentage.baseComponents = ['earned_basic', 'earned_da'];
    state.percentage.percentageRate = 8.33;
    state.percentage.wageCeilingPaise = 700000; // ₹7,000 cap
    state.percentage.roundingRule = 'nearest';

    const techExpr = visualToTechnicalExpression(state);
    expect(techExpr).toBe('ROUND(MIN((earned_basic + earned_da), 7000) * (8.33 / 100), 0)');

    // Test with ₹13,000 + ₹2,600 = ₹15,600 (capped at 7,000) -> 7,000 * 0.0833 = 583.1 -> 583
    const preview = generateLivePreviewCalculation(state, {
      earned_basic: 13000,
      earned_da: 2600,
    });
    expect(preview.expectedFinal).toBe(583);
    expect(preview.subtotalValue).toContain('Capped at ₹7,000');

    const testRes = testFormula(techExpr, {
      earned_basic: 13000,
      earned_da: 2600,
    });
    expect(testRes.success).toBe(true);
    expect(testRes.result).toBe(583);
  });

  // ── TEST 3: Incentive: OT Hours × Incentive Rate ──────────────────
  it('TEST 3: Constructs and executes Incentive rate calculation', () => {
    const state = createInitialVisualState('incentive');
    state.patternType = 'rate_multiply';
    state.rateMultiply.metricVariable = 'ot_hours';
    state.rateMultiply.rateType = 'variable';
    state.rateMultiply.rateVariable = 'incentive_rate';

    const techExpr = visualToTechnicalExpression(state);
    expect(techExpr).toBe('ROUND(ot_hours * incentive_rate, 0)');

    const english = getReadableEnglishFormula(state, 'Incentive');
    expect(english.headline).toBe('Incentive = OT Hours × Incentive Rate');

    const preview = generateLivePreviewCalculation(state, {
      ot_hours: 44,
      incentive_rate: 100,
    });
    expect(preview.expectedFinal).toBe(4400);

    const testRes = testFormula(techExpr, {
      ot_hours: 44,
      incentive_rate: 100,
    });
    expect(testRes.success).toBe(true);
    expect(testRes.result).toBe(4400);
  });

  // ── TEST 4: Component Addition (Basic + DA) ───────────────────────
  it('TEST 4: Combines components (Earned Basic + Earned DA)', () => {
    const state = createInitialVisualState('basic_da');
    state.patternType = 'component_math';
    state.componentMath.firstVariable = 'earned_basic';
    state.componentMath.items = [{ id: '1', variable: 'earned_da', operator: '+' }];
    state.componentMath.roundingRule = 'nearest';

    const techExpr = visualToTechnicalExpression(state);
    expect(techExpr).toBe('ROUND(earned_basic + earned_da, 0)');

    const english = getReadableEnglishFormula(state, 'Earned Basic + DA');
    expect(english.headline).toBe('Earned Basic + DA = Earned Basic + Earned DA');

    const preview = generateLivePreviewCalculation(state, {
      earned_basic: 13000,
      earned_da: 2600,
    });
    expect(preview.expectedFinal).toBe(15600);
  });

  // ── TEST 5: Attendance Bonus (Conditional Milestone) ──────────────
  it('TEST 5: Evaluates full attendance bonus milestone', () => {
    const state = createInitialVisualState('attendance_bonus');
    state.patternType = 'conditional_rule';
    state.conditionalRule.conditionField = 'payable_days';
    state.conditionalRule.conditionOperator = '>=';
    state.conditionalRule.compareTarget = 'working_days';
    state.conditionalRule.trueAmount = 500;
    state.conditionalRule.falseAmount = 0;

    const techExpr = visualToTechnicalExpression(state);
    expect(techExpr).toBe('IF(payable_days >= working_days AND working_days > 0, 500, 0)');

    const english = getReadableEnglishFormula(state, 'Attendance Bonus');
    expect(english.headline).toContain('Attendance Bonus = If Payable Days ≥ Eligible Working Days, then ₹500, otherwise ₹0');

    // Passes: 26 payable days out of 26 working days -> ₹500
    const previewPass = generateLivePreviewCalculation(state, {
      payable_days: 26,
      working_days: 26,
    });
    expect(previewPass.expectedFinal).toBe(500);

    // Fails: 20 payable days out of 26 working days -> ₹0
    const previewFail = generateLivePreviewCalculation(state, {
      payable_days: 20,
      working_days: 26,
    });
    expect(previewFail.expectedFinal).toBe(0);
  });

  // ── TEST 6: Understandable Eligibility Conditions ─────────────────
  it('TEST 6: Formats eligibility conditions in plain English', () => {
    expect(getUnderstandableEligibilityText('at_least_1_day')).toBe(
      'Employee must have at least 1 payable day in the period.'
    );
    expect(getUnderstandableEligibilityText('full_attendance')).toBe(
      'Employee must have 100% full attendance (Payable Days = Eligible Working Days).'
    );
    expect(getUnderstandableEligibilityText('min_days', 20)).toBe(
      'Employee must have at least 20 payable days in the period.'
    );
    expect(getUnderstandableEligibilityText('none')).toBe(
      'Applicable to all active employees regardless of attendance days.'
    );
  });

  // ── TEST 7: Reverse Parsing from Existing Expressions ─────────────
  it('TEST 7: Automatically reverse-parses existing expressions into Visual State', () => {
    // 1. Bonus expression
    const bonusParsed = technicalToVisualExpression('ROUND(wage_base * (percentage_rate / 100), 0)', 'statutory_bonus');
    expect(bonusParsed.patternType).toBe('percentage_of_base');
    expect(bonusParsed.percentage.percentageRate).toBe(8.33);

    // 2. Incentive expression
    const incentiveParsed = technicalToVisualExpression('ot_hours * incentive_rate', 'incentive');
    expect(incentiveParsed.patternType).toBe('rate_multiply');
    expect(incentiveParsed.rateMultiply.metricVariable).toBe('ot_hours');
    expect(incentiveParsed.rateMultiply.rateVariable).toBe('incentive_rate');

    // 3. Attendance bonus expression
    const attParsed = technicalToVisualExpression('IF(payable_days >= working_days AND working_days > 0, 500, 0)', 'attendance_bonus');
    expect(attParsed.patternType).toBe('conditional_rule');
    expect(attParsed.conditionalRule.trueAmount).toBe(500);
  });

  // ── TEST 8: GLOBAL HUMAN-READABLE FORMULA SYSTEM - 5 CORE EXAMPLES ─
  describe('GLOBAL HUMAN-READABLE FORMULA PARSER & EVALUATION', () => {
    // Sample Context for realistic verification
    const sampleContext = {
      actual_basic: 15000,
      actual_da: 3000,
      actual_hra: 2000,
      actual_other_allowance: 1200,
      actual_el_wages: 500,
      total_actual: 21700,
      earned_basic: 13000,
      earned_da: 2600,
      earned_hra: 1500,
      earned_other_allowance: 1040,
      earned_el_wages: 433,
      payable_days: 26,
      calendar_days: 30,
      working_days: 26,
      ot_hours: 44,
      incentive_rate: 100,
    };

    // EXAMPLE 1: Bonus = (Earned Basic + Earned DA) × 8.33%
    it('EXAMPLE 1: Evaluates Bonus = (Earned Basic + Earned DA) × 8.33%', () => {
      const expr = '(Earned Basic + Earned DA) × 8.33%';
      const validation = validateFormula(expr);
      expect(validation.isValid).toBe(true);
      expect(validation.variables).toEqual(expect.arrayContaining(['earned_basic', 'earned_da']));

      const res = testFormula(expr, sampleContext);
      expect(res.success).toBe(true);
      // (13000 + 2600) * 0.0833 = 15600 * 0.0833 = 1299.48
      expect(res.result).toBe(1299.48);

      // Also verify with rounding wrapper
      const roundedExpr = 'ROUND((Earned Basic + Earned DA) × 8.33%, 0)';
      const roundedRes = testFormula(roundedExpr, sampleContext);
      expect(roundedRes.success).toBe(true);
      expect(roundedRes.result).toBe(1299);
    });

    // EXAMPLE 2: Earned Basic = Actual Basic × Payable Days / Calendar Days
    it('EXAMPLE 2: Evaluates Earned Basic = Actual Basic × Payable Days / Calendar Days', () => {
      const expr = 'Actual Basic × Payable Days / Calendar Days';
      const validation = validateFormula(expr);
      expect(validation.isValid).toBe(true);
      expect(validation.variables).toEqual(
        expect.arrayContaining(['actual_basic', 'payable_days', 'calendar_days'])
      );

      const res = testFormula(expr, sampleContext);
      expect(res.success).toBe(true);
      // 15000 * 26 / 30 = 13000
      expect(res.result).toBe(13000);
      expect(res.formattedResult).toBe('₹ 13,000.00');
    });

    // EXAMPLE 3: Earned DA = Actual DA × Payable Days / Calendar Days
    it('EXAMPLE 3: Evaluates Earned DA = Actual DA × Payable Days / Calendar Days', () => {
      const expr = 'Actual DA × Payable Days / Calendar Days';
      const validation = validateFormula(expr);
      expect(validation.isValid).toBe(true);
      expect(validation.variables).toEqual(
        expect.arrayContaining(['actual_da', 'payable_days', 'calendar_days'])
      );

      const res = testFormula(expr, sampleContext);
      expect(res.success).toBe(true);
      // 3000 * 26 / 30 = 2600
      expect(res.result).toBe(2600);
      expect(res.formattedResult).toBe('₹ 2,600.00');
    });

    // EXAMPLE 4: HRA = Earned Basic × 10%
    it('EXAMPLE 4: Evaluates HRA = Earned Basic × 10%', () => {
      const expr = 'Earned Basic × 10%';
      const validation = validateFormula(expr);
      expect(validation.isValid).toBe(true);
      expect(validation.variables).toContain('earned_basic');

      const res = testFormula(expr, sampleContext);
      expect(res.success).toBe(true);
      // 13000 * 0.10 = 1300
      expect(res.result).toBe(1300);
      expect(res.formattedResult).toBe('₹ 1,300.00');
    });

    // EXAMPLE 5: Other Allowance = Actual Other Allowance × Payable Days / Calendar Days
    it('EXAMPLE 5: Evaluates Other Allowance = Actual Other Allowance × Payable Days / Calendar Days', () => {
      const expr = 'Actual Other Allowance × Payable Days / Calendar Days';
      const validation = validateFormula(expr);
      expect(validation.isValid).toBe(true);
      expect(validation.variables).toEqual(
        expect.arrayContaining(['actual_other_allowance', 'payable_days', 'calendar_days'])
      );

      const res = testFormula(expr, sampleContext);
      expect(res.success).toBe(true);
      // 1200 * 26 / 30 = 1040
      expect(res.result).toBe(1040);
      expect(res.formattedResult).toBe('₹ 1,040.00');
    });

    // TEST 9: Normalizes assignment prefixes gracefully
    it('TEST 9: Tolerates label assignment prefixes like "Bonus = ..."', () => {
      const exprWithPrefix = 'Bonus = (Earned Basic + Earned DA) × 8.33%';
      const res = testFormula(exprWithPrefix, sampleContext);
      expect(res.success).toBe(true);
      expect(res.result).toBe(1299.48);

      const exprWithPrefix2 = 'Earned Basic = Actual Basic × Payable Days / Calendar Days';
      const res2 = testFormula(exprWithPrefix2, sampleContext);
      expect(res2.success).toBe(true);
      expect(res2.result).toBe(13000);
    });

    // TEST 10: Supports conditional IF and logical functions with readable syntax
    it('TEST 10: Supports IF function with readable variables', () => {
      const ifExpr = 'IF(Payable Days >= 1, (Earned Basic + Earned DA) × 8.33%, 0)';
      const resPass = testFormula(ifExpr, sampleContext);
      expect(resPass.success).toBe(true);
      expect(resPass.result).toBe(1299.48);

      const resZero = testFormula(ifExpr, { ...sampleContext, payable_days: 0 });
      expect(resZero.success).toBe(true);
      expect(resZero.result).toBe(0);
    });

    // TEST 11: Bidirectional Formatter converts technical expressions to Human-Readable
    it('TEST 11: Bidirectional Formatter renders technical expressions in clean business language', () => {
      expect(formatToHumanReadableFormula('(earned_basic + earned_da) * (8.33 / 100)')).toBe(
        '(Earned Basic + Earned DA) × 8.33%'
      );
      expect(formatToHumanReadableFormula('actual_basic * payable_days / calendar_days')).toBe(
        'Actual Basic × Payable Days / Calendar Days'
      );
      expect(formatToHumanReadableFormula('actual_da * payable_days / calendar_days')).toBe(
        'Actual DA × Payable Days / Calendar Days'
      );
      expect(formatToHumanReadableFormula('earned_basic * (10 / 100)')).toBe(
        'Earned Basic × 10%'
      );
      expect(
        formatToHumanReadableFormula('actual_other_allowance * payable_days / calendar_days')
      ).toBe('Actual Other Allowance × Payable Days / Calendar Days');
    });

    // TEST 12: Pro-Rata Visual State generation
    it('TEST 12: Constructs pro-rata attendance visual state correctly', () => {
      const state = createInitialVisualState('basic');
      expect(state.patternType).toBe('pro_rata');
      expect(state.proRata.masterComponent).toBe('actual_basic');
      expect(state.proRata.multiplierMetric).toBe('payable_days');
      expect(state.proRata.divisorMetric).toBe('calendar_days');

      const tech = visualToTechnicalExpression(state);
      expect(tech).toBe('ROUND(actual_basic * payable_days / calendar_days, 0)');

      const english = getReadableEnglishFormula(state, 'Earned Basic');
      expect(english.headline).toBe('Earned Basic = Actual Basic × Payable Days / Calendar Days');

      const preview = generateLivePreviewCalculation(state, sampleContext);
      expect(preview.expectedFinal).toBe(13000);
      expect(preview.explanationNote).toContain('Actual Basic (₹15,000) × 26 / 30 days = ₹13,000');
    });
  });
});
