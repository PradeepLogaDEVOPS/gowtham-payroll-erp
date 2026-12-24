/**
 * Visual No-Code Formula Helper
 * Gowtham Enterprises Facility Payroll ERP
 *
 * Provides bidirectional translation between:
 * 1. Friendly visual formula configuration (readable component names, dropdowns, operators)
 * 2. Approved internal formula expressions executable by formulaEngine.ts
 * 3. Human-readable English explanations
 * 4. Understandable eligibility conditions
 * 5. Real-time sample calculation previews
 */

import { APPROVED_VARIABLES, testFormula, type FormulaVariableMeta } from './formulaEngine';

export type RoundingMode = 'none' | '2dp' | 'nearest' | 'up' | 'down';

export type VisualFormulaType =
  | 'daily_rate'            // e.g. Actual Basic ÷ Scheduled Working Days × Payable Days
  | 'hourly_rate'           // e.g. Incentive Hours × Incentive Rate Per Hour
  | 'percentage_of_base'    // e.g. Bonus 8.33%: (Earned Basic + Earned DA) × 8.33%
  | 'slab_based'            // e.g. Attendance Bonus: IF Payable Days >= 27 THEN 750 ... ELSE 0
  | 'conditional_rule'      // e.g. IF Payable Days >= 26 THEN 500 ELSE 0
  | 'basic_calc'            // e.g. Simple 2-3 term arithmetic with operator buttons
  | 'fixed_amount'          // e.g. Fixed ₹ amount
  | 'step_by_step'          // Custom visual multi-step calculator
  | 'rate_multiply'         // legacy alias -> hourly_rate
  | 'component_math'        // legacy alias -> basic_calc
  | 'pro_rata';             // legacy alias -> daily_rate

export interface ProRataConfig {
  masterComponent: string;
  multiplierMetric: string;
  divisorMetric: string;
  roundingRule: RoundingMode;
}

export interface PercentageConfig {
  baseComponents: string[];
  percentageRate: number;
  wageCeilingPaise: number | null;
  roundingRule: RoundingMode;
}

export interface RateMultiplyConfig {
  metricVariable: string;
  rateType: 'variable' | 'fixed';
  rateVariable: string;
  fixedRateAmount: number;
  roundingRule: RoundingMode;
}

export interface ComponentMathItem {
  id: string;
  variable: string;
  operator: '+' | '-' | '*' | '/';
}

export interface ComponentMathConfig {
  firstVariable: string;
  items: ComponentMathItem[];
  multiplier: number;
  roundingRule: RoundingMode;
}

export interface SlabRow {
  id: string;
  field: string;
  operator: '>=' | '<=' | '>' | '<' | '==' | 'between';
  value: number;
  maxValue?: number;
  resultAmount: number;
}

export interface ConditionalRuleConfig {
  conditionField: string;
  conditionOperator: '>=' | '==' | '>' | '<=' | '<' | 'between';
  compareTarget: 'working_days' | 'fixed_value';
  compareValue: number;
  compareMaxValue?: number;
  trueAmount: number;
  falseAmount: number;
  slabs?: SlabRow[];
  roundingRule: RoundingMode;
}

export interface StepItem {
  id: string;
  type: 'variable' | 'number' | 'function';
  value: string;
  operatorBefore?: '+' | '-' | '*' | '/';
  fnName?: 'MIN' | 'MAX' | 'ROUND';
  secondaryValue?: string;
}

export interface StepByStepConfig {
  terms: StepItem[];
  roundingRule: RoundingMode;
}

export interface FixedAmountConfig {
  amount: number;
  roundingRule: RoundingMode;
}

export interface VisualFormulaState {
  patternType: VisualFormulaType;
  percentage: PercentageConfig;
  rateMultiply: RateMultiplyConfig;
  componentMath: ComponentMathConfig;
  conditionalRule: ConditionalRuleConfig;
  stepByStep: StepByStepConfig;
  proRata: ProRataConfig;
  fixedAmount?: FixedAmountConfig;
  eligibilityRule: 'at_least_1_day' | 'full_attendance' | 'min_days' | 'none';
  eligibilityMinDays: number;
}

// ─────────────────────────────────────────────────────────
// Friendly Labels & Metadata Lookup
// ─────────────────────────────────────────────────────────

export const FRIENDLY_COMPONENT_LABELS: Record<string, string> = {
  actual_basic: 'Actual Basic',
  actual_da: 'Actual DA',
  actual_basic_da: 'Actual Basic + DA',
  basic_plus_da: 'Basic + DA',
  actual_hra: 'Actual HRA',
  actual_other_allowance: 'Actual Other Allowance',
  actual_el_wages: 'Actual EL Wages',
  actual_conveyance: 'Actual Conveyance',
  total_actual: 'Total Actual',
  rate_per_day: 'Rate Per Day',
  incentive_rate_per_hour: 'Incentive Rate Per Hour',
  incentive_hours: 'Total Incentive Hours',
  earned_basic: 'Earned Basic',
  earned_da: 'Earned DA',
  earned_basic_da: 'Earned Basic + DA',
  earned_hra: 'Earned HRA',
  earned_other_allowance: 'Earned Other Allowance',
  earned_el_wages: 'Earned EL Wages',
  earned_conveyance: 'Earned Conveyance',
  calendar_days: 'Calendar Days',
  scheduled_working_days: 'Scheduled Working Days',
  scheduled_weekly_off_days: 'Scheduled Weekly Offs',
  working_days: 'Eligible Working Days',
  payable_days: 'Payable Days',
  present_days: 'Present Days (P)',
  public_holidays: 'Public Holidays (PH)',
  absent_days: 'Absent Days (A)',
  weekly_offs: 'Weekly Offs (WO)',
  half_days: 'Half Days (HD)',
  ot_hours: 'OT Hours',
  incentive_rate: 'Incentive Rate',
  wage_base: 'Eligible Wage Base',
  percentage_rate: 'Percentage Rate',
  wage_ceiling: 'Wage Ceiling',
};

