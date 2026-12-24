/**
 * Tab D (Monthly Earnings Entry) Calculation Synchronization & Reactive Engine
 * Gowtham Enterprises Facility Payroll ERP
 *
 * Provides:
 * 1. recalculateRowEarnings:
 *    Synchronously recalculates dependent formula values (Basic+DA, Statutory Bonus 8.33%,
 *    Attendance Bonus, Incentive, and configured allowance formulas) whenever inputs change.
 * 2. mergeLiveEarningsLedger:
 *    Merges live uncommitted Tab D grid entries with Tab E earnings ledger for instant,
 *    zero-delay synchronization across Tab D and Tab E.
 * 3. computeLiveEarningsSummary:
 *    Computes real-time KPI card totals matching live ledger edits.
 */

import { testFormula, evaluateBonusConfig } from './formulaEngine';
import { calculateAttendanceBonusFromPaidDays } from './rateCalculator';
import {
  calculateEarnedVariableTransport,
  calculateEarnedWashingAllowance,
} from './dynamicComponents';
import type { SalaryComponentDefinition } from '../types/domain';
import type { EmployeeEarningsResult } from './earningsEngine';

export interface EmployeeEarnedGridRow {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  designation: string;
  department: string;
  clientId: string;
  clientName: string;

  // Reference attendance
  periodDays: number;
  totalCalendarDays?: number;
  scheduledWeeklyOffDays?: number;
  scheduledWorkingDays?: number;
  workingDays: number;
  presentDays: number;
  publicHolidays: number;
  absentDays: number;
  weeklyOffs: number;
  halfDays: number;
  payableDays: number;
  otHours: number;
  eligiblePaidDays: number;
  applicableWorkingDays: number;

  // Reference actual master salary
  actualBasic: number;
  actualDa: number;
  actualBasicPlusDa: number;
  actualHra: number;
  actualOther: number;
  actualEl: number;
  actualConveyance?: number;
  actualVariableTransport?: number;
  actualWashingAllowance?: number;
  configuredComponents?: string[];
  totalActual: number;
  ratePerDay?: number;
  incentiveRatePerHour?: number;
  incentiveHours: string;

  // Editable Earned fields
  earnedBasic: string;
  earnedDa: string;
  earnedHra: string;
  earnedOther: string;
  earnedEl: string;
  earnedConveyance?: string;
  earnedVariableTransport?: string;
  earnedWashingAllowance?: string;
  attendanceBonus: string;
  incentive: string;
  bonus: string;

  // Status & meta
  isBonusAutoCalculated?: boolean;
  isIncentiveAutoCalculated?: boolean;
  isAttendanceBonusAutoCalculated?: boolean;
  isOtherAllowanceAutoCalculated?: boolean;
  isBonusOverridden?: boolean;
  isIncentiveOverridden?: boolean;
  isAttendanceBonusOverridden?: boolean;
  isOtherAllowanceOverridden?: boolean;
  formulaVersions?: Record<string, number>;
  calculationDetails?: Record<string, any>;
  status: 'draft' | 'submitted' | 'approved' | 'not_entered';
  remarks: string;
  isModified: boolean;
  hasRecord: boolean;
  hasStructure: boolean;
  hasAttendance: boolean;
  warnings: string[];
}

/**
 * Recalculate dependent formula earnings for an individual grid row
 */
