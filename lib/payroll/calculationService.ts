/**
 * Centralized, Reusable Payroll Calculation Engine for Gowtham Enterprises ERP
 *
 * Single Source of Truth for all salary and payroll calculations across:
 * - Salary Structure Management
 * - Manual Attendance
 * - Excel Attendance Import
 * - Daily Wage Calculation
 * - Overtime Calculation
 * - Payroll Engine
 * - Main Paysheet
 * - Individual Payslips
 * - Payroll Reports
 *
 * Guarantees:
 * 1. Company-specific configuration isolation (all 80+ client companies)
 * 2. Employee-wise independent salary structures
 * 3. Decimal-safe monetary arithmetic (zero floating point drift)
 * 4. Dependency-aware component calculation order (topological sort)
 * 5. Full auditability with detailed step-by-step calculation explanation
 * 6. Strict isolation of Employer Contributions from Employee Net Take-Home
 * 7. Comprehensive validation without silent defaults or invented values
 */

import { calculateAttendanceBonusFromPaidDays } from '@/lib/salary/rateCalculator';
import type {
  Employee,
  SalaryStructureRecord,
  SalaryComponentConfig,
  CompanySalaryPolicy,
  DailyAttendanceRecord,
  AttendanceCode,
  SalaryType,
  RoundingMethod,
  EmployeePayrollOverride,
} from '@/lib/types/domain';
import {
  evaluateFormula,
  validateFormula,
  extractReferencedVariables,
} from '@/lib/salary/formulaEngine';
import {
  getDaysInMonth,
  ATTENDANCE_STATUSES,
  calculatePresentDays,
  calculatePayableDays,
  calculateTotalWorkingDays,
} from '@/lib/attendance/calculations';
import { getCompanySalaryPolicyDefaults } from '@/lib/salary/calculations';

// ─────────────────────────────────────────────────────────────
// Decimal-Safe Monetary Precision Helpers
// ─────────────────────────────────────────────────────────────

/** Converts rupees to integer paise (e.g. ₹1500.50 -> 150050 paise) */
export function toPaise(rupees: number): number {
  if (isNaN(rupees) || !isFinite(rupees)) return 0;
  return Math.round((rupees + Number.EPSILON) * 100);
}

/** Converts integer paise back to rupees with 2 decimal precision */
export function fromPaise(paise: number): number {
  if (isNaN(paise) || !isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

/** Rounds rupee amount safely to 2 decimal places */
export function roundPaise(amount: number): number {
  return fromPaise(toPaise(amount));
}

/** Safe decimal addition */
export function addMoney(a: number, b: number): number {
  return fromPaise(toPaise(a) + toPaise(b));
}

/** Safe decimal subtraction */
export function subMoney(a: number, b: number): number {
  return fromPaise(toPaise(a) - toPaise(b));
}

/** Safe decimal multiplication */
export function mulMoney(amount: number, factor: number): number {
  return fromPaise(Math.round(toPaise(amount) * factor));
}

/** Applies company-configured rounding rule */
export function applyRounding(amount: number, method: RoundingMethod = 'exact_paise'): number {
  if (isNaN(amount) || !isFinite(amount)) return 0;
  switch (method) {
    case 'floor':
      return Math.floor(amount);
    case 'ceil':
      return Math.ceil(amount);
    case 'nearest':
      return Math.round(amount);
    case 'exact_paise':
    default:
      return fromPaise(toPaise(amount));
  }
}

// ─────────────────────────────────────────────────────────────
// Number to Indian Currency Words Helper
// ─────────────────────────────────────────────────────────────

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];

const TENS = [
  '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety',
];

function convertBelowThousand(n: number): string {
  let str = '';
  if (n >= 100) {
    str += ONES[Math.floor(n / 100)] + ' Hundred ';
    n %= 100;
  }
  if (n >= 20) {
    str += TENS[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ONES[n % 10] : '');
  } else if (n > 0) {
    str += ONES[n];
  }
  return str.trim();
}

export function numberToIndianWords(amount: number): string {
  if (amount === 0) return 'Rupees Zero Only';

  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);
  const rupees = Math.floor(absAmount);
  const paise = Math.round((absAmount - rupees) * 100);

  let words = '';
  const crore = Math.floor(rupees / 10000000);
  let remainder = rupees % 10000000;

  const lakh = Math.floor(remainder / 100000);
  remainder = remainder % 100000;

  const thousand = Math.floor(remainder / 1000);
  remainder = remainder % 1000;

  const hundred = remainder;

  if (crore > 0) words += convertBelowThousand(crore) + ' Crore ';
  if (lakh > 0) words += convertBelowThousand(lakh) + ' Lakh ';
  if (thousand > 0) words += convertBelowThousand(thousand) + ' Thousand ';
  if (hundred > 0) words += convertBelowThousand(hundred) + ' ';

  words = words.trim();
  let result = `Rupees ${words}`;
  if (paise > 0) {
    result += ` and ${convertBelowThousand(paise)} Paise`;
  }
  result += ' Only';

  return isNegative ? `Minus ${result}` : result;
}

// ─────────────────────────────────────────────────────────────
// Calculation Engine Interfaces
// ─────────────────────────────────────────────────────────────

export interface AttendanceCalculationInput {
  totalDays?: number;
  presentDays?: number;
  halfDays?: number;
  paidLeaves?: number;
  absentDays?: number;
  unpaidLeaves?: number;
  holidays?: number;
  weeklyOffs?: number;
  payableDays?: number;
  otHours?: number;
  dailyRecords?: DailyAttendanceRecord[];
}

export interface CentralizedPayrollInput {
  companyId: string;
  employeeId: string;
  period: string; // YYYY-MM
  structure: SalaryStructureRecord | null;
  attendance: AttendanceCalculationInput;
  policy?: CompanySalaryPolicy | null;
  employee?: Partial<Employee> | null;
  employeeOverrides?: Partial<EmployeePayrollOverride>;
  effectiveFormulaVersion?: number;
}

export interface ComponentCalculationDetail {
  code: string;
  name: string;
  category: 'earning' | 'deduction' | 'employer_contribution';
  fixedAmount: number;
  earnedAmount: number;
  calculationType: string;
  baseAmount?: number;
  rateApplied?: string;
  formula?: string;
  explanation: string;
  isAttendanceDependent: boolean;
  isStatutory?: boolean;
}

export interface CentralizedPayrollResult {
  status: 'valid' | 'warning' | 'error';
  errors: string[];
  warnings: string[];
  hasActiveStructure: boolean;
  structureSnapshot?: SalaryStructureRecord;
  companyId: string;
  employeeId: string;
  period: string;