export function getFriendlyLabel(id: string): string {
  if (FRIENDLY_COMPONENT_LABELS[id.toLowerCase()]) {
    return FRIENDLY_COMPONENT_LABELS[id.toLowerCase()];
  }
  const meta = APPROVED_VARIABLES.find((v) => v.id.toLowerCase() === id.toLowerCase());
  if (meta) return meta.label;
  return id
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// Standard Default Realistic Sample Values for Safe Previews
export const DEFAULT_SAMPLE_TEST_VALUES: Record<string, number> = {
  actual_basic: 15000,
  actual_da: 3000,
  actual_basic_da: 18000,
  basic_plus_da: 18000,
  actual_hra: 2000,
  actual_other_allowance: 1000,
  actual_el_wages: 500,
  actual_conveyance: 944,
  total_actual: 21500,
  rate_per_day: 659,
  incentive_rate_per_hour: 71,
  incentive_hours: 44,
  earned_basic: 13000,
  earned_da: 2600,
  earned_basic_da: 15600,
  earned_hra: 1500,
  earned_other_allowance: 1200,
  earned_el_wages: 800,
  earned_conveyance: 818,
  calendar_days: 30,
  scheduled_working_days: 26,
  scheduled_weekly_off_days: 4,
  working_days: 26,
  payable_days: 26,
  pay_days: 26,
  total_incentive_hours: 44,
  present_days: 25,
  public_holidays: 1,
  absent_days: 0,
  weekly_offs: 4,
  half_days: 0,
  ot_hours: 44,
  incentive_rate: 100,
  wage_base: 15600,
  percentage_rate: 8.33,
  wage_ceiling: 7000,
};

// ─────────────────────────────────────────────────────────
// Default Initial Visual State
// ─────────────────────────────────────────────────────────

export function getAllowedVariablesForComponent(componentCode: string): FormulaVariableMeta[] {
  const code = (componentCode || '').toLowerCase();
  const excluded = new Set<string>();

  if (code === 'rate_per_day') {
    excluded.add('rate_per_day');
    excluded.add('earned_basic');
    excluded.add('earned_da');
    excluded.add('earned_basic_da');
    excluded.add('earned_hra');
    excluded.add('earned_other_allowance');
    excluded.add('earned_el_wages');
    excluded.add('earned_conveyance');
    excluded.add('wage_base');
  } else if (code === 'incentive_rate_per_hour') {
    excluded.add('incentive_rate_per_hour');
    excluded.add('incentive_rate');
    excluded.add('earned_basic');
    excluded.add('earned_da');
    excluded.add('earned_basic_da');
    excluded.add('earned_hra');
    excluded.add('earned_other_allowance');
    excluded.add('earned_el_wages');
    excluded.add('earned_conveyance');
    excluded.add('wage_base');
  } else if (code === 'basic') {
    excluded.add('earned_basic');
    excluded.add('earned_basic_da');
    excluded.add('wage_base');
  } else if (code === 'da') {
    excluded.add('earned_da');
    excluded.add('earned_basic_da');
    excluded.add('wage_base');
  } else if (code === 'hra') {
    excluded.add('earned_hra');
  } else if (code === 'other_allowance') {
    excluded.add('earned_other_allowance');
  } else if (code === 'el_wages') {
    excluded.add('earned_el_wages');
  } else if (code === 'conveyance') {
    excluded.add('earned_conveyance');
  }

  return APPROVED_VARIABLES.filter((v) => !excluded.has(v.id.toLowerCase()));
}

export function applyRoundingWrapper(expr: string, roundingRule: RoundingMode): string {
  switch (roundingRule) {
    case 'up':
      return `CEIL(${expr})`;
    case 'down':
      return `FLOOR(${expr})`;
    case '2dp':
      return `ROUND(${expr}, 2)`;
    case 'nearest':
      return `ROUND(${expr}, 0)`;
    case 'none':
    default:
      return expr;
  }
}

export function applyNumericRounding(val: number, roundingRule: RoundingMode): number {
  switch (roundingRule) {
    case 'nearest':
      return Math.round(val);
    case '2dp':
      return Math.round(val * 100) / 100;
    case 'up':
      return Math.ceil(val);
    case 'down':
      return Math.floor(val);
    case 'none':
    default:
      return val;
  }
}

export function createInitialVisualState(componentCode?: string): VisualFormulaState {
  const isBonus = componentCode === 'statutory_bonus';
  const isIncentive = componentCode === 'incentive';
  const isAttendanceBonus = componentCode === 'attendance_bonus';
  const isConveyance = componentCode === 'conveyance';
  const isRatePerDay = componentCode === 'rate_per_day';
  const isIncRatePerHr = componentCode === 'incentive_rate_per_hour';
  const isDailyRateComponent =
    componentCode === 'basic' ||
    componentCode === 'da' ||
    componentCode === 'other_allowance' ||
    componentCode === 'hra' ||
    componentCode === 'el_wages' ||
    isConveyance ||
    isRatePerDay;

  let patternType: VisualFormulaType = 'percentage_of_base';
  if (isIncentive) patternType = 'hourly_rate';
  else if (isAttendanceBonus) patternType = 'slab_based';
  else if (isDailyRateComponent || isIncRatePerHr) patternType = 'daily_rate';
  else if (!isBonus) patternType = 'basic_calc';

  let defaultMaster = 'actual_basic';
  if (componentCode === 'da') defaultMaster = 'actual_da';
  else if (componentCode === 'other_allowance') defaultMaster = 'actual_other_allowance';
  else if (componentCode === 'hra') defaultMaster = 'actual_hra';
  else if (componentCode === 'el_wages') defaultMaster = 'actual_el_wages';
  else if (isConveyance) defaultMaster = 'actual_conveyance';
  else if (isRatePerDay) defaultMaster = 'total_actual';
  else if (isIncRatePerHr) defaultMaster = 'basic_plus_da';

  return {
    patternType,
    percentage: {
      baseComponents: ['earned_basic', 'earned_da'],
      percentageRate: 8.33,
      wageCeilingPaise: null,
      roundingRule: 'nearest',
    },
    rateMultiply: {
      metricVariable: 'incentive_hours',
      rateType: 'variable',
      rateVariable: 'incentive_rate_per_hour',
      fixedRateAmount: 100,
      roundingRule: 'nearest',
    },
    proRata: {
      masterComponent: defaultMaster,
      multiplierMetric: isRatePerDay || isIncRatePerHr ? '1' : 'payable_days',
      divisorMetric: isConveyance ? '30' : 'scheduled_working_days',
      roundingRule: 'nearest',
    },
    componentMath: {
      firstVariable: 'actual_basic',
      items: [{ id: 'item_1', variable: 'actual_da', operator: '+' }],
      multiplier: 1,
      roundingRule: 'nearest',
    },
    conditionalRule: {
      conditionField: 'payable_days',
      conditionOperator: '>=',
      compareTarget: 'fixed_value',
      compareValue: 26,
      trueAmount: 750,
      falseAmount: 0,
      slabs: [
        { id: 'slab_1', field: 'payable_days', operator: '>=', value: 27, resultAmount: 750 },
        { id: 'slab_2', field: 'payable_days', operator: '>=', value: 26, resultAmount: 500 },
      ],
      roundingRule: 'none',
    },
    fixedAmount: {
      amount: 0,
      roundingRule: 'nearest',
    },
    stepByStep: {
      terms: [
        { id: 't1', type: 'variable', value: 'earned_basic' },
        { id: 't2', type: 'variable', value: 'earned_da', operatorBefore: '+' },
        { id: 't3', type: 'number', value: '0.0833', operatorBefore: '*' },
      ],
      roundingRule: 'nearest',
    },
    eligibilityRule: isBonus ? 'at_least_1_day' : 'none',
    eligibilityMinDays: 1,
  };
}

// ─────────────────────────────────────────────────────────
// Convert Visual Formula to Approved Technical Expression
// ─────────────────────────────────────────────────────────

export function visualToTechnicalExpression(state: VisualFormulaState): string {
  switch (state.patternType) {
    case 'percentage_of_base': {
      const bases = state.percentage.baseComponents.length > 0
        ? state.percentage.baseComponents
        : ['earned_basic', 'earned_da'];
      
      const baseExpr = bases.length === 1 ? bases[0] : `(${bases.join(' + ')})`;
      const rate = state.percentage.percentageRate || 8.33;

      let inner = '';
      if (state.percentage.wageCeilingPaise && state.percentage.wageCeilingPaise > 0) {
        const ceilingInr = state.percentage.wageCeilingPaise / 100;
        inner = `MIN(${baseExpr}, ${ceilingInr}) * (${rate} / 100)`;
      } else {
        inner = `${baseExpr} * (${rate} / 100)`;
      }

      return applyRoundingWrapper(inner, state.percentage.roundingRule);
    }

    case 'hourly_rate':
    case 'rate_multiply': {
      const metric = state.rateMultiply.metricVariable || 'incentive_hours';
      const rate = state.rateMultiply.rateType === 'variable'
        ? (state.rateMultiply.rateVariable || 'incentive_rate_per_hour')
        : (state.rateMultiply.fixedRateAmount ?? 100);

      const inner = `${metric} * ${rate}`;
      return applyRoundingWrapper(inner, state.rateMultiply.roundingRule);
    }

    case 'daily_rate':
    case 'pro_rata': {
      const master = state.proRata.masterComponent || 'actual_basic';
      const mult = state.proRata.multiplierMetric || 'payable_days';
      const div = state.proRata.divisorMetric || 'scheduled_working_days';
      const inner = mult === '1' ? `(${master} / ${div})` : `(${master} / ${div}) * ${mult}`;
      return applyRoundingWrapper(inner, state.proRata.roundingRule);
    }

    case 'basic_calc':
    case 'component_math': {
      const first = state.componentMath.firstVariable || 'actual_basic';
      const items = state.componentMath.items || [];
      let expr = first;
      for (const item of items) {
        expr += ` ${item.operator} ${item.variable}`;
      }
      if (state.componentMath.multiplier && state.componentMath.multiplier !== 1) {
        expr = `(${expr}) * ${state.componentMath.multiplier}`;
      }
      return applyRoundingWrapper(expr, state.componentMath.roundingRule || 'none');
    }

    case 'slab_based': {
      const slabs = state.conditionalRule.slabs || [];
      const elseVal = state.conditionalRule.falseAmount ?? 0;
      if (slabs.length === 0) {
        return String(elseVal);
      }
      let expr = String(elseVal);
      for (let i = slabs.length - 1; i >= 0; i--) {
        const s = slabs[i];
        const field = s.field || 'payable_days';
        const cond =
          s.operator === 'between'
            ? `(${field} >= ${s.value ?? 0} AND ${field} <= ${s.maxValue ?? s.value ?? 0})`
            : `${field} ${s.operator} ${s.value ?? 0}`;
        expr = `IF(${cond}, ${s.resultAmount ?? 0}, ${expr})`;
      }
      return applyRoundingWrapper(expr, state.conditionalRule.roundingRule || 'none');
    }

    case 'conditional_rule': {
      const field = state.conditionalRule.conditionField || 'payable_days';
      const op = state.conditionalRule.conditionOperator || '>=';
      let conditionExpr = '';
      if (op === 'between') {
        const minV = state.conditionalRule.compareValue ?? 0;
        const maxV = state.conditionalRule.compareMaxValue ?? minV;
        conditionExpr = `(${field} >= ${minV} AND ${field} <= ${maxV})`;
      } else {
        const right = state.conditionalRule.compareTarget === 'working_days'
          ? 'scheduled_working_days'
          : (state.conditionalRule.compareValue ?? 1);
        conditionExpr = `${field} ${op} ${right}`;
        if (state.conditionalRule.compareTarget === 'working_days') {
          conditionExpr = `${field} ${op} ${right} AND ${right} > 0`;
        }
      }

      const trueVal = state.conditionalRule.trueAmount ?? 500;
      const falseVal = state.conditionalRule.falseAmount ?? 0;
      return applyRoundingWrapper(
        `IF(${conditionExpr}, ${trueVal}, ${falseVal})`,
        state.conditionalRule.roundingRule || 'none'
      );
    }

    case 'fixed_amount': {
      const amt = Number(state.fixedAmount?.amount) || 0;
      return applyRoundingWrapper(String(amt), state.fixedAmount?.roundingRule || 'none');
    }

    case 'step_by_step': {
      if (!state.stepByStep.terms || state.stepByStep.terms.length === 0) {
        return 'actual_basic + actual_da';
      }
      let expr = '';
      for (let i = 0; i < state.stepByStep.terms.length; i++) {
        const t = state.stepByStep.terms[i];
        const termText =
          t.type === 'function' && t.fnName
            ? t.fnName === 'ROUND'
              ? `ROUND(${t.value}, ${t.secondaryValue ?? '0'})`
              : `${t.fnName}(${t.value}, ${t.secondaryValue ?? '0'})`
            : t.value;
        if (i === 0) {
          expr = termText;
        } else {
          expr += ` ${t.operatorBefore || '+'} ${termText}`;
        }
      }
      return applyRoundingWrapper(expr, state.stepByStep.roundingRule || 'none');
    }

    default:
      return 'ROUND((earned_basic + earned_da) * (8.33 / 100), 0)';
  }
}

// ─────────────────────────────────────────────────────────
// Reverse Translation: Technical Expression -> Visual State
// ─────────────────────────────────────────────────────────

export function technicalToVisualExpression(
  expression: string,
  componentCode?: string
): VisualFormulaState {
  const clean = (expression || '').trim();
  const state = createInitialVisualState(componentCode);

  if (!clean) return state;

  // 1. Check for Bonus / Percentage Pattern
  // Matches: ROUND((earned_basic + earned_da) * (8.33 / 100), 0)
  // or ROUND(wage_base * (percentage_rate / 100), 0)
  const isPercentageLike =
    clean.includes('%') ||
    clean.includes('/ 100') ||
    clean.includes('0.0833') ||
    clean.includes('percentage_rate') ||
    clean.includes('wage_base');

  if (isPercentageLike || componentCode === 'statutory_bonus') {
    state.patternType = 'percentage_of_base';

    // Detect base components
    if (clean.includes('earned_basic') && clean.includes('earned_da')) {
      state.percentage.baseComponents = ['earned_basic', 'earned_da'];
    } else if (clean.includes('actual_basic') && clean.includes('actual_da')) {
      state.percentage.baseComponents = ['actual_basic', 'actual_da'];
    } else if (clean.includes('earned_basic')) {
      state.percentage.baseComponents = ['earned_basic'];
    }

    // Detect percentage rate
    const rateMatch = clean.match(/(\d+(\.\d+)?)\s*\/\s*100/) || clean.match(/0\.(\d{2,4})/);
    if (rateMatch) {
      if (clean.includes('0.0833')) {
        state.percentage.percentageRate = 8.33;
      } else {
        const val = parseFloat(rateMatch[1]);
        state.percentage.percentageRate = val > 1 ? val : Math.round(val * 10000) / 100;
      }
    } else {
      state.percentage.percentageRate = 8.33;
    }

    // Detect ceiling
    if (clean.includes('7000') || clean.includes('700000')) {
      state.percentage.wageCeilingPaise = 700000;
    } else if (clean.includes('21000') || clean.includes('2100000')) {
      state.percentage.wageCeilingPaise = 2100000;
    } else {
      state.percentage.wageCeilingPaise = null;
    }

    // Detect rounding
    if (clean.startsWith('CEIL')) state.percentage.roundingRule = 'up';
    else if (clean.startsWith('FLOOR')) state.percentage.roundingRule = 'down';
    else if (clean.startsWith('ROUND')) state.percentage.roundingRule = 'nearest';
    else state.percentage.roundingRule = 'none';

    return state;
  }

  // 2. Check for Incentive / Hourly Rate × Metric
  if (
    clean.includes('incentive_hours') ||
    clean.includes('ot_hours') ||
    clean.includes('incentive_rate') ||
    componentCode === 'incentive'
  ) {
    state.patternType = 'hourly_rate';
    state.rateMultiply.metricVariable = clean.includes('incentive_hours')
      ? 'incentive_hours'
      : clean.includes('payable_days')
      ? 'payable_days'
      : 'ot_hours';
    if (clean.includes('incentive_rate_per_hour')) {
      state.rateMultiply.rateType = 'variable';
      state.rateMultiply.rateVariable = 'incentive_rate_per_hour';
    } else if (clean.includes('incentive_rate')) {
      state.rateMultiply.rateType = 'variable';
      state.rateMultiply.rateVariable = 'incentive_rate';
    } else {
      const fixedMatch = clean.match(/\*\s*(\d+(\.\d+)?)/);
      if (fixedMatch) {
        state.rateMultiply.rateType = 'fixed';
        state.rateMultiply.fixedRateAmount = parseFloat(fixedMatch[1]);
      }
    }
    if (clean.startsWith('CEIL')) state.rateMultiply.roundingRule = 'up';
    else if (clean.startsWith('FLOOR')) state.rateMultiply.roundingRule = 'down';
    else if (clean.startsWith('ROUND') && clean.includes(', 2)')) state.rateMultiply.roundingRule = '2dp';
    else if (clean.startsWith('ROUND')) state.rateMultiply.roundingRule = 'nearest';
    else state.rateMultiply.roundingRule = 'none';
    return state;
  }

  // 3. Check for Slab-Based (nested IF) or Single Conditional / IF rule
  if (clean.startsWith('IF(') || clean.startsWith('ROUND(IF(')) {
    const ifMatches = Array.from(
      clean.matchAll(/IF\(\s*([a-z_]+)\s*(>=|<=|>|<|==)\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,/gi)
    );
    if (ifMatches.length >= 2) {
      state.patternType = 'slab_based';
      state.conditionalRule.slabs = ifMatches.map((m, i) => ({
        id: `slab_${i + 1}`,
        field: m[1].toLowerCase(),
        operator: m[2] as any,
        value: parseFloat(m[3]),
        resultAmount: parseFloat(m[4]),
      }));
      const elseMatch = clean.match(/,\s*(\d+(?:\.\d+)?)\s*\)+$/);
      state.conditionalRule.falseAmount = elseMatch ? parseFloat(elseMatch[1]) : 0;
      state.conditionalRule.roundingRule = 'none';
      return state;
    }

    state.patternType = 'conditional_rule';
    const trueMatch = clean.match(/,\s*(\d+(\.\d+)?)\s*,\s*(\d+(\.\d+)?)\)/);
    if (trueMatch) {
      state.conditionalRule.trueAmount = parseFloat(trueMatch[1]) || 500;
      state.conditionalRule.falseAmount = parseFloat(trueMatch[3]) || 0;
    }
    return state;
  }

  // 3.5 Check for Chained Division / Multi-Step Rate Formula (e.g. ROUND(basic_plus_da / scheduled_working_days / 8, 0))
  const unwrapOuter = (raw: string): { inner: string; rounding: RoundingMode } => {
    const t = raw.trim();
    if (/^CEIL\((.+)\)$/i.test(t)) return { inner: t.replace(/^CEIL\((.+)\)$/i, '$1').trim(), rounding: 'up' };
    if (/^FLOOR\((.+)\)$/i.test(t)) return { inner: t.replace(/^FLOOR\((.+)\)$/i, '$1').trim(), rounding: 'down' };
    if (/^ROUND\((.+),\s*2\s*\)$/i.test(t)) return { inner: t.replace(/^ROUND\((.+),\s*2\s*\)$/i, '$1').trim(), rounding: '2dp' };
    if (/^ROUND\((.+),\s*0\s*\)$/i.test(t)) return { inner: t.replace(/^ROUND\((.+),\s*0\s*\)$/i, '$1').trim(), rounding: 'nearest' };
    return { inner: t, rounding: 'none' };
  };

  const { inner: unwrappedInner, rounding: detectedRounding } = unwrapOuter(clean);
  const divParts = unwrappedInner.split('/').map((p) => p.trim()).filter(Boolean);
  if (divParts.length >= 3 && !unwrappedInner.includes('IF(') && !unwrappedInner.includes('payable_days')) {
    state.patternType = 'step_by_step';
    state.stepByStep = {
      terms: divParts.map((part, idx) => {
        const cleanedPart = part.replace(/^\((.+)\)$/, '$1').trim();
        const isNum = /^\d+(\.\d+)?$/.test(cleanedPart);
        return {
          id: `step_${idx + 1}`,
          type: isNum ? 'number' : 'variable',
          value: cleanedPart,
          ...(idx > 0 ? { operatorBefore: '/' as const } : {}),
        };
      }),
      roundingRule: detectedRounding,
    };
    return state;
  }

  // 4. Check for Daily Rate / Pro-Rata Attendance Formula (e.g. Actual Basic / Scheduled Working Days * Payable Days)
  if (
    clean.includes('scheduled_working_days') ||
    clean.includes('calendar_days') ||
    clean.includes('/ 30') ||
    (clean.includes('payable_days') && (clean.includes('/') || clean.includes('÷')))
  ) {
    state.patternType = 'daily_rate';
    if (clean.includes('actual_conveyance')) state.proRata.masterComponent = 'actual_conveyance';
    else if (clean.includes('actual_da')) state.proRata.masterComponent = 'actual_da';
    else if (clean.includes('actual_other_allowance')) state.proRata.masterComponent = 'actual_other_allowance';
    else if (clean.includes('actual_hra')) state.proRata.masterComponent = 'actual_hra';
    else if (clean.includes('actual_el_wages')) state.proRata.masterComponent = 'actual_el_wages';
    else if (clean.includes('total_actual')) state.proRata.masterComponent = 'total_actual';
    else if (clean.includes('basic_plus_da')) state.proRata.masterComponent = 'basic_plus_da';
    else state.proRata.masterComponent = 'actual_basic';

    state.proRata.multiplierMetric = clean.includes('payable_days') ? 'payable_days' : '1';
    state.proRata.divisorMetric = clean.includes('/ 30')
      ? '30'
      : clean.includes('scheduled_working_days')
      ? 'scheduled_working_days'
      : clean.includes('working_days')
      ? 'working_days'
      : 'calendar_days';

    if (clean.startsWith('CEIL')) state.proRata.roundingRule = 'up';
    else if (clean.startsWith('FLOOR')) state.proRata.roundingRule = 'down';
    else if (clean.startsWith('ROUND') && clean.includes(', 2)')) state.proRata.roundingRule = '2dp';
    else if (clean.startsWith('ROUND')) state.proRata.roundingRule = 'nearest';
    else state.proRata.roundingRule = 'none';

    return state;
  }

  // 5. Default to Component Math
  state.patternType = 'component_math';
  if (clean.includes('+') || clean.includes('-')) {
    const tokens = clean.split(/\s*([+-])\s*/);
    if (tokens.length >= 3) {
      state.componentMath.firstVariable = tokens[0].trim();
      const items: ComponentMathItem[] = [];
      for (let i = 1; i < tokens.length; i += 2) {
        const op = tokens[i] as '+' | '-';
        const v = tokens[i + 1]?.trim();
        if (v) items.push({ id: `item_${i}`, variable: v, operator: op });
      }
      state.componentMath.items = items;
    }
  }

  return state;
}