export function recalculateRowEarnings(
  row: EmployeeEarnedGridRow,
  components: SalaryComponentDefinition[],
  fieldChanged?: keyof EmployeeEarnedGridRow,
  resetField?: 'bonus' | 'incentive' | 'attendanceBonus' | 'earnedOther'
): EmployeeEarnedGridRow {
  const updated: EmployeeEarnedGridRow = { ...row };

  // 1. Handle field reset to auto
  if (resetField === 'bonus') {
    updated.isBonusOverridden = false;
    updated.isBonusAutoCalculated = true;
  } else if (resetField === 'incentive') {
    updated.isIncentiveOverridden = false;
    updated.isIncentiveAutoCalculated = true;
  } else if (resetField === 'attendanceBonus') {
    updated.isAttendanceBonusOverridden = false;
    updated.isAttendanceBonusAutoCalculated = true;
  } else if (resetField === 'earnedOther') {
    updated.isOtherAllowanceOverridden = false;
    updated.isOtherAllowanceAutoCalculated = true;
  }

  if (fieldChanged === 'earnedOther') {
    updated.isOtherAllowanceOverridden = true;
    updated.isOtherAllowanceAutoCalculated = false;
  }

  // 2. Resolve numeric values for basic and da
  const numBasic = updated.earnedBasic !== '' ? (Number(updated.earnedBasic) || 0) : 0;
  const numDa = updated.earnedDa !== '' ? (Number(updated.earnedDa) || 0) : 0;
  const basicPlusDa = numBasic + numDa;
  const numIncentiveHours = updated.incentiveHours !== '' ? (Number(updated.incentiveHours) || 0) : 0;

  // 3. Build formula variable context
  const getFormula = (c?: any) => c?.formulaText || c?.formulaExpression || c?.formula || '';

  const bonusCmp = components.find((c) => {
    const code = (c.code || '').toLowerCase();
    return code === 'statutory_bonus' || code === 'bonus';
  });
  const incentiveCmp = components.find((c) => {
    const code = (c.code || '').toLowerCase();
    return code === 'incentive' || code === 'performance_incentive';
  });
  const attCmp = components.find((c) => {
    const code = (c.code || '').toLowerCase();
    return code === 'attendance_bonus' || code === 'attendance';
  });

  const payableDays =
    updated.payableDays !== undefined
      ? updated.payableDays
      : updated.eligiblePaidDays !== undefined
      ? updated.eligiblePaidDays
      : 0;

  const context: Record<string, number> = {
    actual_basic: updated.actualBasic || 0,
    actual_da: updated.actualDa || 0,
    actual_basic_da: (updated.actualBasic || 0) + (updated.actualDa || 0),
    actual_hra: updated.actualHra || 0,
    actual_other_allowance: updated.actualOther || 0,
    actual_el_wages: updated.actualEl || 0,
    actual_conveyance: updated.actualConveyance || 0,
    total_actual: updated.totalActual || 0,
    rate_per_day: updated.ratePerDay || 0,
    daily_rate: updated.ratePerDay || 0,
    RATE_PER_DAY: updated.ratePerDay || 0,

    incentive_rate_per_hour: updated.incentiveRatePerHour || 0,
    incentive_rate_hr: updated.incentiveRatePerHour || 0,
    incentive_rate: updated.incentiveRatePerHour || (incentiveCmp?.formulaDefinition?.rateMultiplier || 100),
    INCENTIVE_RATE_PER_HOUR: updated.incentiveRatePerHour || 0,

    earned_basic: numBasic,
    earned_da: numDa,
    earned_basic_da: basicPlusDa,
    earned_hra: Number(updated.earnedHra) || 0,
    earnedOtherAllowance: Number(updated.earnedOther) || 0,
    earned_other_allowance: Number(updated.earnedOther) || 0,
    earned_el_wages: Number(updated.earnedEl) || 0,
    earned_conveyance: Number(updated.earnedConveyance) || 0,

    calendar_days: updated.periodDays || 30,
    scheduled_working_days: updated.scheduledWorkingDays || (updated.periodDays ? updated.periodDays - 4 : 26),
    weekly_off_days: updated.scheduledWeeklyOffDays || 4,
    working_days: updated.workingDays || 0,
    payable_days: payableDays,
    present_days: updated.presentDays || 0,
    public_holidays: updated.publicHolidays || 0,
    absent_days: updated.absentDays || 0,
    weekly_offs: updated.weeklyOffs || 0,
    half_days: updated.halfDays || 0,

    ot_hours: updated.otHours || 0,
    incentive_hours: updated.otHours || numIncentiveHours || 0,
    INCENTIVE_HOURS: updated.otHours || numIncentiveHours || 0,
    percentage_rate: bonusCmp?.formulaDefinition?.bonusConfig?.percentageRate || 8.33,
    wage_base: basicPlusDa,
  };

  // Calculation Reference Inputs: Rate Per Day and Incentive Rate Per Hour originate from Tab B (Salary Master)
  // Tab B is the immutable source of truth. These rates must NEVER be overwritten dynamically in Tab D.
  updated.ratePerDay = row.ratePerDay !== undefined ? row.ratePerDay : (updated.ratePerDay || 0);
  updated.incentiveRatePerHour = row.incentiveRatePerHour !== undefined ? row.incentiveRatePerHour : (updated.incentiveRatePerHour || 0);
  context.rate_per_day = updated.ratePerDay;
  context.daily_rate = updated.ratePerDay;
  context.RATE_PER_DAY = updated.ratePerDay;
  context.incentive_rate_per_hour = updated.incentiveRatePerHour;
  context.incentive_rate_hr = updated.incentiveRatePerHour;
  context.INCENTIVE_RATE_PER_HOUR = updated.incentiveRatePerHour;

  // 3. Recalculate formula-based earned components (Earned Basic, Earned DA, Earned EL Wages)
  const scheduledDivisor = context.scheduled_working_days;
  const basicDaDivisor =
    (updated as any).payrollSalaryDivisor && Number((updated as any).payrollSalaryDivisor) > 0
      ? Number((updated as any).payrollSalaryDivisor)
      : scheduledDivisor;
  const basicDaContext =
    basicDaDivisor !== scheduledDivisor
      ? { ...context, scheduled_working_days: basicDaDivisor }
      : context;

  const basicCmp = components.find((c) => {
    const code = (c.code || '').toLowerCase();
    return code === 'basic' || code === 'earned_basic';
  });
  const basicFormula = getFormula(basicCmp);
  if (fieldChanged !== 'earnedBasic' && (basicFormula || !updated.earnedBasic)) {
    if (basicFormula) {
      const res = testFormula(basicFormula, basicDaContext);
      if (res.success && res.result !== undefined && res.result >= 0) {
        updated.earnedBasic = String(Math.round(res.result));
      }
    } else if (basicDaDivisor > 0) {
      updated.earnedBasic = String(Math.round((context.actual_basic / basicDaDivisor) * context.payable_days));
    }
  }
  context.earned_basic = Number(updated.earnedBasic) || 0;

  const daCmp = components.find((c) => {
    const code = (c.code || '').toLowerCase();
    return code === 'da' || code === 'earned_da';
  });
  const daFormula = getFormula(daCmp);
  if (fieldChanged !== 'earnedDa' && (daFormula || !updated.earnedDa)) {
    if (daFormula) {
      const res = testFormula(daFormula, basicDaContext);
      if (res.success && res.result !== undefined && res.result >= 0) {
        updated.earnedDa = String(Math.round(res.result));
      }
    } else if (basicDaDivisor > 0) {
      updated.earnedDa = String(Math.round((context.actual_da / basicDaDivisor) * context.payable_days));
    }
  }
  context.earned_da = Number(updated.earnedDa) || 0;

  // Update composite Basic + DA
  const liveBasicPlusDa = context.earned_basic + context.earned_da;
  context.earned_basic_da = liveBasicPlusDa;
  context.wage_base = liveBasicPlusDa;

  // Recalculate Earned EL Wages
  const elCmp = components.find((c) => {
    const code = (c.code || '').toLowerCase();
    return code === 'el_wages' || code === 'earned_el_wages' || code === 'el';
  });
  const elFormula = getFormula(elCmp);
  if (fieldChanged !== 'earnedEl' && (elFormula || !updated.earnedEl)) {
    if (elFormula) {
      const res = testFormula(elFormula, context);
      if (res.success && res.result !== undefined && res.result >= 0) {
        updated.earnedEl = String(Math.round(res.result));
      }
    } else if (context.scheduled_working_days > 0) {
      updated.earnedEl = String(Math.round((context.actual_el_wages / context.scheduled_working_days) * context.payable_days));
    }
  }
  context.earned_el_wages = Number(updated.earnedEl) || 0;

  // 4. Recalculate Statutory Bonus (8.33%) if not manually overridden
  if (!updated.isBonusOverridden) {
    let calcBonus = 0;
    const bonusFormula = getFormula(bonusCmp);
    if (bonusCmp?.formulaDefinition?.bonusConfig) {
      const bRes = evaluateBonusConfig(bonusCmp.formulaDefinition.bonusConfig, context);
      calcBonus = bRes.eligible ? bRes.roundedBonus : 0;
    } else if (bonusFormula) {
      const bTest = testFormula(bonusFormula, context);
      const rawB = bTest.result || 0;
      const keepDecimals = bonusCmp?.formulaDefinition?.roundingRule === 'none';
      calcBonus = bTest.success ? (keepDecimals ? rawB : Math.round(rawB)) : 0;
    } else {
      calcBonus = basicPlusDa > 0 ? Math.round(basicPlusDa * 0.0833) : 0;
    }
    updated.bonus = String(calcBonus);
    updated.isBonusAutoCalculated = true;
  }

  // 5. Recalculate Attendance Bonus using active company/global formula if configured, else fallback rule
  if (!updated.isAttendanceBonusOverridden) {
    const attFormula = getFormula(attCmp);
    let calcAttBonus: number | null = null;
    if (attFormula) {
      const aTest = testFormula(attFormula, context);
      if (aTest.success && typeof aTest.result === 'number' && Number.isFinite(aTest.result)) {
        calcAttBonus = Math.max(0, Math.round(aTest.result));
      }
    }
    if (calcAttBonus === null) {
      calcAttBonus = calculateAttendanceBonusFromPaidDays(payableDays);
    }
    updated.attendanceBonus = String(calcAttBonus);
    updated.isAttendanceBonusAutoCalculated = true;
  }

  // 6. Recalculate Incentive automatically using original Paharpur formula if not manually overridden
  if (!updated.isIncentiveOverridden) {
    let calcIncentive = 0;
    const effectiveHours =
      updated.otHours !== undefined && updated.otHours !== 0
        ? updated.otHours
        : numIncentiveHours !== 0
        ? numIncentiveHours
        : 0;
    const effectiveRate = updated.incentiveRatePerHour || (incentiveCmp?.formulaDefinition?.rateMultiplier || 100);
    const incFormula = getFormula(incentiveCmp);

    if (incFormula) {
      const incTest = testFormula(incFormula, context);
      if (incTest.success && typeof incTest.result === 'number' && !isNaN(incTest.result)) {
        calcIncentive = Math.round(incTest.result);
      }
    }

    if (calcIncentive === 0 && effectiveHours !== 0 && effectiveRate > 0) {
      calcIncentive = Math.round(effectiveHours * effectiveRate);
    }

    updated.incentive = String(calcIncentive);
    updated.isIncentiveAutoCalculated = true;
  }

  // 7. Dependent formula evaluation for configurable allowance components
  if (fieldChanged !== 'earnedHra') {
    const hraCmp = components.find((c) => {
      const code = (c.code || '').toLowerCase();
      return code === 'hra' || code === 'earned_hra';
    });
    const hraFormula = getFormula(hraCmp);
    if (hraFormula) {
      const res = testFormula(hraFormula, basicDaContext);
      if (res.success && res.result !== undefined && res.result >= 0) {
        updated.earnedHra = String(Math.round(res.result));
      }
    }
  }

  if (fieldChanged !== 'earnedOther' && !updated.isOtherAllowanceOverridden) {
    const otherCmp = components.find((c) => {
      const code = (c.code || '').toLowerCase();
      return code === 'other_allowance' || code === 'earned_other_allowance' || code === 'other';
    });
    const otherFormula = getFormula(otherCmp);
    if (otherFormula) {
      const res = testFormula(otherFormula, context);
      if (res.success && res.result !== undefined && res.result >= 0) {
        updated.earnedOther = String(Math.round(res.result));
        updated.isOtherAllowanceAutoCalculated = true;
      }
    } else if (context.scheduled_working_days > 0) {
      updated.earnedOther = String(Math.round((context.actual_other_allowance / context.scheduled_working_days) * context.payable_days));
      updated.isOtherAllowanceAutoCalculated = true;
    }
  }

  // Earned Conveyance Allowance: Active Formula or ROUND((Actual Conveyance / 30) * Total Paid Days, 0)
  const actualConv = Number(updated.actualConveyance) || 0;
  const payDays = Number(updated.payableDays) || 0;
  const calDays = Number(updated.totalCalendarDays || updated.periodDays || 0);
  const convCmp = components.find((c) => {
    const code = (c.code || '').toLowerCase();
    return code === 'conveyance' || code === 'earned_conveyance';
  });
  const convFormula = getFormula(convCmp);
  let computedEarnedConv = 0;
  if (convFormula) {
    const convContext = { ...context, actual_conveyance: actualConv };
    const res = testFormula(convFormula, convContext);
    computedEarnedConv =
      res.success && res.result !== undefined && res.result >= 0
        ? Math.round(res.result)
        : actualConv > 0 && payDays > 0
        ? Math.round((actualConv / 30) * payDays)
        : 0;
  } else {
    computedEarnedConv = actualConv > 0 && payDays > 0 ? Math.round((actualConv / 30) * payDays) : 0;
  }
  updated.earnedConveyance = computedEarnedConv > 0 ? String(computedEarnedConv) : '';

  // Earned Variable Transport Allowance: (Actual / Calendar Days) * Paid Days
  const actualVarTrans = Number(updated.actualVariableTransport) || 0;
  const computedEarnedVarTrans = calculateEarnedVariableTransport(actualVarTrans, calDays, payDays);
  updated.earnedVariableTransport = computedEarnedVarTrans > 0 ? String(computedEarnedVarTrans) : '';

  // Earned Washing Allowance: ROUND((Actual / Calendar Days) * Paid Days, 0)
  const actualWash = Number(updated.actualWashingAllowance) || 0;
  const computedEarnedWash = calculateEarnedWashingAllowance(actualWash, calDays, payDays);
  updated.earnedWashingAllowance = computedEarnedWash > 0 ? String(computedEarnedWash) : '';

  return updated;
}

