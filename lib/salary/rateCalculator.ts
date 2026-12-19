/**
 * Rate Per Day & Incentive Rate Per Hour Automatic Calculator
 * Gowtham Enterprises Facility Payroll ERP
 *
 * Implements:
 * 1. Source-accurate calculations reproducing original Paharpur Excel logic:
 *    - Rate Per Day: =ROUND(Total Actual / Scheduled Working Days, 0)
 *    - Incentive Rate Per Hour: =ROUND((Actual Basic + Actual DA) / Scheduled Working Days / 8, 0)
 * 2. Dynamic formula evaluation using active configured formulas from salary_component_definitions.
 * 3. Safe fallback when scheduled working days or inputs are missing.
 * 4. Zero inclusion in Total Actual Gross or Total Earned Salary.
 */

import { testFormula } from './formulaEngine';
import type { SalaryComponentDefinition } from '@/lib/types/domain';

export interface ReferenceRateCalculationInputs {
  actualBasic: number;
  actualDa: number;
  actualBasicPlusDa?: number;
  basicPlusDa?: number;
  actualHra?: number;
  actualOtherAllowance?: number;
  actualElWages?: number;
  totalActual?: number;
  scheduledWorkingDays?: number;
  workingDays?: number;
  ratePerDayFormula?: string;
  incentiveRateFormula?: string;
}

export interface CalculatedReferenceRates {
  ratePerDay: number;
  incentiveRatePerHour: number;
  ratePerDayFormulaText: string;
  incentiveRateFormulaText: string;
  isAutoCalculated: boolean;
}

export const DEFAULT_RATE_PER_DAY_FORMULA = 'ROUND(total_actual / scheduled_working_days, 0)';
export const DEFAULT_INCENTIVE_RATE_FORMULA = 'ROUND(basic_plus_da / scheduled_working_days / 8, 0)';

/**
 * Mandatory Attendance Bonus Business Rule (Total Paid Days):
 * - Total Paid Days >= 27 -> ₹750
 * - Total Paid Days = 26 -> ₹500
 * - Total Paid Days <= 25 -> ₹0
 */
export function calculateAttendanceBonusFromPaidDays(totalPaidDays: number): number {
  const paid = Number(totalPaidDays) || 0;
  if (paid >= 27) return 750;
  if (paid >= 26) return 500;
  return 0;
}

/**
 * Calculates Rate Per Day and Incentive Rate Per Hour automatically
 * using active formulas or default Paharpur Excel formulas.
 */
export function calculateReferenceRates(
  inputs: ReferenceRateCalculationInputs,
  components?: SalaryComponentDefinition[]
): CalculatedReferenceRates {
  const actualBasic = Number(inputs.actualBasic) || 0;
  const actualDa = Number(inputs.actualDa) || 0;
  const basicPlusDa =
    inputs.basicPlusDa !== undefined
      ? inputs.basicPlusDa
      : inputs.actualBasicPlusDa !== undefined
      ? inputs.actualBasicPlusDa
      : actualBasic + actualDa;
  const actualHra = Number(inputs.actualHra) || 0;
  const actualOtherAllowance = Number(inputs.actualOtherAllowance) || 0;
  const actualElWages = Number(inputs.actualElWages) || 0;
  const totalActual =
    inputs.totalActual !== undefined
      ? inputs.totalActual
      : actualBasic + actualDa + actualHra + actualOtherAllowance + actualElWages;

  const scheduledWorkingDays = inputs.scheduledWorkingDays && inputs.scheduledWorkingDays > 0
    ? inputs.scheduledWorkingDays
    : inputs.workingDays && inputs.workingDays > 0
    ? inputs.workingDays
    : 26;

  // Look for configured formula in components if provided
  let rateFormula = inputs.ratePerDayFormula;
  let incFormula = inputs.incentiveRateFormula;

  if (components && Array.isArray(components)) {
    const rCmp = components.find((c) => c.code === 'rate_per_day');
    if (rCmp?.formulaText) rateFormula = rCmp.formulaText;

    const iCmp = components.find((c) => c.code === 'incentive_rate_per_hour');
    if (iCmp?.formulaText) incFormula = iCmp.formulaText;
  }

  const effectiveRateFormula = rateFormula?.trim() || DEFAULT_RATE_PER_DAY_FORMULA;
  const effectiveIncFormula = incFormula?.trim() || DEFAULT_INCENTIVE_RATE_FORMULA;

  const variableContext: Record<string, number> = {
    actual_basic: actualBasic,
    actual_da: actualDa,
    basic_plus_da: basicPlusDa,
    actual_basic_da: basicPlusDa,
    actual_hra: actualHra,
    actual_other_allowance: actualOtherAllowance,
    actual_el_wages: actualElWages,
    total_actual: totalActual,
    scheduled_working_days: scheduledWorkingDays,
    working_days: scheduledWorkingDays,
  };

  // Evaluate Rate Per Day
  let ratePerDay = 0;
  try {
    const res = testFormula(effectiveRateFormula, variableContext, 'rate_per_day');
    if (res.success && typeof res.result === 'number' && !isNaN(res.result)) {
      ratePerDay = res.result;
    } else {
      ratePerDay = scheduledWorkingDays > 0 ? Math.round(totalActual / scheduledWorkingDays) : 0;
    }
  } catch {
    ratePerDay = scheduledWorkingDays > 0 ? Math.round(totalActual / scheduledWorkingDays) : 0;
  }

  // Evaluate Incentive Rate Per Hour
  let incentiveRatePerHour = 0;
  try {
    const res = testFormula(effectiveIncFormula, variableContext, 'incentive_rate_per_hour');
    if (res.success && typeof res.result === 'number' && !isNaN(res.result)) {
      incentiveRatePerHour = res.result;
    } else {
      incentiveRatePerHour = scheduledWorkingDays > 0 ? Math.round(basicPlusDa / scheduledWorkingDays / 8) : 0;
    }
  } catch {
    incentiveRatePerHour = scheduledWorkingDays > 0 ? Math.round(basicPlusDa / scheduledWorkingDays / 8) : 0;
  }

  return {
    ratePerDay,
    incentiveRatePerHour,
    ratePerDayFormulaText: effectiveRateFormula,
    incentiveRateFormulaText: effectiveIncFormula,
    isAutoCalculated: true,
  };
}
