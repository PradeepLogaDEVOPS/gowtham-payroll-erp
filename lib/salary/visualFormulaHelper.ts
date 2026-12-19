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

import { APPROVED_VARIABLES, testFormula } from './formulaEngine';

export type VisualFormulaType =
  | 'percentage_of_base'    // e.g. Statutory Bonus: (Earned Basic + Earned DA) × 8.33%
  | 'rate_multiply'         // e.g. Incentive: OT Hours × Incentive Rate
  | 'component_math'        // e.g. Earned Basic + Earned DA
  | 'conditional_rule'      // e.g. Attendance Bonus: IF Payable Days >= Working Days, 500, 0
  | 'step_by_step'          // Flexible chained steps: Component + Component - ...
  | 'pro_rata';             // Pro-rata by attendance: e.g. Actual Basic × Payable Days / Calendar Days

export interface ProRataConfig {
  masterComponent: string;      // e.g. 'actual_basic', 'actual_da', 'actual_other_allowance'
  multiplierMetric: string;     // e.g. 'payable_days'
  divisorMetric: string;        // e.g. 'calendar_days' or 'working_days'
  roundingRule: 'nearest' | 'up' | 'down' | 'none';
}

export interface PercentageConfig {
  baseComponents: string[]; // e.g. ['earned_basic', 'earned_da']
  percentageRate: number;   // e.g. 8.33
  wageCeilingPaise: number | null; // e.g. 700000 (₹7,000) or null
  roundingRule: 'nearest' | 'up' | 'down' | 'none';
}

export interface RateMultiplyConfig {
  metricVariable: string;   // e.g. 'ot_hours', 'payable_days'
  rateType: 'variable' | 'fixed';
  rateVariable: string;     // e.g. 'incentive_rate'
  fixedRateAmount: number;  // e.g. 100
  roundingRule: 'nearest' | 'up' | 'down' | 'none';
}

export interface ComponentMathItem {
  id: string;
  variable: string;
  operator: '+' | '-';
}

export interface ComponentMathConfig {
  firstVariable: string;
  items: ComponentMathItem[];
  multiplier: number; // e.g. 1 or percentage multiplier
  roundingRule: 'nearest' | 'up' | 'down' | 'none';
}

export interface ConditionalRuleConfig {
  conditionField: string;    // e.g. 'payable_days'
  conditionOperator: '>=' | '==' | '>' | '<=';
  compareTarget: 'working_days' | 'fixed_value';
  compareValue: number;      // e.g. 26 or 1
  trueAmount: number;        // e.g. 500
  falseAmount: number;       // e.g. 0
  roundingRule: 'nearest' | 'up' | 'down' | 'none';
}

export interface StepItem {
  id: string;
  type: 'variable' | 'number';
  value: string;
  operatorBefore?: '+' | '-' | '*' | '/';
}

export interface StepByStepConfig {
  terms: StepItem[];
  roundingRule: 'nearest' | 'up' | 'down' | 'none';
}