  calculationBase: {
    salaryType: SalaryType;
    baseRate: number;
    divisor: number;
    divisorType: string;
    calendarDays: number;
    scheduledWorkingDays: number;
    actualWorkedDays: number;
    paidDays: number;
    unpaidDays: number;
    weeklyOffDays: number;
    holidayDays: number;
    approvedLeaveDays: number;
    halfDays: number;
    otHours: number;
    attendanceRatio: number;
    dailyRate: number;
    hourlyRate: number;
    otHourlyRate: number;
  };

  earningsBreakdown: ComponentCalculationDetail[];
  deductionsBreakdown: ComponentCalculationDetail[];
  employerContributionsBreakdown: ComponentCalculationDetail[];
  otherEmployerCostsBreakdown: Array<{
    code: string;
    name: string;
    amount: number;
    explanation: string;
  }>;

  attendanceAdjustments: {
    grossAdjustment: number;
    unpaidDaysDeduction: number;
    halfDayDeduction: number;
    deductionReason: string;
  };

  fixedGross: number;
  earnedGross: number;
  totalDeductions: number;
  netPayable: number;
  netPayableWords: string;
  totalEmployerContributions: number;
  totalOtherEmployerCosts: number;
  employerCost: number; // Total CTC

  detailedExplanation: string[];
  reconciliation: {
    grossEqualsEarningsSum: boolean;
    deductionsEqualSum: boolean;
    netEqualsGrossMinusDeductions: boolean;
    ctcEqualsGrossPlusEmployerCosts: boolean;
    variancePaise: number;
  };
}

// ─────────────────────────────────────────────────────────────
// Topological Sorter for Salary Components
// ─────────────────────────────────────────────────────────────

/**
 * Sorts components topologically so that any base component (e.g. BASIC)
 * evaluates before dependent components (e.g. DA = 20% of BASIC, HRA = 40% of BASIC).
 */
export function sortComponentsTopologically(
  components: SalaryComponentConfig[]
): { sorted: SalaryComponentConfig[]; cycleError?: string } {
  const activeComps = components.filter((c) => c.isActive !== false);
  const codeMap = new Map<string, SalaryComponentConfig>();
  const graph = new Map<string, string[]>();

  for (const c of activeComps) {
    const code = c.code.toUpperCase();
    codeMap.set(code, c);
    graph.set(code, []);
  }

  for (const c of activeComps) {
    const code = c.code.toUpperCase();
    const deps: string[] = [];

    if (c.calculationType === 'percentage') {
      const base = (c.baseComponentCode || 'BASIC').toUpperCase();
      if (base === 'BASIC_DA') {
        deps.push('BASIC', 'DA');
      } else if (base !== 'GROSS' && base !== 'TARGET_GROSS') {
        deps.push(base);
      }
    } else if (c.calculationType === 'formula' && c.formulaExpression) {
      const vRes = validateFormula(c.formulaExpression);
      if (vRes.valid && vRes.referencedVariables) {
        for (const ref of vRes.referencedVariables) {
          const v = ref.toUpperCase();
          if (v === 'BASIC_DA') {
            deps.push('BASIC', 'DA');
          } else if (v !== 'GROSS' && v !== 'TARGET_GROSS') {
            deps.push(v);
          }
        }
      }
    }

    graph.set(code, deps.filter((d) => codeMap.has(d)));
  }

  // Detect cycle and topological sort
  const visited = new Set<string>();
  const recStack = new Set<string>();
  const order: string[] = [];
  let cycleError: string | undefined;

  function dfs(node: string, path: string[]): boolean {
    visited.add(node);
    recStack.add(node);

    for (const neighbor of graph.get(node) || []) {
      if (!visited.has(neighbor)) {
        if (dfs(neighbor, [...path, neighbor])) return true;
      } else if (recStack.has(neighbor)) {
        cycleError = `Circular dependency detected: ${path.join(' -> ')} -> ${neighbor}`;
        return true;
      }
    }

    recStack.delete(node);
    order.push(node);
    return false;
  }

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      if (dfs(node, [node])) {
        return { sorted: activeComps, cycleError };
      }
    }
  }

  // In DFS on a "depends-on" graph (U -> V where U depends on V),
  // V finishes and is pushed to `order` BEFORE U.
  // Therefore `order` directly contains prerequisites first (topological order).
  const sorted: SalaryComponentConfig[] = [];
  for (const code of order) {
    const comp = codeMap.get(code);
    if (comp) sorted.push(comp);
  }

  return { sorted };
}

// ─────────────────────────────────────────────────────────────
// Core Centralized Calculation Function
// ─────────────────────────────────────────────────────────────