// ─────────────────────────────────────────────────────────
// Generate Human-Readable Plain English Explanation
// ─────────────────────────────────────────────────────────

export function getReadableEnglishFormula(
  state: VisualFormulaState,
  componentName: string = 'Component'
): {
  headline: string;
  mathExpression: string;
  details: string[];
} {
  switch (state.patternType) {
    case 'percentage_of_base': {
      const bases = state.percentage.baseComponents.map(getFriendlyLabel);
      const baseText = bases.length > 1 ? `(${bases.join(' + ')})` : (bases[0] || 'Wage Base');
      const rate = state.percentage.percentageRate || 8.33;

      const mathExpression = `${baseText} × ${rate}%`;
      const headline = `${componentName} = ${baseText} × ${rate}%`;

      const details: string[] = [];
      if (state.percentage.wageCeilingPaise && state.percentage.wageCeilingPaise > 0) {
        details.push(`Subject to a statutory wage ceiling cap of ₹${(state.percentage.wageCeilingPaise / 100).toLocaleString('en-IN')}`);
      } else {
        details.push('Calculated on actual earned wage base without statutory cap');
      }

      if (state.percentage.roundingRule === 'nearest') {
        details.push('Final result is rounded to the nearest whole rupee (₹1)');
      } else if (state.percentage.roundingRule === 'up') {
        details.push('Final result is rounded up to next whole rupee');
      } else if (state.percentage.roundingRule === 'down') {
        details.push('Final result is rounded down (truncated)');
      } else {
        details.push('Exact paise calculation without rounding');
      }

      return { headline, mathExpression, details };
    }

    case 'hourly_rate':
    case 'rate_multiply': {
      const metricLabel = getFriendlyLabel(state.rateMultiply.metricVariable);
      const rateLabel = state.rateMultiply.rateType === 'variable'
        ? getFriendlyLabel(state.rateMultiply.rateVariable)
        : `₹${state.rateMultiply.fixedRateAmount} per unit`;

      const mathExpression = `${metricLabel} × ${rateLabel}`;
      const headline = `${componentName} = ${mathExpression}`;

      return {
        headline,
        mathExpression,
        details: [
          `Multiplies ${metricLabel.toLowerCase()} by ${rateLabel}`,
          state.rateMultiply.roundingRule === 'nearest'
            ? 'Rounded to nearest whole rupee'
            : state.rateMultiply.roundingRule === '2dp'
            ? 'Rounded to 2 decimal places'
            : 'Exact calculation',
        ],
      };
    }

    case 'daily_rate':
    case 'pro_rata': {
      const masterLabel = getFriendlyLabel(state.proRata.masterComponent || 'actual_basic');
      const multLabel = state.proRata.multiplierMetric === '1'
        ? ''
        : ` × ${getFriendlyLabel(state.proRata.multiplierMetric || 'payable_days')}`;
      const divLabel = state.proRata.divisorMetric === '30'
        ? '30 Days'
        : getFriendlyLabel(state.proRata.divisorMetric || 'scheduled_working_days');

      const mathExpression = `${masterLabel} ÷ ${divLabel}${multLabel}`;
      const headline = `${componentName} = ${mathExpression}`;

      return {
        headline,
        mathExpression,
        details: [
          `Calculates daily rate from ${masterLabel} divided by ${divLabel}${multLabel ? `, multiplied by ${getFriendlyLabel(state.proRata.multiplierMetric)}` : ''}`,
          `Rounding: ${state.proRata.roundingRule}`,
        ],
      };
    }

    case 'slab_based': {
      const slabs = state.conditionalRule.slabs || [];
      const summaryParts = slabs.map((s) =>
        s.operator === 'between'
          ? `IF ${getFriendlyLabel(s.field)} between ${s.value} & ${s.maxValue ?? s.value} → ₹${s.resultAmount}`
          : `IF ${getFriendlyLabel(s.field)} ${s.operator} ${s.value} → ₹${s.resultAmount}`
      );
      const mathExpression = summaryParts.length > 0
        ? `${summaryParts.join(' ; ')} ; ELSE ₹${state.conditionalRule.falseAmount ?? 0}`
        : `₹${state.conditionalRule.falseAmount ?? 0}`;
      return {
        headline: `${componentName} = Slab-Based Rule (${slabs.length} tiers)`,
        mathExpression,
        details: ['Evaluates slabs in order from top to bottom'],
      };
    }

    case 'fixed_amount': {
      const amt = Number(state.fixedAmount?.amount) || 0;
      const mathExpression = `₹${amt.toLocaleString('en-IN')}`;
      return {
        headline: `${componentName} = Fixed ${mathExpression}`,
        mathExpression,
        details: ['Applies a fixed amount per employee'],
      };
    }

    case 'basic_calc':
    case 'component_math': {
      const firstLabel = getFriendlyLabel(state.componentMath.firstVariable);
      let exprText = firstLabel;
      for (const item of state.componentMath.items) {
        exprText += ` ${item.operator} ${getFriendlyLabel(item.variable)}`;
      }
      if (state.componentMath.multiplier && state.componentMath.multiplier !== 1) {
        exprText = `(${exprText}) × ${state.componentMath.multiplier}`;
      }

      const headline = `${componentName} = ${exprText}`;
      return {
        headline,
        mathExpression: exprText,
        details: ['Combines salary components using standard addition and subtraction'],
      };
    }

    case 'conditional_rule': {
      const fieldLabel = getFriendlyLabel(state.conditionalRule.conditionField);
      const targetLabel = state.conditionalRule.compareTarget === 'working_days'
        ? getFriendlyLabel('working_days')
        : `${state.conditionalRule.compareValue} days`;

      const opSymbol = state.conditionalRule.conditionOperator === '>=' ? '≥' : state.conditionalRule.conditionOperator;
      const trueAmount = `₹${state.conditionalRule.trueAmount.toLocaleString('en-IN')}`;
      const falseAmount = `₹${state.conditionalRule.falseAmount.toLocaleString('en-IN')}`;

      const mathExpression = `IF ${fieldLabel} ${opSymbol} ${targetLabel} → ${trueAmount}, else ${falseAmount}`;
      const headline = `${componentName} = If ${fieldLabel} ${opSymbol} ${targetLabel}, then ${trueAmount}, otherwise ${falseAmount}`;

      return {
        headline,
        mathExpression,
        details: [
          `Awards ${trueAmount} when ${fieldLabel} meets or exceeds ${targetLabel}`,
          `Awards ${falseAmount} if the attendance milestone is not reached`,
        ],
      };
    }

    case 'step_by_step':
    default: {
      const terms = state.stepByStep.terms || [];
      const parts = terms.map((t, idx) => {
        let lbl = t.type === 'variable' ? getFriendlyLabel(t.value) : t.value;
        if (idx === 0 && terms.length >= 3 && t.value === 'basic_plus_da') {
          lbl = `(${lbl})`;
        }
        if (t.type === 'number' && t.value === '8' && t.operatorBefore === '/' && terms.some((x) => x.value === 'scheduled_working_days')) {
          lbl = '8 Hours';
        }
        const opSym =
          t.operatorBefore === '*'
            ? '×'
            : t.operatorBefore === '/'
            ? '÷'
            : t.operatorBefore || '+';
        const op = idx > 0 ? `${opSym} ` : '';
        return `${op}${lbl}`;
      });
      const mathExpression = parts.join(' ');
      return {
        headline: `${componentName} = ${mathExpression}`,
        mathExpression,
        details: ['Chained calculation using custom sequential components and operations'],
      };
    }
  }
}