export interface VisualFormulaState {
  patternType: VisualFormulaType;
  percentage: PercentageConfig;
  rateMultiply: RateMultiplyConfig;
  componentMath: ComponentMathConfig;
  conditionalRule: ConditionalRuleConfig;
  stepByStep: StepByStepConfig;
  proRata: ProRataConfig;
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

export function createInitialVisualState(componentCode?: string): VisualFormulaState {
  const isBonus = componentCode === 'statutory_bonus';
  const isIncentive = componentCode === 'incentive';
  const isAttendanceBonus = componentCode === 'attendance_bonus';
  const isProRataComponent =
    componentCode === 'basic' ||
    componentCode === 'da' ||
    componentCode === 'other_allowance' ||
    componentCode === 'hra' ||
    componentCode === 'el_wages';

  let patternType: VisualFormulaType = 'percentage_of_base';
  if (isIncentive) patternType = 'rate_multiply';
  else if (isAttendanceBonus) patternType = 'conditional_rule';
  else if (isProRataComponent) patternType = 'pro_rata';
  else if (!isBonus) patternType = 'component_math';

  let defaultMaster = 'actual_basic';
  if (componentCode === 'da') defaultMaster = 'actual_da';
  else if (componentCode === 'other_allowance') defaultMaster = 'actual_other_allowance';
  else if (componentCode === 'hra') defaultMaster = 'actual_hra';
  else if (componentCode === 'el_wages') defaultMaster = 'actual_el_wages';

  return {
    patternType,
    percentage: {
      baseComponents: ['earned_basic', 'earned_da'],
      percentageRate: 8.33,
      wageCeilingPaise: null,
      roundingRule: 'nearest',
    },
    rateMultiply: {
      metricVariable: 'ot_hours',
      rateType: 'variable',
      rateVariable: 'incentive_rate',
      fixedRateAmount: 100,
      roundingRule: 'nearest',
    },
    proRata: {
      masterComponent: defaultMaster,
      multiplierMetric: 'payable_days',
      divisorMetric: 'calendar_days',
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
      compareTarget: 'working_days',
      compareValue: 1,
      trueAmount: 500,
      falseAmount: 0,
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

      switch (state.percentage.roundingRule) {
        case 'up':
          return `CEIL(${inner})`;
        case 'down':
          return `FLOOR(${inner})`;
        case 'none':
          return inner;
        case 'nearest':
        default:
          return `ROUND(${inner}, 0)`;
      }
    }

    case 'rate_multiply': {
      const metric = state.rateMultiply.metricVariable || 'ot_hours';
      const rate = state.rateMultiply.rateType === 'variable'
        ? (state.rateMultiply.rateVariable || 'incentive_rate')
        : (state.rateMultiply.fixedRateAmount || 100);

      const inner = `${metric} * ${rate}`;
      switch (state.rateMultiply.roundingRule) {
        case 'up':
          return `CEIL(${inner})`;
        case 'down':
          return `FLOOR(${inner})`;
        case 'nearest':
          return `ROUND(${inner}, 0)`;
        case 'none':
        default:
          return inner;
      }
    }

    case 'pro_rata': {
      const master = state.proRata.masterComponent || 'actual_basic';
      const mult = state.proRata.multiplierMetric || 'payable_days';
      const div = state.proRata.divisorMetric || 'calendar_days';
      const inner = `${master} * ${mult} / ${div}`;
      switch (state.proRata.roundingRule) {
        case 'up':
          return `CEIL(${inner})`;
        case 'down':
          return `FLOOR(${inner})`;
        case 'none':
          return inner;
        case 'nearest':
        default:
          return `ROUND(${inner}, 0)`;
      }
    }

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
      if (state.componentMath.roundingRule && state.componentMath.roundingRule !== 'none') {
        if (state.componentMath.roundingRule === 'up') return `CEIL(${expr})`;
        if (state.componentMath.roundingRule === 'down') return `FLOOR(${expr})`;
        return `ROUND(${expr}, 0)`;
      }
      return expr;
    }

    case 'conditional_rule': {
      const field = state.conditionalRule.conditionField || 'payable_days';
      const op = state.conditionalRule.conditionOperator || '>=';
      const right = state.conditionalRule.compareTarget === 'working_days'
        ? 'working_days'
        : (state.conditionalRule.compareValue ?? 1);

      let conditionExpr = `${field} ${op} ${right}`;
      if (state.conditionalRule.compareTarget === 'working_days') {
        conditionExpr = `${field} ${op} ${right} AND ${right} > 0`;
      }

      const trueVal = state.conditionalRule.trueAmount ?? 500;
      const falseVal = state.conditionalRule.falseAmount ?? 0;
      return `IF(${conditionExpr}, ${trueVal}, ${falseVal})`;
    }

    case 'step_by_step': {
      if (!state.stepByStep.terms || state.stepByStep.terms.length === 0) {
        return 'actual_basic + actual_da';
      }
      let expr = '';
      for (let i = 0; i < state.stepByStep.terms.length; i++) {
        const t = state.stepByStep.terms[i];
        if (i === 0) {
          expr = t.value;
        } else {
          expr += ` ${t.operatorBefore || '+'} ${t.value}`;
        }
      }
      if (state.stepByStep.roundingRule && state.stepByStep.roundingRule !== 'none') {
        if (state.stepByStep.roundingRule === 'up') return `CEIL(${expr})`;
        if (state.stepByStep.roundingRule === 'down') return `FLOOR(${expr})`;
        return `ROUND(${expr}, 0)`;
      }
      return expr;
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

  // 2. Check for Incentive / Rate × Metric
  if (
    clean.includes('ot_hours') ||
    clean.includes('incentive_rate') ||
    componentCode === 'incentive'
  ) {
    state.patternType = 'rate_multiply';
    state.rateMultiply.metricVariable = clean.includes('payable_days') ? 'payable_days' : 'ot_hours';
    if (clean.includes('incentive_rate')) {
      state.rateMultiply.rateType = 'variable';
      state.rateMultiply.rateVariable = 'incentive_rate';
    } else {
      const fixedMatch = clean.match(/\*\s*(\d+(\.\d+)?)/);
      if (fixedMatch) {
        state.rateMultiply.rateType = 'fixed';
        state.rateMultiply.fixedRateAmount = parseFloat(fixedMatch[1]);
      }
    }
    return state;
  }

  // 3. Check for Conditional / IF rule
  if (clean.startsWith('IF(') || clean.includes('working_days')) {
    state.patternType = 'conditional_rule';
    const trueMatch = clean.match(/,\s*(\d+(\.\d+)?)\s*,\s*(\d+(\.\d+)?)\)/);
    if (trueMatch) {
      state.conditionalRule.trueAmount = parseFloat(trueMatch[1]) || 500;
      state.conditionalRule.falseAmount = parseFloat(trueMatch[3]) || 0;
    }
    return state;
  }

  // 4. Check for Pro-Rata Attendance Formula (e.g. Actual Basic * Payable Days / Calendar Days)
  if (
    clean.includes('calendar_days') ||
    (clean.includes('payable_days') && (clean.includes('/') || clean.includes('÷')))
  ) {
    state.patternType = 'pro_rata';
    if (clean.includes('actual_da')) state.proRata.masterComponent = 'actual_da';
    else if (clean.includes('actual_other_allowance')) state.proRata.masterComponent = 'actual_other_allowance';
    else if (clean.includes('actual_hra')) state.proRata.masterComponent = 'actual_hra';
    else if (clean.includes('actual_el_wages')) state.proRata.masterComponent = 'actual_el_wages';
    else state.proRata.masterComponent = 'actual_basic';

    state.proRata.multiplierMetric = 'payable_days';
    state.proRata.divisorMetric = clean.includes('working_days') ? 'working_days' : 'calendar_days';

    if (clean.startsWith('CEIL')) state.proRata.roundingRule = 'up';
    else if (clean.startsWith('FLOOR')) state.proRata.roundingRule = 'down';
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

    case 'rate_multiply': {
      const metricLabel = getFriendlyLabel(state.rateMultiply.metricVariable);
      const rateLabel = state.rateMultiply.rateType === 'variable'
        ? getFriendlyLabel(state.rateMultiply.rateVariable)
        : `₹${state.rateMultiply.fixedRateAmount} per unit`;

      const mathExpression = `${metricLabel} × ${rateLabel}`;
      const headline = `${componentName} = ${metricLabel} × ${rateLabel}`;

      return {
        headline,
        mathExpression,
        details: [
          `Multiplies approved ${metricLabel.toLowerCase()} by ${rateLabel}`,
          state.rateMultiply.roundingRule === 'nearest'
            ? 'Rounded to nearest whole rupee'
            : 'Exact calculation',
        ],
      };
    }

    case 'pro_rata': {
      const masterLabel = getFriendlyLabel(state.proRata.masterComponent || 'actual_basic');
      const multLabel = getFriendlyLabel(state.proRata.multiplierMetric || 'payable_days');
      const divLabel = getFriendlyLabel(state.proRata.divisorMetric || 'calendar_days');

      const mathExpression = `${masterLabel} × ${multLabel} / ${divLabel}`;
      const headline = `${componentName} = ${masterLabel} × ${multLabel} / ${divLabel}`;

      return {
        headline,
        mathExpression,
        details: [
          `Calculates pro-rata ${masterLabel.toLowerCase()} based on attendance (${multLabel} out of ${divLabel})`,
          state.proRata.roundingRule === 'nearest'
            ? 'Rounded to nearest whole rupee (₹1)'
            : 'Exact calculated amount',
        ],
      };
    }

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
      const parts = state.stepByStep.terms.map((t, idx) => {
        const lbl = t.type === 'variable' ? getFriendlyLabel(t.value) : t.value;
        const op = idx > 0 && t.operatorBefore ? `${t.operatorBefore === '*' ? '×' : t.operatorBefore} ` : '';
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

    case 'rate_multiply': {
      const metric = state.rateMultiply.metricVariable || 'ot_hours';
      const metricVal = sampleValues[metric] ?? DEFAULT_SAMPLE_TEST_VALUES[metric] ?? 44;
      const metricUnit = metric.includes('hours') ? 'hrs' : 'days';

      const rateVal = state.rateMultiply.rateType === 'variable'
        ? (sampleValues[state.rateMultiply.rateVariable] ?? DEFAULT_SAMPLE_TEST_VALUES[state.rateMultiply.rateVariable] ?? 100)
        : (state.rateMultiply.fixedRateAmount || 100);

      const inputs = [
        { label: getFriendlyLabel(metric), value: `${metricVal} ${metricUnit}` },
        { label: 'Incentive Rate', value: `₹ ${rateVal}/hr` },
      ];

      const rawAmount = metricVal * rateVal;
      let expectedFinal = rawAmount;
      if (state.rateMultiply.roundingRule === 'nearest') expectedFinal = Math.round(rawAmount);

      return {
        inputs,
        calculatedRaw: rawAmount,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        explanationNote: `Expected Incentive: ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }

    case 'pro_rata': {
      const masterKey = state.proRata.masterComponent || 'actual_basic';
      const multKey = state.proRata.multiplierMetric || 'payable_days';
      const divKey = state.proRata.divisorMetric || 'calendar_days';

      const masterVal = sampleValues[masterKey] ?? DEFAULT_SAMPLE_TEST_VALUES[masterKey] ?? 15000;
      const multVal = sampleValues[multKey] ?? DEFAULT_SAMPLE_TEST_VALUES[multKey] ?? 26;
      const divVal = sampleValues[divKey] ?? DEFAULT_SAMPLE_TEST_VALUES[divKey] ?? 30;

      const raw = divVal > 0 ? (masterVal * multVal) / divVal : 0;
      let expectedFinal = raw;
      if (state.proRata.roundingRule === 'nearest') expectedFinal = Math.round(raw);
      else if (state.proRata.roundingRule === 'up') expectedFinal = Math.ceil(raw);
      else if (state.proRata.roundingRule === 'down') expectedFinal = Math.floor(raw);

      return {
        inputs: [
          { label: getFriendlyLabel(masterKey), value: `₹ ${masterVal.toLocaleString('en-IN')}` },
          { label: getFriendlyLabel(multKey), value: `${multVal} days` },
          { label: getFriendlyLabel(divKey), value: `${divVal} days` },
        ],
        subtotalLabel: 'Calculated Pro-Rata',
        subtotalValue: `₹ ${raw.toFixed(2)}`,
        calculatedRaw: raw,
        expectedFinal,
        expectedFormatted: `₹ ${expectedFinal.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        explanationNote: `${getFriendlyLabel(masterKey)} (₹${masterVal.toLocaleString('en-IN')}) × ${multVal} / ${divVal} days = ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }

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

    case 'step_by_step':
    default: {
      const technicalExpr = visualToTechnicalExpression(state);
      const testRes = testFormula(technicalExpr, sampleValues);
      const expectedFinal = testRes.success ? (testRes.result || 0) : 0;

      return {
        inputs: [
          { label: 'Earned Basic', value: `₹ ${(sampleValues.earned_basic || 13000).toLocaleString('en-IN')}` },
          { label: 'Earned DA', value: `₹ ${(sampleValues.earned_da || 2600).toLocaleString('en-IN')}` },
        ],
        calculatedRaw: expectedFinal,
        expectedFinal,
        expectedFormatted: testRes.formattedResult || `₹ ${expectedFinal}`,
        explanationNote: `Evaluated output: ₹${expectedFinal.toLocaleString('en-IN')}`,
      };
    }
  }
}