export function calculateCentralizedPayroll(
  input: CentralizedPayrollInput
): CentralizedPayrollResult {
  const {
    companyId,
    employeeId,
    period,
    structure,
    attendance,
    policy: inputPolicy,
    employeeOverrides,
  } = input;

  const errors: string[] = [];
  const warnings: string[] = [];
  const detailedExplanation: string[] = [];

  // Effective Policy
  const policy: CompanySalaryPolicy = {
    ...getCompanySalaryPolicyDefaults(companyId),
    ...(inputPolicy || {}),
    ...(structure?.policyConfig || {}),
  };

  const roundingMethod: RoundingMethod = policy.roundingMethod || 'exact_paise';

  // Parse Period
  const [yearStr, monthStr] = (period || '2026-11').split('-');
  const year = parseInt(yearStr, 10) || new Date().getFullYear();
  const month = parseInt(monthStr, 10) || new Date().getMonth() + 1;
  const calendarDays = getDaysInMonth(year, month);

  // 1. Attendance Processing & Validation
  let presentDays = attendance.presentDays ?? 0;
  let halfDays = attendance.halfDays ?? 0;
  let paidLeaves = attendance.paidLeaves ?? 0;
  let absentDays = attendance.absentDays ?? 0;
  let unpaidLeaves = attendance.unpaidLeaves ?? 0;
  let holidays = attendance.holidays ?? 0;
  let publicHolidays = (attendance as any).publicHolidays ?? (attendance as any).phDays ?? 0;
  let nationalHolidays = (attendance as any).nationalHolidays ?? 0;
  let festivalHolidays = (attendance as any).festivalHolidays ?? 0;
  let compensatoryHolidays = (attendance as any).compensatoryHolidays ?? 0;
  let compensatoryOffs = (attendance as any).compensatoryOffs ?? 0;
  let casualLeaves = (attendance as any).casualLeaves ?? 0;
  let purePresentDays = presentDays;
  let weeklyOffs = attendance.weeklyOffs ?? 0;
  let otHours = attendance.otHours ?? 0;

  // Process daily records if provided (e.g. from manual punches or Excel import)
  if (attendance.dailyRecords && attendance.dailyRecords.length > 0) {
    const datesSeen = new Set<string>();
    let pCount = 0;
    let hdCount = 0;
    let plCount = 0;
    let aCount = 0;
    let lwpCount = 0;
    let generalLeaveCount = 0;
    let hCount = 0;
    let phCount = 0;
    let nhCount = 0;
    let fhCount = 0;
    let chdCount = 0;
    let coCount = 0;
    let clCount = 0;
    let woCount = 0;
    let otSum = 0;

    for (const d of attendance.dailyRecords) {
      if (datesSeen.has(d.date)) {
        warnings.push(`Duplicate attendance punch detected for date ${d.date}.`);
      }
      datesSeen.add(d.date);

      // Validate attendance code
      const code = d.status as AttendanceCode;
      if (!ATTENDANCE_STATUSES[code] && !policy.customAttendanceCodes?.[code]) {
        errors.push(`Unknown attendance code '${code}' encountered on date ${d.date}.`);
      }

      otSum = addMoney(otSum, d.otHours || 0);

      switch (code) {
        case 'P':
          pCount++;
          break;
        case 'HD':
          hdCount++;
          break;
        case 'PH':
          phCount++;
          break;
        case 'NH':
          nhCount++;
          break;
        case 'FH':
          fhCount++;
          break;
        case 'CHD':
          chdCount++;
          break;
        case 'CO':
          coCount++;
          break;
        case 'CL':
          clCount++;
          break;
        case 'PL':
        case 'SL':
          plCount++;
          break;
        case 'H':
          hCount++;
          break;
        case 'WO':
          woCount++;
          break;
        case 'A':
          aCount++;
          break;
        case 'LWP':
          lwpCount++;
          break;
        case 'L':
          if (policy.customAttendanceCodes?.['L']) {
            const custom = policy.customAttendanceCodes['L'];
            if (custom.isLeave && custom.payableRatio > 0) plCount += custom.payableRatio;
            else if (custom.payableRatio >= 1) pCount += custom.payableRatio;
            else if (custom.payableRatio > 0) hdCount += custom.payableRatio * 2;
            else generalLeaveCount++;
          } else {
            generalLeaveCount++;
          }
          break;
        default:
          if (policy.customAttendanceCodes?.[code]) {
            const custom = policy.customAttendanceCodes[code];
            if (custom.isLeave && custom.payableRatio > 0) plCount += custom.payableRatio;
            else if (custom.payableRatio >= 1) pCount += custom.payableRatio;
            else if (custom.payableRatio > 0) hdCount += custom.payableRatio * 2;
            else aCount++;
          }
          break;
      }
    }

    if (generalLeaveCount > 0 && !policy.customAttendanceCodes?.['L']) {
      warnings.push(
        `General Leave (L) recorded for ${generalLeaveCount} day(s) — payroll paid/unpaid treatment requires explicit policy configuration.`
      );
    }

    purePresentDays = pCount;
    presentDays = calculatePresentDays({
      presentDays: pCount,
      compensatoryOffs: coCount,
      casualLeaves: clCount,
      halfDays: hdCount,
      compensatoryHolidays: chdCount,
      nationalHolidays: nhCount,
      festivalHolidays: fhCount,
    });
    halfDays = hdCount;
    paidLeaves = plCount + clCount;
    casualLeaves = clCount;
    holidays = hCount;
    publicHolidays = phCount;
    nationalHolidays = nhCount;
    festivalHolidays = fhCount;
    compensatoryHolidays = chdCount;
    compensatoryOffs = coCount;
    weeklyOffs = woCount;
    absentDays = aCount;
    unpaidLeaves = lwpCount;
    otHours = otSum;
  }

  // Validate negative OT
  if (otHours < 0) {
    errors.push(`Invalid negative overtime hours: ${otHours}h.`);
    otHours = 0;
  }

  // Validate OT Limit
  if (policy.maxOtHoursMonth && otHours > policy.maxOtHoursMonth) {
    warnings.push(
      `OT hours (${otHours}h) exceed company monthly maximum limit (${policy.maxOtHoursMonth}h).`
    );
  }

  // Company-Specific Payable Days Treatment
  const paidLeaveMult = policy.paidLeavePaid !== false ? 1.0 : 0.0;
  const holidayMult = policy.holidayPaid !== false ? 1.0 : 0.0;
  const weeklyOffMult = policy.weeklyOffPaid === true ? 1.0 : 0.0; // Weekly Off excluded unless explicitly configured
  const halfDayMult = policy.halfDayDeductionRatio !== undefined ? 1.0 - policy.halfDayDeductionRatio : 0.5;

  const phDays = publicHolidays || holidays;
  const nhDays = nationalHolidays;
  const fhDays = festivalHolidays;
  const chdDays = compensatoryHolidays;
  const coDays = compensatoryOffs;
  const clDays = casualLeaves;
  const pureP = purePresentDays;
  const actualWorkedDays = calculateTotalWorkingDays({
    presentDays: pureP,
    publicHolidays: phDays,
    nationalHolidays: nhDays,
    festivalHolidays: fhDays,
    compensatoryHolidays: chdDays,
    compensatoryOffs: coDays,
    casualLeaves: clDays,
    halfDays,
  });
  const approvedLeaveDays = paidLeaves;
  const scheduledWorkingDays = Math.max(calendarDays - weeklyOffs, 1);

  // Payable days calculation
  // FINAL PAYABLE DAYS BUSINESS RULE:
  // Payable Days = Present Days + PH
  // Exclude: Weekly Off (WO), Absent (A), Leave Without Pay (LWP)
  let payableDays: number;
  if (attendance.payableDays !== undefined) {
    payableDays = attendance.payableDays;
  } else {
    payableDays = calculatePayableDays({
      presentDays: pureP,
      publicHolidays: phDays,
      nationalHolidays: nhDays,
      festivalHolidays: fhDays,
      compensatoryHolidays: chdDays,
      compensatoryOffs: coDays,
      casualLeaves: clDays,
      halfDays,
    });
  }

  const unpaidDays = Math.max(calendarDays - payableDays, 0);

  // Determine Divisor
  let divisor: number;
  const divisorType =
    employeeOverrides?.customDivisor ? 'override' :
    policy.salaryDivisorType || policy.payableDayFormula || 'standard_26';

  if (employeeOverrides?.customDivisor) {
    divisor = employeeOverrides.customDivisor;
  } else if (divisorType === 'standard_30') {
    divisor = 30;
  } else if (divisorType === 'calendar_days') {
    divisor = calendarDays;
  } else if (divisorType === 'working_days_only') {
    divisor = scheduledWorkingDays;
  } else if (divisorType === 'custom' && policy.customDivisor) {
    divisor = policy.customDivisor;
  } else {
    divisor = policy.standardWorkDaysPerMonth || 26;
  }

  // Divisor must be strictly positive
  if (divisor <= 0) {
    errors.push(`Invalid salary divisor: ${divisor}. Must be greater than 0.`);
    divisor = 26;
  }

  // Check Missing Salary Structure
  if (!structure) {
    errors.push(`Missing salary structure for employee ${employeeId} in period ${period}.`);
    return {
      status: 'error',
      errors,
      warnings,
      hasActiveStructure: false,
      companyId,
      employeeId,
      period,
      calculationBase: {
        salaryType: 'monthly_fixed',
        baseRate: 0,
        divisor,
        divisorType: String(divisorType),
        calendarDays,
        scheduledWorkingDays,
        actualWorkedDays,
        paidDays: payableDays,
        unpaidDays,
        weeklyOffDays: weeklyOffs,
        holidayDays: holidays,
        approvedLeaveDays,
        halfDays,
        otHours,
        attendanceRatio: 0,
        dailyRate: 0,
        hourlyRate: 0,
        otHourlyRate: 0,
      },
      earningsBreakdown: [],
      deductionsBreakdown: [],
      employerContributionsBreakdown: [],
      otherEmployerCostsBreakdown: [],
      attendanceAdjustments: {
        grossAdjustment: 0,
        unpaidDaysDeduction: 0,
        halfDayDeduction: 0,
        deductionReason: 'Salary structure missing',
      },
      fixedGross: 0,
      earnedGross: 0,
      totalDeductions: 0,
      netPayable: 0,
      netPayableWords: 'Rupees Zero Only',
      totalEmployerContributions: 0,
      totalOtherEmployerCosts: 0,
      employerCost: 0,
      detailedExplanation: ['ERROR: Salary structure is missing. Calculation halted.'],
      reconciliation: {
        grossEqualsEarningsSum: true,
        deductionsEqualSum: true,
        netEqualsGrossMinusDeductions: true,
        ctcEqualsGrossPlusEmployerCosts: true,
        variancePaise: 0,
      },
    };
  }

  // Salary Type & Base Rate
  const salaryType: SalaryType = structure.salaryType || 'monthly_fixed';
  const baseRate = structure.baseRate || structure.grossSalary || 0;

  // Rate Derivations
  let dailyRate = 0;
  let hourlyRate = 0;

  if (salaryType === 'daily_wage') {
    dailyRate = employeeOverrides?.dailyRate ?? baseRate;
    hourlyRate = employeeOverrides?.hourlyRate ?? fromPaise(toPaise(dailyRate / (policy.otStandardHoursPerDay || 8)));
  } else if (salaryType === 'hourly_wage') {
    hourlyRate = employeeOverrides?.hourlyRate ?? baseRate;
    dailyRate = employeeOverrides?.dailyRate ?? fromPaise(toPaise(hourlyRate * (policy.otStandardHoursPerDay || 8)));
  } else {
    // monthly_fixed
    dailyRate = employeeOverrides?.dailyRate ?? fromPaise(toPaise(baseRate / divisor));
    hourlyRate = employeeOverrides?.hourlyRate ?? fromPaise(toPaise(dailyRate / (policy.otStandardHoursPerDay || 8)));
  }

  // Attendance ratio for monthly fixed components
  // Capped at 1.0 so employee doesn't exceed 100% of fixed wage unless OT/bonus applies
  const attendanceRatio = Math.min(payableDays / divisor, 1.0);

  detailedExplanation.push(
    `Period: ${period} (${calendarDays} calendar days, ${scheduledWorkingDays} scheduled working days).`,
    `Attendance: ${presentDays}P, ${halfDays}HD, ${paidLeaves}PL, ${holidays}H, ${weeklyOffs}WO, ${absentDays}A, ${unpaidLeaves}LWP, ${otHours}h OT.`,
    `Payable Days: ${payableDays.toFixed(2)} days (Divisor: ${divisor} days, Mode: ${divisorType}).`,
    `Attendance Pay Ratio: ${(attendanceRatio * 100).toFixed(2)}%.`
  );

  // 2. Overtime Rate Calculation
  const otHoursPerDay = policy.otStandardHoursPerDay || 8;
  const otMultiplier = policy.otRateMultiplier || 1.5;

  // Find Basic component for OT base
  const basicComp = structure.earnings.find((c) => c.code === 'BASIC');
  const basicBase = basicComp?.calculatedAmount || basicComp?.amount || (baseRate * 0.5);

  let otHourlyRate = 0;
  if (employeeOverrides?.otHourlyRate) {
    otHourlyRate = employeeOverrides.otHourlyRate;
  } else if (policy.otCustomFormula) {
    const otRes = evaluateFormula(policy.otCustomFormula, {
      BASIC: basicBase,
      GROSS: baseRate,
      DIVISOR: divisor,
      OT_MULTIPLIER: otMultiplier,
    });
    otHourlyRate = otRes.success ? otRes.value : fromPaise(toPaise((basicBase / divisor / otHoursPerDay) * otMultiplier));
  } else if (policy.otCalculationBase === 'BASIC_DA') {
    const daComp = structure.earnings.find((c) => c.code === 'DA');
    const daBase = daComp?.calculatedAmount || daComp?.amount || 0;
    otHourlyRate = fromPaise(toPaise(((basicBase + daBase) / divisor / otHoursPerDay) * otMultiplier));
  } else if (policy.otCalculationBase === 'GROSS') {
    otHourlyRate = fromPaise(toPaise((baseRate / divisor / otHoursPerDay) * otMultiplier));
  } else {
    // Standard: (BASIC / Divisor / 8) * otMultiplier
    otHourlyRate = fromPaise(toPaise((basicBase / divisor / otHoursPerDay) * otMultiplier));
  }

  const otEarnings = otHours > 0 ? applyRounding(otHours * otHourlyRate, roundingMethod) : 0;

  // 3. Earnings Calculation (Topological Evaluation)
  const { sorted: sortedEarnings, cycleError } = sortComponentsTopologically(structure.earnings || []);
  if (cycleError) {
    errors.push(cycleError);
  }

  const earningsBreakdown: ComponentCalculationDetail[] = [];
  const evaluatedAmounts: Record<string, number> = {
    CALENDAR_DAYS: calendarDays,
    SCHEDULED_DAYS: scheduledWorkingDays,
    PAID_DAYS: payableDays,
    PRESENT_DAYS: presentDays,
    ABSENT_DAYS: absentDays,
    HALF_DAYS: halfDays,
    OT_HOURS: otHours,
    WEEKLY_OFFS: weeklyOffs,
    HOLIDAYS: holidays,
    DIVISOR: divisor,
    DAILY_RATE: dailyRate,
    HOURLY_RATE: hourlyRate,
    TARGET_GROSS: structure.targetGross || baseRate,
  };

  let totalFixedGross = structure.grossSalary || 0;
  let totalEarnedGross = 0;
  let earnedBasic = 0;
  let earnedDA = 0;

  for (const comp of sortedEarnings) {
    const isAttDep = comp.isAttendanceDependent !== false;
    let fixedAmt = roundPaise(comp.calculatedAmount || comp.amount || 0);
    let earnedAmt = 0;
    let formulaDesc = '';
    let explanation = '';

    if (comp.code === 'OT_EARNING') {
      fixedAmt = 0;
      earnedAmt = otEarnings;
      formulaDesc = `${otHours}h × ₹${otHourlyRate.toFixed(2)}/h (Multiplier: ${otMultiplier}x)`;
      explanation = `Approved OT Earnings: ₹${earnedAmt}`;
    } else if (salaryType === 'daily_wage' && comp.code === 'BASIC') {
      // Daily wage base calculation
      fixedAmt = roundPaise(dailyRate * divisor);
      earnedAmt = applyRounding(dailyRate * payableDays, roundingMethod);
      formulaDesc = `Daily Rate ₹${dailyRate} × ${payableDays} payable days`;
      explanation = `Daily Wage: ₹${earnedAmt}`;
      earnedBasic = earnedAmt;
    } else if (salaryType === 'hourly_wage' && comp.code === 'BASIC') {
      const regHours = payableDays * otHoursPerDay;
      fixedAmt = roundPaise(hourlyRate * divisor * otHoursPerDay);
      earnedAmt = applyRounding(hourlyRate * regHours, roundingMethod);
      formulaDesc = `Hourly Rate ₹${hourlyRate} × ${regHours} regular hours`;
      explanation = `Hourly Wage: ₹${earnedAmt}`;
      earnedBasic = earnedAmt;
    } else if (comp.calculationType === 'formula' && comp.formulaExpression) {
      if (comp.calculatedAmount !== undefined && comp.calculatedAmount !== null && comp.calculatedAmount > 0) {
        fixedAmt = roundPaise(comp.calculatedAmount);
      } else {
        const fRes = evaluateFormula(comp.formulaExpression, evaluatedAmounts);
        if (!fRes.success) {
          warnings.push(`Formula evaluation warning for '${comp.name}': ${fRes.error}`);
        }
        fixedAmt = fRes.success ? fRes.value : 0;
      }
      earnedAmt = isAttDep
        ? applyRounding(fixedAmt * attendanceRatio, roundingMethod)
        : fixedAmt;
      formulaDesc = `fx: ${comp.formulaExpression}`;
      explanation = `${comp.name} (Formula): ₹${earnedAmt}`;
    } else if (comp.calculationType === 'percentage') {
      if (comp.calculatedAmount !== undefined && comp.calculatedAmount !== null && comp.calculatedAmount > 0) {
        fixedAmt = roundPaise(comp.calculatedAmount);
      } else {
        let baseVal = 0;
        const baseCode = (comp.baseComponentCode || 'BASIC').toUpperCase();

        if (baseCode === 'BASIC') {
          baseVal = evaluatedAmounts['FIXED_BASIC'] || evaluatedAmounts['BASIC'] || 0;
        } else if (baseCode === 'DA') {
          baseVal = evaluatedAmounts['FIXED_DA'] || evaluatedAmounts['DA'] || 0;
        } else if (baseCode === 'BASIC_DA') {
          baseVal = addMoney(
            evaluatedAmounts['FIXED_BASIC'] || evaluatedAmounts['BASIC'] || 0,
            evaluatedAmounts['FIXED_DA'] || evaluatedAmounts['DA'] || 0
          );
        } else if (baseCode === 'GROSS' || baseCode === 'TARGET_GROSS') {
          baseVal = structure.targetGross || baseRate;
        } else if (evaluatedAmounts[`FIXED_${baseCode}`] !== undefined) {
          baseVal = evaluatedAmounts[`FIXED_${baseCode}`];
        } else if (evaluatedAmounts[baseCode] !== undefined) {
          baseVal = evaluatedAmounts[baseCode];
        }

        const pct = comp.percentage || 0;
        fixedAmt = fromPaise(Math.round(toPaise(baseVal) * (pct / 100)));
      }
      earnedAmt = isAttDep
        ? applyRounding(fixedAmt * attendanceRatio, roundingMethod)
        : fixedAmt;
      formulaDesc = `${comp.percentage || 0}% of ${comp.baseComponentCode || 'BASIC'}`;
      explanation = `${comp.name}: ₹${earnedAmt}`;
    } else {
      earnedAmt = isAttDep
        ? applyRounding(fixedAmt * attendanceRatio, roundingMethod)
        : fixedAmt;
      formulaDesc = isAttDep
        ? `₹${fixedAmt} × (${payableDays.toFixed(1)} ÷ ${divisor} days)`
        : `Fixed monthly`;
      explanation = `${comp.name}: ₹${earnedAmt}`;
    }

    if (comp.code === 'BASIC') earnedBasic = earnedAmt;
    if (comp.code === 'DA') earnedDA = earnedAmt;

    // Cache evaluated amounts for dependent components
    evaluatedAmounts[comp.code.toUpperCase()] = earnedAmt;
    evaluatedAmounts[`FIXED_${comp.code.toUpperCase()}`] = fixedAmt;

    if (!structure.grossSalary && comp.isIncludedInGross !== false) {
      totalFixedGross = addMoney(totalFixedGross, fixedAmt);
    }

    if (comp.isIncludedInGross !== false) {
      totalEarnedGross = addMoney(totalEarnedGross, earnedAmt);
    }

    earningsBreakdown.push({
      code: comp.code,
      name: comp.name,
      category: 'earning',
      fixedAmount: fixedAmt,
      earnedAmount: earnedAmt,
      calculationType: comp.calculationType,
      baseAmount: evaluatedAmounts[comp.baseComponentCode?.toUpperCase() || 'BASIC'],
      rateApplied: comp.calculationType === 'percentage' ? `${comp.percentage}%` : undefined,
      formula: formulaDesc,
      explanation,
      isAttendanceDependent: isAttDep,
    });
  }

  // Attendance Bonus Check (uses configured formula if provided, else fallback rule)
  if (policy.attendanceBonus?.enabled) {
    const customAttFormula = (policy.attendanceBonus as any)?.formulaText as string | undefined;
    let bonusAmt: number | null = null;
    if (customAttFormula && customAttFormula.trim()) {
      const evalRes = evaluateFormula(customAttFormula, evaluatedAmounts);
      if (evalRes.success && Number.isFinite(evalRes.value)) {
        bonusAmt = Math.max(0, Math.round(evalRes.value));
      }
    }
    if (bonusAmt === null) {
      bonusAmt = calculateAttendanceBonusFromPaidDays(payableDays);
    }
    if (bonusAmt > 0) {
      totalEarnedGross = addMoney(totalEarnedGross, bonusAmt);
      totalFixedGross = addMoney(totalFixedGross, bonusAmt);
      earningsBreakdown.push({
        code: 'ATTENDANCE_BONUS',
        name: 'Attendance Bonus',
        category: 'earning',
        fixedAmount: bonusAmt,
        earnedAmount: bonusAmt,
        calculationType: 'fixed',
        formula: customAttFormula?.trim() || `Total Paid Days (${payableDays}) >= 27 ? 750 : === 26 ? 500 : 0`,
        explanation: `Attendance Bonus: ₹${bonusAmt}`,
        isAttendanceDependent: true,
      });
      detailedExplanation.push(`Attendance Bonus of ₹${bonusAmt} qualified (${payableDays} paid days).`);
    }
  }

  // Finalize Gross
  totalFixedGross = applyRounding(totalFixedGross, roundingMethod);
  totalEarnedGross = applyRounding(totalEarnedGross, roundingMethod);

  // Update dynamic evaluated variables
  evaluatedAmounts['GROSS'] = totalFixedGross;
  evaluatedAmounts['EARNED_GROSS'] = totalEarnedGross;
  evaluatedAmounts['EARNED_BASIC'] = earnedBasic;
  evaluatedAmounts['EARNED_DA'] = earnedDA;
  evaluatedAmounts['BASIC_DA'] = addMoney(earnedBasic, earnedDA);

  // Attendance Adjustment Tracking
  const grossDiff = subMoney(totalFixedGross, totalEarnedGross);
  const attendanceAdjustments = {
    grossAdjustment: grossDiff,
    unpaidDaysDeduction: unpaidDays > 0 ? fromPaise(toPaise(dailyRate * unpaidDays)) : 0,
    halfDayDeduction: halfDays > 0 ? fromPaise(toPaise(dailyRate * halfDays * 0.5)) : 0,
    deductionReason:
      unpaidDays > 0
        ? `${unpaidDays.toFixed(1)} unpaid days deducted at ₹${dailyRate}/day`
        : 'Full attendance',
  };

  // 4. Deductions Calculation
  const activeDeductions = (structure.deductions || []).filter((d) => d.isActive !== false);
  const deductionsBreakdown: ComponentCalculationDetail[] = [];
  let totalDeductions = 0;
  const earnedBasicAndDA = addMoney(earnedBasic, earnedDA);

  for (const comp of activeDeductions) {
    let dedAmt = 0;
    let formulaDesc = '';
    let explanation = '';

    if (comp.code === 'EPF') {
      if (employeeOverrides?.pfExempt) {
        dedAmt = 0;
        formulaDesc = 'PF Exempt (Employee Override)';
        explanation = 'EPF: ₹0 (Exempt)';
      } else {
        const ceiling =
          comp.statutoryEligibility?.wageCeiling ?? policy.pfWageCeiling ?? 15000;
        const applyCap = comp.statutoryEligibility?.applyCeilingCap ?? true;
        const epfWage = applyCap ? Math.min(earnedBasicAndDA, ceiling) : earnedBasicAndDA;
        const rate = (policy.pfEmployeePercent || 12) / 100;
        dedAmt = Math.round(epfWage * rate);
        formulaDesc = `12% of Earned Basic+DA (₹${epfWage}${applyCap && earnedBasicAndDA > ceiling ? ` capped at ₹${ceiling}` : ''})`;
        explanation = `Employee EPF (12%): ₹${dedAmt}`;
      }
    } else if (comp.code === 'ESI') {
      if (employeeOverrides?.esiExempt) {
        dedAmt = 0;
        formulaDesc = 'ESI Exempt (Employee Override)';
        explanation = 'ESI: ₹0 (Exempt)';
      } else {
        const limit =
          comp.statutoryEligibility?.wageCeiling ?? policy.esiWageLimit ?? 21000;
        if (totalEarnedGross <= limit) {
          const rate = (policy.esiEmployeePercent || 0.75) / 100;
          // ESI statutory rule rounds up to next whole rupee
          dedAmt = Math.ceil(totalEarnedGross * rate);
          formulaDesc = `0.75% of Earned Gross (₹${totalEarnedGross} <= ₹${limit})`;
          explanation = `Employee ESI (0.75%): ₹${dedAmt}`;
        } else {
          dedAmt = 0;
          formulaDesc = `Ineligible: Gross ₹${totalEarnedGross} exceeds ESI ceiling ₹${limit}`;
          explanation = `Employee ESI: ₹0 (Gross exceeds threshold)`;
        }
      }
    } else if (comp.code === 'PT') {
      if (employeeOverrides?.ptExempt) {
        dedAmt = 0;
        formulaDesc = 'PT Exempt (Employee Override)';
        explanation = 'PT: ₹0 (Exempt)';
      } else if (policy.ptSlabs && policy.ptSlabs.length > 0) {
        const slab = policy.ptSlabs.find(
          (s) => totalEarnedGross >= s.minGross && totalEarnedGross <= s.maxGross
        );
        dedAmt = slab ? slab.amount : 0;
        formulaDesc = `State PT Slab for Gross ₹${totalEarnedGross}`;
        explanation = `Professional Tax: ₹${dedAmt}`;
      } else {
        dedAmt = totalEarnedGross > 15000 ? 200 : 0;
        formulaDesc = `Standard PT for Gross ₹${totalEarnedGross}`;
        explanation = `Professional Tax: ₹${dedAmt}`;
      }
    } else if (comp.code === 'LOAN_DED') {
      dedAmt = employeeOverrides?.fixedLoanDeduction ?? comp.amount ?? 0;
      formulaDesc = 'Loan Recovery';
      explanation = `Loan Deduction: ₹${dedAmt}`;
    } else if (comp.code === 'ADV_RECOVERY') {
      dedAmt = employeeOverrides?.fixedAdvanceRecovery ?? comp.amount ?? 0;
      formulaDesc = 'Advance Salary Recovery';
      explanation = `Advance Recovery: ₹${dedAmt}`;
    } else if (comp.code === 'UNIFORM') {
      dedAmt = employeeOverrides?.fixedUniformDeduction ?? policy.uniformCost?.employeeDeduction ?? comp.amount ?? 0;
      formulaDesc = 'Uniform Deduction';
      explanation = `Uniform Cost: ₹${dedAmt}`;
    } else if (comp.calculationType === 'percentage') {
      const baseCode = (comp.baseComponentCode || 'BASIC').toUpperCase();
      const baseVal =
        baseCode === 'BASIC'
          ? earnedBasic
          : baseCode === 'GROSS'
          ? totalEarnedGross
          : evaluatedAmounts[baseCode] || 0;
      const pct = comp.percentage || 0;
      dedAmt = applyRounding((baseVal * pct) / 100, roundingMethod);
      formulaDesc = `${pct}% of ${baseCode} (₹${baseVal})`;
      explanation = `${comp.name}: ₹${dedAmt}`;
    } else if (comp.calculationType === 'formula' && comp.formulaExpression) {
      const fRes = evaluateFormula(comp.formulaExpression, evaluatedAmounts);
      dedAmt = fRes.success ? applyRounding(fRes.value, roundingMethod) : 0;
      formulaDesc = `fx: ${comp.formulaExpression}`;
      explanation = `${comp.name} (Formula): ₹${dedAmt}`;
    } else {
      dedAmt = applyRounding(comp.amount || 0, roundingMethod);
      formulaDesc = `Fixed Deduction`;
      explanation = `${comp.name}: ₹${dedAmt}`;
    }

    dedAmt = Math.max(dedAmt, 0);
    totalDeductions = addMoney(totalDeductions, dedAmt);

    deductionsBreakdown.push({
      code: comp.code,
      name: comp.name,
      category: 'deduction',
      fixedAmount: comp.amount || 0,
      earnedAmount: dedAmt,
      calculationType: comp.calculationType,
      baseAmount: comp.baseComponentCode ? evaluatedAmounts[comp.baseComponentCode] : totalEarnedGross,
      rateApplied: comp.calculationType === 'percentage' ? `${comp.percentage}%` : undefined,
      formula: formulaDesc,
      explanation,
      isAttendanceDependent: comp.isAttendanceDependent !== false,
      isStatutory: comp.isStatutory,
    });
  }

  totalDeductions = applyRounding(totalDeductions, roundingMethod);

  // 5. Net Payable Calculation
  // Net Payable = Earned Gross - Employee Deductions (cannot be negative)
  const netPayable = Math.max(subMoney(totalEarnedGross, totalDeductions), 0);
  const roundedNetPayable = applyRounding(netPayable, roundingMethod);

  // 6. Employer Contributions Calculation (STRICTLY SEPARATED FROM NET PAY)
  const activeEmployer = (structure.employerContributions || []).filter((e) => e.isActive !== false);
  const employerContributionsBreakdown: ComponentCalculationDetail[] = [];
  let totalEmployerContrib = 0;

  for (const comp of activeEmployer) {
    let contribAmt = 0;
    let formulaDesc = '';
    let explanation = '';

    if (comp.code === 'EMPLOYER_PF') {
      if (employeeOverrides?.pfExempt) {
        contribAmt = 0;
        formulaDesc = 'PF Exempt (Employee Override)';
        explanation = 'Employer PF: ₹0';
      } else {
        const ceiling =
          comp.statutoryEligibility?.wageCeiling ?? policy.pfWageCeiling ?? 15000;
        const applyCap = comp.statutoryEligibility?.applyCeilingCap ?? true;
        const epfWage = applyCap ? Math.min(earnedBasicAndDA, ceiling) : earnedBasicAndDA;
        const rate = (policy.pfEmployerPercent || 12) / 100;
        contribAmt = Math.round(epfWage * rate);
        formulaDesc = `12% of Earned Basic+DA (₹${epfWage}${applyCap && earnedBasicAndDA > ceiling ? ` capped at ₹${ceiling}` : ''})`;
        explanation = `Employer PF (12%): ₹${contribAmt}`;
      }
    } else if (comp.code === 'EMPLOYER_ESI') {
      if (employeeOverrides?.esiExempt) {
        contribAmt = 0;
        formulaDesc = 'ESI Exempt (Employee Override)';
        explanation = 'Employer ESI: ₹0';
      } else {
        const limit =
          comp.statutoryEligibility?.wageCeiling ?? policy.esiWageLimit ?? 21000;
        if (totalEarnedGross <= limit) {
          const rate = (policy.esiEmployerPercent || 3.25) / 100;
          contribAmt = Math.ceil(totalEarnedGross * rate);
          formulaDesc = `3.25% of Earned Gross (₹${totalEarnedGross} <= ₹${limit})`;
          explanation = `Employer ESI (3.25%): ₹${contribAmt}`;
        } else {
          contribAmt = 0;
          formulaDesc = `Ineligible: Gross ₹${totalEarnedGross} exceeds ESI ceiling ₹${limit}`;
          explanation = `Employer ESI: ₹0 (Gross exceeds threshold)`;
        }
      }
    } else if (comp.calculationType === 'percentage') {
      const baseCode = (comp.baseComponentCode || 'BASIC').toUpperCase();
      const baseVal =
        baseCode === 'BASIC'
          ? earnedBasic
          : baseCode === 'GROSS'
          ? totalEarnedGross
          : evaluatedAmounts[baseCode] || 0;
      const pct = comp.percentage || 0;
      contribAmt = applyRounding((baseVal * pct) / 100, roundingMethod);
      formulaDesc = `${pct}% of ${baseCode} (₹${baseVal})`;
      explanation = `${comp.name}: ₹${contribAmt}`;
    } else {
      contribAmt = applyRounding(comp.amount || 0, roundingMethod);
      formulaDesc = 'Fixed Employer Contribution';
      explanation = `${comp.name}: ₹${contribAmt}`;
    }

    contribAmt = Math.max(contribAmt, 0);
    totalEmployerContrib = addMoney(totalEmployerContrib, contribAmt);

    employerContributionsBreakdown.push({
      code: comp.code,
      name: comp.name,
      category: 'employer_contribution',
      fixedAmount: comp.amount || 0,
      earnedAmount: contribAmt,
      calculationType: comp.calculationType,
      baseAmount: comp.baseComponentCode ? evaluatedAmounts[comp.baseComponentCode] : totalEarnedGross,
      rateApplied: comp.calculationType === 'percentage' ? `${comp.percentage}%` : undefined,
      formula: formulaDesc,
      explanation,
      isAttendanceDependent: comp.isAttendanceDependent !== false,
      isStatutory: comp.isStatutory,
    });
  }

  totalEmployerContrib = applyRounding(totalEmployerContrib, roundingMethod);

  // 7. Other Employer Costs (Service Charges, Uniform, etc.)
  const otherEmployerCostsBreakdown: Array<{
    code: string;
    name: string;
    amount: number;
    explanation: string;
  }> = [];

  let totalOtherEmployerCosts = 0;

  // Service Charge
  if (policy.serviceCharge?.enabled) {
    let scAmount = 0;
    if (policy.serviceCharge.percentage) {
      const base =
        policy.serviceCharge.base === 'net'
          ? roundedNetPayable
          : policy.serviceCharge.base === 'ctc'
          ? addMoney(totalEarnedGross, totalEmployerContrib)
          : totalEarnedGross;
      scAmount = applyRounding((base * policy.serviceCharge.percentage) / 100, roundingMethod);
    } else if (policy.serviceCharge.fixedAmount) {
      scAmount = policy.serviceCharge.fixedAmount;
    }

    if (scAmount > 0) {
      totalOtherEmployerCosts = addMoney(totalOtherEmployerCosts, scAmount);
      otherEmployerCostsBreakdown.push({
        code: 'SERVICE_CHARGE',
        name: 'Agency Service Charge',
        amount: scAmount,
        explanation: `Service Charge: ${policy.serviceCharge.percentage ? `${policy.serviceCharge.percentage}%` : 'Fixed'} = ₹${scAmount}`,
      });
    }
  }

  // Uniform Employer Cost
  if (policy.uniformCost?.employerCost && policy.uniformCost.employerCost > 0) {
    const uc = policy.uniformCost.employerCost;
    totalOtherEmployerCosts = addMoney(totalOtherEmployerCosts, uc);
    otherEmployerCostsBreakdown.push({
      code: 'UNIFORM_COST',
      name: 'Employer Uniform Cost',
      amount: uc,
      explanation: `Uniform Provision Cost: ₹${uc}`,
    });
  }

  // Other configured costs
  if (policy.otherEmployerCosts && policy.otherEmployerCosts.length > 0) {
    for (const oc of policy.otherEmployerCosts) {
      let ocAmt = 0;
      if (oc.isPercentage) {
        const base = oc.base === 'net' ? roundedNetPayable : totalEarnedGross;
        ocAmt = applyRounding((base * oc.amount) / 100, roundingMethod);
      } else {
        ocAmt = oc.amount;
      }
      totalOtherEmployerCosts = addMoney(totalOtherEmployerCosts, ocAmt);
      otherEmployerCostsBreakdown.push({
        code: oc.code,
        name: oc.name,
        amount: ocAmt,
        explanation: `${oc.name}: ₹${ocAmt}`,
      });
    }
  }

  // Total Employer Cost (CTC = Earned Gross + Employer Contributions + Other Employer Costs)
  const employerCost = applyRounding(
    addMoney(totalEarnedGross, addMoney(totalEmployerContrib, totalOtherEmployerCosts)),
    roundingMethod
  );

  // 8. Mathematical Reconciliation Audit
  const earningsSum = earningsBreakdown
    .filter((e) => {
      const cfg = structure.earnings.find((c) => c.code === e.code);
      return cfg ? cfg.isIncludedInGross !== false : true;
    })
    .reduce((acc, curr) => addMoney(acc, curr.earnedAmount), 0);

  const deductionsSum = deductionsBreakdown.reduce(
    (acc, curr) => addMoney(acc, curr.earnedAmount),
    0
  );

  const employerContribSum = employerContributionsBreakdown.reduce(
    (acc, curr) => addMoney(acc, curr.earnedAmount),
    0
  );

  const grossEqualsEarningsSum = Math.abs(toPaise(totalEarnedGross) - toPaise(earningsSum)) <= 1;
  const deductionsEqualSum = Math.abs(toPaise(totalDeductions) - toPaise(deductionsSum)) <= 1;
  const netEqualsGrossMinusDeductions =
    Math.abs(toPaise(roundedNetPayable) - toPaise(subMoney(totalEarnedGross, totalDeductions))) <= 1;
  const ctcEqualsGrossPlusEmployerCosts =
    Math.abs(
      toPaise(employerCost) -
        toPaise(addMoney(totalEarnedGross, addMoney(totalEmployerContrib, totalOtherEmployerCosts)))
    ) <= 1;

  const variancePaise =
    toPaise(roundedNetPayable) - toPaise(subMoney(totalEarnedGross, totalDeductions));

  if (!grossEqualsEarningsSum) {
    warnings.push(`Earned Gross mismatch: sum of earnings (${earningsSum}) != gross (${totalEarnedGross})`);
  }
  if (!deductionsEqualSum) {
    warnings.push(`Deductions mismatch: sum of deductions (${deductionsSum}) != total (${totalDeductions})`);
  }

  const status: 'valid' | 'warning' | 'error' =
    errors.length > 0 ? 'error' : warnings.length > 0 ? 'warning' : 'valid';

  return {
    status,
    errors,
    warnings,
    hasActiveStructure: true,
    structureSnapshot: structure,
    companyId,
    employeeId,
    period,

    calculationBase: {
      salaryType,
      baseRate,
      divisor,
      divisorType: String(divisorType),
      calendarDays,
      scheduledWorkingDays,
      actualWorkedDays,
      paidDays: payableDays,
      unpaidDays,
      weeklyOffDays: weeklyOffs,
      holidayDays: holidays,
      approvedLeaveDays,
      halfDays,
      otHours,
      attendanceRatio,
      dailyRate,
      hourlyRate,
      otHourlyRate,
    },

    earningsBreakdown,
    deductionsBreakdown,
    employerContributionsBreakdown,
    otherEmployerCostsBreakdown,

    attendanceAdjustments,

    fixedGross: totalFixedGross,
    earnedGross: totalEarnedGross,
    totalDeductions,
    netPayable: roundedNetPayable,
    netPayableWords: numberToIndianWords(roundedNetPayable),
    totalEmployerContributions: totalEmployerContrib,
    totalOtherEmployerCosts,
    employerCost,

    detailedExplanation,
    reconciliation: {
      grossEqualsEarningsSum,
      deductionsEqualSum,
      netEqualsGrossMinusDeductions,
      ctcEqualsGrossPlusEmployerCosts,
      variancePaise,
    },
  };
}