// ─────────────────────────────────────────────────────────
// Understandable Eligibility Condition Text
// ─────────────────────────────────────────────────────────

export function getUnderstandableEligibilityText(
  rule: VisualFormulaState['eligibilityRule'],
  minDays: number = 1
): string {
  switch (rule) {
    case 'at_least_1_day':
      return 'Employee must have at least 1 payable day in the period.';
    case 'full_attendance':
      return 'Employee must have 100% full attendance (Payable Days = Eligible Working Days).';
    case 'min_days':
      return `Employee must have at least ${minDays} payable days in the period.`;
    case 'none':
    default:
      return 'Applicable to all active employees regardless of attendance days.';
  }
}

// ─────────────────────────────────────────────────────────
// Real-Time Sample Preview Calculation
// ─────────────────────────────────────────────────────────

export interface LiveCalculationPreview {
  inputs: Array<{ label: string; value: string }>;
  subtotalLabel?: string;
  subtotalValue?: string;
  rateLabel?: string;
  rateValue?: string;
  calculatedRaw: number;
  expectedFinal: number;
  expectedFormatted: string;
  explanationNote: string;
}

export function generateLivePreviewCalculation(
  state: VisualFormulaState,
  sampleValues: Record<string, number> = DEFAULT_SAMPLE_TEST_VALUES
): LiveCalculationPreview {
  switch (state.patternType) {
    case 'percentage_of_base': {
      const bases = state.percentage.baseComponents.length > 0
        ? state.percentage.baseComponents
        : ['earned_basic', 'earned_da'];

      const inputs = bases.map((b) => ({
        label: getFriendlyLabel(b),
        value: `₹ ${(sampleValues[b] ?? DEFAULT_SAMPLE_TEST_VALUES[b] ?? 10000).toLocaleString('en-IN')}`,
      }));

      const baseSum = bases.reduce(
        (acc, b) => acc + (sampleValues[b] ?? DEFAULT_SAMPLE_TEST_VALUES[b] ?? 10000),
        0
      );

      let effectiveBase = baseSum;
      let ceilingNote = '';
      if (state.percentage.wageCeilingPaise && state.percentage.wageCeilingPaise > 0) {
        const ceiling = state.percentage.wageCeilingPaise / 100;
        if (baseSum > ceiling) {
          effectiveBase = ceiling;
          ceilingNote = ` (Capped at ₹${ceiling.toLocaleString('en-IN')})`;
        }
      }

      const rate = state.percentage.percentageRate || 8.33;
      inputs.push({
        label: 'Bonus Rate',
        value: `${rate}%`,
      });

      const rawAmount = effectiveBase * (rate / 100);
      let expectedFinal = rawAmount;
      if (state.percentage.roundingRule === 'nearest') expectedFinal = Math.round(rawAmount);
      else if (state.percentage.roundingRule === 'up') expectedFinal = Math.ceil(rawAmount);
      else if (state.percentage.roundingRule === 'down') expectedFinal = Math.floor(rawAmount);

      return {
        inputs,
        subtotalLabel: 'Eligible Wage Base',
        subtotalValue: `₹ ${baseSum.toLocaleString('en-IN')}${ceilingNote}`,
        rateLabel: 'Bonus Percentage',
        rateValue: `${rate}%`,
        calculatedRaw: rawAmount,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', {
          minimumFractionDigits: 0,
          maximumFractionDigits: 0,
        })}`,
        explanationNote: `Expected Bonus: ₹${expectedFinal.toLocaleString('en-IN')} after ${state.percentage.roundingRule} rounding`,
      };
    }

    case 'hourly_rate':
    case 'rate_multiply': {
      const metric = state.rateMultiply.metricVariable || 'incentive_hours';
      const metricVal = sampleValues[metric] ?? DEFAULT_SAMPLE_TEST_VALUES[metric] ?? 44;
      const metricUnit = metric.includes('hours') ? 'hrs' : 'days';

      const rateVal = state.rateMultiply.rateType === 'variable'
        ? (sampleValues[state.rateMultiply.rateVariable] ?? DEFAULT_SAMPLE_TEST_VALUES[state.rateMultiply.rateVariable] ?? 100)
        : (state.rateMultiply.fixedRateAmount || 100);

      const inputs = [
        { label: getFriendlyLabel(metric), value: `${metricVal} ${metricUnit}` },
        { label: getFriendlyLabel(state.rateMultiply.rateVariable || 'incentive_rate_per_hour'), value: `₹ ${rateVal}/hr` },
      ];

      const rawAmount = metricVal * rateVal;
      const expectedFinal = applyNumericRounding(rawAmount, state.rateMultiply.roundingRule);

      return {
        inputs,
        calculatedRaw: rawAmount,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        explanationNote: `Expected: ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }

    case 'daily_rate':
    case 'pro_rata': {
      const masterKey = state.proRata.masterComponent || 'actual_basic';
      const multKey = state.proRata.multiplierMetric || 'payable_days';
      const divKey = state.proRata.divisorMetric || 'scheduled_working_days';

      const masterVal = sampleValues[masterKey] ?? DEFAULT_SAMPLE_TEST_VALUES[masterKey] ?? 15000;
      const multVal = multKey === '1' ? 1 : (sampleValues[multKey] ?? DEFAULT_SAMPLE_TEST_VALUES[multKey] ?? 26);
      const divVal = divKey === '30' ? 30 : (sampleValues[divKey] ?? DEFAULT_SAMPLE_TEST_VALUES[divKey] ?? 26);

      const raw = divVal > 0 ? (masterVal / divVal) * multVal : 0;
      const expectedFinal = applyNumericRounding(raw, state.proRata.roundingRule);

      const inputs = [
        { label: getFriendlyLabel(masterKey), value: `₹ ${masterVal.toLocaleString('en-IN')}` },
        { label: divKey === '30' ? 'Divisor' : getFriendlyLabel(divKey), value: `${divVal} days` },
      ];
      if (multKey !== '1') {
        inputs.push({ label: getFriendlyLabel(multKey), value: `${multVal} days` });
      }

      return {
        inputs,
        subtotalLabel: 'Unrounded Calculation',
        subtotalValue: `₹ ${raw.toFixed(2)}`,
        calculatedRaw: raw,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        explanationNote: `${getFriendlyLabel(masterKey)} (₹${masterVal.toLocaleString('en-IN')}) ÷ ${divVal}${multKey !== '1' ? ` × ${multVal}` : ''} = ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }

    case 'basic_calc':
    case 'component_math': {
      const first = state.componentMath.firstVariable || 'actual_basic';
      const firstVal = sampleValues[first] ?? DEFAULT_SAMPLE_TEST_VALUES[first] ?? 15000;
      const inputs = [{ label: getFriendlyLabel(first), value: `₹ ${firstVal.toLocaleString('en-IN')}` }];

      let running = firstVal;
      for (const item of state.componentMath.items) {
        const val = sampleValues[item.variable] ?? DEFAULT_SAMPLE_TEST_VALUES[item.variable] ?? 3000;
        inputs.push({
          label: `${item.operator} ${getFriendlyLabel(item.variable)}`,
          value: `₹ ${val.toLocaleString('en-IN')}`,
        });
        running = item.operator === '+' ? running + val : running - val;
      }

      if (state.componentMath.multiplier && state.componentMath.multiplier !== 1) {
        running = running * state.componentMath.multiplier;
      }

      const expectedFinal = Math.round(running);
      return {
        inputs,
        calculatedRaw: running,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        explanationNote: `Expected Total: ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }

    case 'conditional_rule': {
      const field = state.conditionalRule.conditionField || 'payable_days';
      const fieldVal = sampleValues[field] ?? DEFAULT_SAMPLE_TEST_VALUES[field] ?? 26;
      const targetVal = state.conditionalRule.compareTarget === 'working_days'
        ? (sampleValues.working_days ?? DEFAULT_SAMPLE_TEST_VALUES.working_days ?? 26)
        : (state.conditionalRule.compareValue ?? 1);

      const passes = fieldVal >= targetVal;
      const expectedFinal = passes ? state.conditionalRule.trueAmount : state.conditionalRule.falseAmount;

      return {
        inputs: [
          { label: getFriendlyLabel(field), value: `${fieldVal} days` },
          { label: 'Required Working Days', value: `${targetVal} days` },
          { label: 'Milestone Met', value: passes ? 'Yes (Full Attendance)' : 'No' },
        ],
        calculatedRaw: expectedFinal,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        explanationNote: passes
          ? `Expected Award: Full ₹${expectedFinal.toLocaleString('en-IN')}`
          : `Expected Award: ₹0 (Milestone not reached)`,
      };
    }

    case 'slab_based': {
      const slabs = state.conditionalRule.slabs || [];
      const fieldVal = sampleValues[slabs[0]?.field || 'payable_days'] ?? 26;
      let matchedAmount = state.conditionalRule.falseAmount ?? 0;
      for (const s of slabs) {
        const v = sampleValues[s.field] ?? fieldVal;
        const hit =
          s.operator === 'between'
            ? v >= s.value && v <= (s.maxValue ?? s.value)
            : s.operator === '>='
            ? v >= s.value
            : s.operator === '<='
            ? v <= s.value
            : s.operator === '>'
            ? v > s.value
            : s.operator === '<'
            ? v < s.value
            : v === s.value;
        if (hit) {
          matchedAmount = s.resultAmount;
          break;
        }
      }
      const expectedFinal = applyNumericRounding(matchedAmount, state.conditionalRule.roundingRule);
      return {
        inputs: [{ label: getFriendlyLabel(slabs[0]?.field || 'payable_days'), value: `${fieldVal}` }],
        calculatedRaw: matchedAmount,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        explanationNote: `Matched slab result: ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }

    case 'fixed_amount': {
      const amt = Number(state.fixedAmount?.amount) || 0;
      const expectedFinal = applyNumericRounding(amt, state.fixedAmount?.roundingRule || 'none');
      return {
        inputs: [{ label: 'Fixed Amount', value: `₹ ${amt.toLocaleString('en-IN')}` }],
        calculatedRaw: amt,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        explanationNote: `Fixed amount: ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }

    case 'step_by_step':
    default: {
      const technicalExpr = visualToTechnicalExpression(state);
      const testRes = testFormula(technicalExpr, sampleValues);
      const expectedFinal = testRes.success ? (testRes.result || 0) : 0;

      // Also compute unrounded raw value for transparent explanation
      const unroundedExpr = technicalExpr
        .replace(/^CEIL\((.+)\)$/i, '$1')
        .replace(/^FLOOR\((.+)\)$/i, '$1')
        .replace(/^ROUND\((.+),\s*\d+\s*\)$/i, '$1');
      const rawRes = testFormula(unroundedExpr, sampleValues);
      const calculatedRaw = rawRes.success && typeof rawRes.result === 'number' ? rawRes.result : expectedFinal;

      const dynamicInputs: Array<{ label: string; value: string }> = [];
      for (const t of state.stepByStep.terms || []) {
        if (t.type === 'variable') {
          const val = sampleValues[t.value] ?? DEFAULT_SAMPLE_TEST_VALUES[t.value] ?? 0;
          const isCount = t.value.includes('days') || t.value.includes('hours');
          dynamicInputs.push({
            label: getFriendlyLabel(t.value),
            value: isCount ? `${val}` : `₹ ${val.toLocaleString('en-IN')}`,
          });
        } else if (t.type === 'number' && t.value === '8' && t.operatorBefore === '/') {
          dynamicInputs.push({ label: 'Shift Hours / Day', value: '8 hrs' });
        }
      }

      const rawFormatted = calculatedRaw.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

      return {
        inputs:
          dynamicInputs.length > 0
            ? dynamicInputs
            : [
                { label: getFriendlyLabel('earned_basic'), value: `₹ ${(sampleValues.earned_basic || 13000).toLocaleString('en-IN')}` },
                { label: getFriendlyLabel('earned_da'), value: `₹ ${(sampleValues.earned_da || 2600).toLocaleString('en-IN')}` },
              ],
        calculatedRaw,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', {
          minimumFractionDigits: state.stepByStep.roundingRule === 'nearest' || state.stepByStep.roundingRule === 'up' || state.stepByStep.roundingRule === 'down' ? 0 : 2,
          maximumFractionDigits: 2,
        })}`,
        explanationNote:
          calculatedRaw !== expectedFinal
            ? `Unrounded: ₹${rawFormatted} → Rounded (${state.stepByStep.roundingRule}): ₹${expectedFinal.toLocaleString('en-IN')}`
            : `Evaluated output: ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }
  }
}