/**
 * Merge live uncommitted Tab D grid entries with Tab E earnings results
 * for instant, reactive synchronization.
 */
export function mergeLiveEarningsLedger(
  earningsResults: EmployeeEarningsResult[],
  gridRows: EmployeeEarnedGridRow[]
): EmployeeEarningsResult[] {
  if (gridRows.length === 0) return earningsResults;
  const gridMap = new Map(gridRows.map((g) => [g.employeeId, g]));

  return earningsResults.map((r) => {
    const g = gridMap.get(r.employeeId);
    if (!g) return r;

    const earnedBasic = g.earnedBasic !== '' ? Number(g.earnedBasic) || 0 : (r.earnedBasic || 0);
    const earnedDa = g.earnedDa !== '' ? Number(g.earnedDa) || 0 : (r.earnedDa || 0);
    const earnedBasicPlusDa = earnedBasic + earnedDa;
    const earnedHra = g.earnedHra !== '' ? Number(g.earnedHra) || 0 : (r.earnedHra || 0);
    const earnedOtherAllowance = g.earnedOther !== '' ? Number(g.earnedOther) || 0 : (r.earnedOtherAllowance || 0);
    const earnedElWages = g.earnedEl !== '' ? Number(g.earnedEl) || 0 : (r.earnedElWages || 0);
    const earnedConveyance =
      g.earnedConveyance !== undefined && g.earnedConveyance !== ''
        ? Number(g.earnedConveyance) || 0
        : (r.earnedConveyance || 0);
    const earnedVariableTransport =
      g.earnedVariableTransport !== undefined && g.earnedVariableTransport !== ''
        ? Number(g.earnedVariableTransport) || 0
        : (r.earnedVariableTransport || 0);
    const earnedWashingAllowance =
      g.earnedWashingAllowance !== undefined && g.earnedWashingAllowance !== ''
        ? Number(g.earnedWashingAllowance) || 0
        : (r.earnedWashingAllowance || 0);
    const totalEarnedSalary =
      earnedBasic +
      earnedDa +
      earnedHra +
      earnedVariableTransport +
      earnedWashingAllowance +
      earnedOtherAllowance +
      earnedElWages +
      earnedConveyance;

    const attendanceBonus = g.attendanceBonus !== '' ? Number(g.attendanceBonus) || 0 : (r.attendanceBonus || 0);
    const incentiveEarnings = g.incentive !== '' ? Number(g.incentive) || 0 : (r.incentiveEarnings || 0);
    const bonus = g.bonus !== '' ? Number(g.bonus) || 0 : (r.bonus || 0);
    const totalAdditionalEarnings = attendanceBonus + incentiveEarnings + bonus;

    const totalEarnings = totalEarnedSalary + totalAdditionalEarnings;
    const incentiveHours = g.incentiveHours !== '' ? Number(g.incentiveHours) || 0 : (r.incentiveHours || 0);

    return {
      ...r,
      totalCalendarDays: g.totalCalendarDays !== undefined ? g.totalCalendarDays : r.totalCalendarDays,
      scheduledWeeklyOffDays: g.scheduledWeeklyOffDays !== undefined ? g.scheduledWeeklyOffDays : r.scheduledWeeklyOffDays,
      scheduledWorkingDays: g.scheduledWorkingDays !== undefined ? g.scheduledWorkingDays : r.scheduledWorkingDays,
      ratePerDay: g.ratePerDay !== undefined ? g.ratePerDay : r.ratePerDay,
      incentiveRatePerHour: g.incentiveRatePerHour !== undefined ? g.incentiveRatePerHour : r.incentiveRatePerHour,
      incentiveHours,
      earnedBasic,
      earnedDa,
      earnedBasicPlusDa,
      earnedHra,
      earnedOtherAllowance,
      earnedElWages,
      earnedConveyance,
      earnedVariableTransport,
      earnedWashingAllowance,
      totalEarnedSalary,
      attendanceBonus,
      incentiveEarnings,
      bonus,
      totalAdditionalEarnings,
      totalEarnings,
      isBonusAutoCalculated: g.isBonusAutoCalculated,
      isBonusOverridden: g.isBonusOverridden,
      isIncentiveAutoCalculated: g.isIncentiveAutoCalculated,
      isIncentiveOverridden: g.isIncentiveOverridden,
      isAttendanceBonusAutoCalculated: g.isAttendanceBonusAutoCalculated,
      isAttendanceBonusOverridden: g.isAttendanceBonusOverridden,
      isOtherAllowanceAutoCalculated: g.isOtherAllowanceAutoCalculated,
      isOtherAllowanceOverridden: g.isOtherAllowanceOverridden,
      status: g.status,
      hasEarnedRecord: r.hasEarnedRecord || g.isModified || Boolean(g.earnedBasic || g.earnedDa),
    };
  });
}

/**
 * Compute summary KPIs from the live earnings ledger
 */
export function computeLiveEarningsSummary(liveLedger: EmployeeEarningsResult[]) {
  let totalActual = 0;
  let totalEarned = 0;
  let totalAdditional = 0;
  let totalEarnings = 0;

  for (const r of liveLedger) {
    totalActual += r.totalActualEarnings || 0;
    totalEarned += r.totalEarnedSalary || 0;
    totalAdditional += r.totalAdditionalEarnings || 0;
    totalEarnings += r.totalEarnings || 0;
  }

  return {
    totalActual: Math.round(totalActual * 100) / 100,
    totalEarned: Math.round(totalEarned),
    totalAdditional: Math.round(totalAdditional),
    totalEarnings: Math.round(totalEarnings),
  };
}