export function getComponentFormulaSummary(cmp: {
  code: string;
  inputMethod?: string;
  formulaText?: string;
  policyStatus?: string;
}): { calculationTypeLabel: string; activeRuleText: string } {
  const code = (cmp.code || '').toLowerCase();
  const expr = (cmp.formulaText || '').trim();

  if (!expr) {
    if (code === 'conveyance') {
      return {
        calculationTypeLabel: 'Daily Rate',
        activeRuleText: 'Actual Conveyance ÷ 30 × Payable Days (Nearest ₹)',
      };
    }
    if (code === 'hra') {
      return {
        calculationTypeLabel: 'Monthly Input',
        activeRuleText: 'Entered in Tab D (Monthly Earnings Inputs)',
      };
    }
    return {
      calculationTypeLabel:
        cmp.inputMethod === 'attendance'
          ? 'Attendance Based'
          : cmp.inputMethod === 'fixed_master'
          ? 'Fixed Master'
          : 'Monthly Input',
      activeRuleText:
        cmp.inputMethod === 'attendance'
          ? 'Attendance Based'
          : cmp.inputMethod === 'fixed_master'
          ? 'Fixed Salary Master (Actual)'
          : 'Monthly Earned Input (Tab D)',
    };
  }

  const parsed = technicalToVisualExpression(expr, code);
  const readable = getReadableEnglishFormula(parsed, cmp.code);

  const typeLabelMap: Record<VisualFormulaType, string> = {
    daily_rate: 'Daily Rate',
    pro_rata: 'Daily Rate',
    hourly_rate: 'Hourly Rate',
    rate_multiply: 'Hourly Rate',
    percentage_of_base: 'Percentage',
    slab_based: 'Slab-Based',
    conditional_rule: 'Conditional',
    basic_calc: 'Basic Calculation',
    component_math: 'Basic Calculation',
    fixed_amount: 'Fixed Amount',
    step_by_step: 'Custom Formula',
  };

  if (code === 'attendance_bonus' && expr.includes('IF(')) {
    return {
      calculationTypeLabel: 'Conditional / Slab',
      activeRuleText: cmp.policyStatus === 'company_custom' ? 'Company-specific attendance slab rule' : 'Global attendance slab rule',
    };
  }
  if (code === 'statutory_bonus') {
    return {
      calculationTypeLabel: 'Percentage',
      activeRuleText: readable.mathExpression || 'Wage Base × 8.33%',
    };
  }
  if (code === 'incentive_rate_per_hour') {
    return {
      calculationTypeLabel: 'Hourly Rate',
      activeRuleText: readable.mathExpression || '(Basic + DA) ÷ Scheduled Working Days ÷ 8 Hours',
    };
  }

  return {
    calculationTypeLabel: typeLabelMap[parsed.patternType] || 'Custom Formula',
    activeRuleText: readable.mathExpression || expr,
  };
}

export type SimpleMethodKey =
  | 'daily_rate'
  | 'hourly_rate'
  | 'percentage_of_base'
  | 'fixed_amount'
  | 'slab_based'
  | 'conditional_rule'
  | 'step_by_step';

export interface ComponentGuidanceTemplate {
  code: string;
  title: string;
  plainEnglishSummary: string;
  recommendedExpression: string;
  recommendedMethod: SimpleMethodKey;
  roundingRule: RoundingMode;
}

export const COMPONENT_GUIDANCE_TEMPLATES: Record<string, ComponentGuidanceTemplate> = {
  basic: {
    code: 'basic',
    title: 'Earned Basic (Daily Pro-Rata)',
    plainEnglishSummary: 'Actual Basic ÷ Scheduled Working Days × Payable Days',
    recommendedExpression: 'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)',
    recommendedMethod: 'daily_rate',
    roundingRule: 'nearest',
  },
  da: {
    code: 'da',
    title: 'Earned DA (Daily Pro-Rata)',
    plainEnglishSummary: 'Actual DA ÷ Scheduled Working Days × Payable Days',
    recommendedExpression: 'ROUND((actual_da / scheduled_working_days) * payable_days, 0)',
    recommendedMethod: 'daily_rate',
    roundingRule: 'nearest',
  },
  hra: {
    code: 'hra',
    title: 'Earned HRA (Daily Pro-Rata)',
    plainEnglishSummary: 'Actual HRA ÷ Scheduled Working Days × Payable Days',
    recommendedExpression: 'ROUND((actual_hra / scheduled_working_days) * payable_days, 0)',
    recommendedMethod: 'daily_rate',
    roundingRule: 'nearest',
  },
  other_allowance: {
    code: 'other_allowance',
    title: 'Other Allowance (Daily Pro-Rata)',
    plainEnglishSummary: 'Actual Other Allowance ÷ Scheduled Working Days × Payable Days',
    recommendedExpression: 'ROUND((actual_other_allowance / scheduled_working_days) * payable_days, 0)',
    recommendedMethod: 'daily_rate',
    roundingRule: 'nearest',
  },
  el_wages: {
    code: 'el_wages',
    title: 'Earned EL Wages (Daily Pro-Rata)',
    plainEnglishSummary: 'Actual EL Wages ÷ Scheduled Working Days × Payable Days',
    recommendedExpression: 'ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)',
    recommendedMethod: 'daily_rate',
    roundingRule: 'nearest',
  },
  conveyance: {
    code: 'conveyance',
    title: 'Earned Conveyance (30-Day Divisor)',
    plainEnglishSummary: 'Actual Conveyance ÷ 30 × Payable Days',
    recommendedExpression: 'ROUND((actual_conveyance / 30) * payable_days, 0)',
    recommendedMethod: 'daily_rate',
    roundingRule: 'nearest',
  },
  attendance_bonus: {
    code: 'attendance_bonus',
    title: 'Attendance Bonus (Day Slabs)',
    plainEnglishSummary: '27+ Payable Days = ₹750; 26 Days = ₹500; Below 26 = ₹0',
    recommendedExpression: 'IF(payable_days >= 27, 750, IF(payable_days == 26, 500, 0))',
    recommendedMethod: 'slab_based',
    roundingRule: 'nearest',
  },
  incentive: {
    code: 'incentive',
    title: 'Incentive Earnings (Hourly Rate)',
    plainEnglishSummary: 'Total Incentive Hours × Incentive Rate Per Hour',
    recommendedExpression: 'ROUND(incentive_rate_per_hour * incentive_hours, 0)',
    recommendedMethod: 'hourly_rate',
    roundingRule: 'nearest',
  },
  statutory_bonus: {
    code: 'statutory_bonus',
    title: 'Statutory Bonus (8.33%)',
    plainEnglishSummary: 'Eligible Wage Base (Earned Basic + DA) × 8.33%',
    recommendedExpression: 'ROUND(wage_base * (percentage_rate / 100), 0)',
    recommendedMethod: 'percentage_of_base',
    roundingRule: 'nearest',
  },
  rate_per_day: {
    code: 'rate_per_day',
    title: 'Rate Per Day',
    plainEnglishSummary: 'Total Actual Salary ÷ Scheduled Working Days',
    recommendedExpression: 'ROUND(total_actual / scheduled_working_days, 0)',
    recommendedMethod: 'daily_rate',
    roundingRule: 'nearest',
  },
  incentive_rate_per_hour: {
    code: 'incentive_rate_per_hour',
    title: 'Incentive Rate Per Hour',
    plainEnglishSummary: '(Actual Basic + DA) ÷ Scheduled Working Days ÷ 8 Hours',
    recommendedExpression: 'ROUND(basic_plus_da / scheduled_working_days / 8, 0)',
    recommendedMethod: 'hourly_rate',
    roundingRule: 'nearest',
  },
};

export function getAllowedCalculationMethodsForComponent(componentCode: string): SimpleMethodKey[] {
  const code = (componentCode || '').toLowerCase();
  switch (code) {
    case 'basic':
    case 'da':
    case 'hra':
    case 'other_allowance':
    case 'el_wages':
    case 'conveyance':
      return ['daily_rate', 'percentage_of_base', 'fixed_amount', 'conditional_rule', 'step_by_step'];
    case 'attendance_bonus':
      return ['slab_based', 'conditional_rule', 'fixed_amount', 'step_by_step'];
    case 'incentive':
      return ['hourly_rate', 'fixed_amount', 'conditional_rule', 'step_by_step'];
    case 'statutory_bonus':
      return ['percentage_of_base', 'fixed_amount', 'conditional_rule', 'step_by_step'];
    case 'rate_per_day':
      return ['daily_rate', 'fixed_amount', 'step_by_step'];
    case 'incentive_rate_per_hour':
      return ['hourly_rate', 'daily_rate', 'fixed_amount', 'step_by_step'];
    default:
      return ['daily_rate', 'hourly_rate', 'percentage_of_base', 'fixed_amount', 'slab_based', 'conditional_rule', 'step_by_step'];
  }
}

export function detectSlabWarnings(slabs: SlabRow[]): string[] {
  const warnings: string[] = [];
  if (!slabs || slabs.length === 0) {
    warnings.push('Add at least one attendance slab rule.');
    return warnings;
  }

  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i];
    if (s.value < 0) {
      warnings.push(`Slab #${i + 1}: Days threshold (${s.value}) cannot be negative.`);
    }
    if (s.resultAmount < 0) {
      warnings.push(`Slab #${i + 1}: Bonus amount (₹${s.resultAmount}) cannot be negative.`);
    }
    if (s.operator === 'between' && (s.maxValue ?? s.value) < s.value) {
      warnings.push(`Slab #${i + 1}: Maximum days (${s.maxValue}) cannot be less than minimum days (${s.value}).`);
    }
  }

  // Check duplicate thresholds or overlaps on identical field
  const betweenSlabs = slabs
    .map((s, idx) => ({
      idx: idx + 1,
      field: s.field,
      min: s.value,
      max: s.operator === 'between' ? (s.maxValue ?? s.value) : s.operator === '==' ? s.value : s.operator === '>=' ? 31 : s.value,
      op: s.operator,
    }))
    .filter((s) => s.op === 'between' || s.op === '==');

  for (let i = 0; i < betweenSlabs.length; i++) {
    for (let j = i + 1; j < betweenSlabs.length; j++) {
      const a = betweenSlabs[i];
      const b = betweenSlabs[j];
      if (a.field !== b.field) continue;
      if (Math.max(a.min, b.min) <= Math.min(a.max, b.max)) {
        warnings.push(
          `Overlap detected between Slab #${a.idx} (${a.min}–${a.max}) and Slab #${b.idx} (${b.min}–${b.max}).`
        );
      }
      if (a.max + 1 < b.min) {
        warnings.push(
          `Gap detected between Slab #${a.idx} (ends at ${a.max}) and Slab #${b.idx} (starts at ${b.min}).`
        );
      }
    }
  }

  return warnings;
}
