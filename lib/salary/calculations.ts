import type {
  SalaryType,
  SalaryComponentConfig,
  SalaryComponentCalcType,
  GrossCalculationMode,
  CompanySalaryPolicy,
  SalaryStructureRecord,
  SalaryStructureKPIs,
} from '@/lib/types/domain';
import {
  evaluateFormula,
  validateFormula,
  extractReferencedVariables,
  APPROVED_COMPONENTS,
} from './formulaEngine';

// ─────────────────────────────────────────────────────────
// Default Salary Components Generators
// ─────────────────────────────────────────────────────────

export const DEFAULT_EARNING_COMPONENTS: Omit<SalaryComponentConfig, 'id'>[] = [
  {
    code: 'BASIC',
    name: 'Basic Salary',
    category: 'earning',
    calculationType: 'percentage',
    amount: 15000,
    percentage: 50,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: true,
    isIncludedInGross: true,
    isTaxable: true,
    isActive: true,
    sortOrder: 1,
  },
  {
    code: 'DA',
    name: 'Dearness Allowance (DA)',
    category: 'earning',
    calculationType: 'percentage',
    amount: 3000,
    percentage: 20,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: true,
    isIncludedInGross: true,
    isTaxable: true,
    isActive: true,
    sortOrder: 2,
  },
  {
    code: 'HRA',
    name: 'House Rent Allowance (HRA)',
    category: 'earning',
    calculationType: 'percentage',
    amount: 6000,
    percentage: 40,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: true,
    isIncludedInGross: true,
    isTaxable: true,
    isActive: true,
    sortOrder: 3,
  },
  {
    code: 'CONVEYANCE',
    name: 'Conveyance Allowance',
    category: 'earning',
    calculationType: 'fixed',
    amount: 1600,
    percentage: 0,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: false,
    isIncludedInGross: true,
    isTaxable: false,
    isActive: true,
    sortOrder: 4,
  },
  {
    code: 'MEDICAL',
    name: 'Medical Allowance',
    category: 'earning',
    calculationType: 'fixed',
    amount: 1250,
    percentage: 0,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: false,
    isIncludedInGross: true,
    isTaxable: false,
    isActive: true,
    sortOrder: 5,
  },
  {
    code: 'SPECIAL',
    name: 'Special Allowance',
    category: 'earning',
    calculationType: 'fixed',
    amount: 2500,
    percentage: 0,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: true,
    isIncludedInGross: true,
    isTaxable: true,
    isActive: true,
    sortOrder: 6,
  },
  {
    code: 'OTHER_ALLOWANCE',
    name: 'Other Allowance',
    category: 'earning',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: true,
    isIncludedInGross: true,
    isTaxable: true,
    isActive: false,
    sortOrder: 7,
  },
  {
    code: 'OT_EARNING',
    name: 'Overtime Earnings',
    category: 'earning',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: true,
    isIncludedInGross: true,
    isTaxable: true,
    isActive: false,
    sortOrder: 8,
  },
  {
    code: 'BONUS',
    name: 'Bonus',
    category: 'earning',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: false,
    isIncludedInGross: true,
    isTaxable: true,
    isActive: false,
    sortOrder: 9,
  },
  {
    code: 'INCENTIVES',
    name: 'Incentives',
    category: 'earning',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'BASIC',
    isAttendanceDependent: true,
    isIncludedInGross: true,
    isTaxable: true,
    isActive: false,
    sortOrder: 10,
  },
];

export const DEFAULT_DEDUCTION_COMPONENTS: Omit<SalaryComponentConfig, 'id'>[] = [
  {
    code: 'EPF',
    name: 'Employee Provident Fund (PF)',
    category: 'deduction',
    calculationType: 'percentage',
    amount: 1800,
    percentage: 12,
    baseComponentCode: 'BASIC_DA',
    isAttendanceDependent: true,
    isIncludedInGross: false,
    isTaxable: false,
    isStatutory: true,
    statutoryEligibility: {
      enabled: true,
      wageCeiling: 15000,
      applyCeilingCap: true,
    },
    isActive: true,
    sortOrder: 1,
  },
  {
    code: 'ESI',
    name: 'Employee ESI',
    category: 'deduction',
    calculationType: 'percentage',
    amount: 0,
    percentage: 0.75,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: true,
    isIncludedInGross: false,
    isTaxable: false,
    isStatutory: true,
    statutoryEligibility: {
      enabled: true,
      wageCeiling: 21000,
      applyCeilingCap: false,
    },
    isActive: true,
    sortOrder: 2,
  },
  {
    code: 'PT',
    name: 'Professional Tax (PT)',
    category: 'deduction',
    calculationType: 'fixed',
    amount: 200,
    percentage: 0,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: false,
    isIncludedInGross: false,
    isTaxable: false,
    isStatutory: true,
    isActive: true,
    sortOrder: 3,
  },
  {
    code: 'TDS',
    name: 'TDS (Income Tax)',
    category: 'deduction',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: false,
    isIncludedInGross: false,
    isTaxable: false,
    isStatutory: true,
    isActive: false,
    sortOrder: 4,
  },
  {
    code: 'LOAN_DED',
    name: 'Loan Deduction',
    category: 'deduction',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: false,
    isIncludedInGross: false,
    isTaxable: false,
    isActive: false,
    sortOrder: 5,
  },
  {
    code: 'ADV_RECOVERY',
    name: 'Advance Salary Recovery',
    category: 'deduction',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: false,
    isIncludedInGross: false,
    isTaxable: false,
    isActive: false,
    sortOrder: 6,
  },
  {
    code: 'OTHER_DED',
    name: 'Other Deductions',
    category: 'deduction',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: false,
    isIncludedInGross: false,
    isTaxable: false,
    isActive: false,
    sortOrder: 7,
  },
];

export const DEFAULT_EMPLOYER_COMPONENTS: Omit<SalaryComponentConfig, 'id'>[] = [
  {
    code: 'EMPLOYER_PF',
    name: 'Employer PF (12%)',
    category: 'employer_contribution',
    calculationType: 'percentage',
    amount: 1800,
    percentage: 12,
    baseComponentCode: 'BASIC_DA',
    isAttendanceDependent: true,
    isIncludedInGross: false,
    isTaxable: false,
    isStatutory: true,
    statutoryEligibility: {
      enabled: true,
      wageCeiling: 15000,
      applyCeilingCap: true,
    },
    isActive: true,
    sortOrder: 1,
  },
  {
    code: 'EMPLOYER_ESI',
    name: 'Employer ESI (3.25%)',
    category: 'employer_contribution',
    calculationType: 'percentage',
    amount: 0,
    percentage: 3.25,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: true,
    isIncludedInGross: false,
    isTaxable: false,
    isStatutory: true,
    statutoryEligibility: {
      enabled: true,
      wageCeiling: 21000,
      applyCeilingCap: false,
    },
    isActive: true,
    sortOrder: 2,
  },
  {
    code: 'OTHER_EMPLOYER',
    name: 'Other Employer Contributions',
    category: 'employer_contribution',
    calculationType: 'fixed',
    amount: 0,
    percentage: 0,
    baseComponentCode: 'GROSS',
    isAttendanceDependent: false,
    isIncludedInGross: false,
    isTaxable: false,
    isActive: false,
    sortOrder: 3,
  },
];

export const DEFAULT_COMPANY_SALARY_POLICY: CompanySalaryPolicy = {
  id: 'policy_default',
  companyId: 'all',
  companyName: 'Default Company Policy',
  standardWorkDaysPerMonth: 26,
  payableDayFormula: 'standard_26',
  paidLeavePaid: true,
  sickLeavePaid: true,
  casualLeavePaid: true,
  weeklyOffPaid: true,
  holidayPaid: true,
  lwpDeducted: true,
  halfDayDeductionRatio: 0.5,
  otRateMultiplier: 1.5,
  otStandardHoursPerDay: 8,
  pfWageCeiling: 15000,
  pfEmployeePercent: 12,
  pfEmployerPercent: 12,
  esiWageLimit: 21000,
  esiEmployeePercent: 0.75,
  esiEmployerPercent: 3.25,
  ptSlabs: [
    { minGross: 0, maxGross: 21000, amount: 0 },
    { minGross: 21001, maxGross: 30000, amount: 100 },
    { minGross: 30001, maxGross: 45000, amount: 150 },
    { minGross: 45001, maxGross: 99999999, amount: 200 },
  ],
};

export const AMMEGA_COMPANY_ID = 'comp_1796532811069_5qts1';

/**
 * Company-specific attendance code overrides under CompanySalaryPolicy.
 * Only Ammega Poonamallee (CC-003) configures General Leave (L) as Unpaid (0 payable days).
 */
export const COMPANY_CUSTOM_ATTENDANCE_CODES: Record<
  string,
  NonNullable<CompanySalaryPolicy['customAttendanceCodes']>
> = {
  [AMMEGA_COMPANY_ID]: {
    L: { label: 'General Leave (Unpaid)', payableRatio: 0, isLeave: true },
  },
};

export function getCompanySalaryPolicyDefaults(companyId?: string): CompanySalaryPolicy {
  if (!companyId) return DEFAULT_COMPANY_SALARY_POLICY;
  const customCodes = COMPANY_CUSTOM_ATTENDANCE_CODES[companyId];
  if (!customCodes) return DEFAULT_COMPANY_SALARY_POLICY;
  return {
    ...DEFAULT_COMPANY_SALARY_POLICY,
    companyId,
    customAttendanceCodes: {
      ...(DEFAULT_COMPANY_SALARY_POLICY.customAttendanceCodes || {}),
      ...customCodes,
    },
  };
}

// ─────────────────────────────────────────────────────────
// Pure Calculation Helpers
// ─────────────────────────────────────────────────────────

export function roundPaise(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const normalized = Math.abs(safe) < 0.005 ? 0 : safe;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(normalized);
}

/**
 * Creates default components initialized with unique IDs.
 */
export function generateDefaultComponents(): {
  earnings: SalaryComponentConfig[];
  deductions: SalaryComponentConfig[];
  employerContributions: SalaryComponentConfig[];
} {
  const earnings = DEFAULT_EARNING_COMPONENTS.map((c, i) => ({
    ...c,
    id: `earn_${c.code.toLowerCase()}_${i + 1}`,
  }));

  const deductions = DEFAULT_DEDUCTION_COMPONENTS.map((c, i) => ({
    ...c,
    id: `ded_${c.code.toLowerCase()}_${i + 1}`,
  }));

  const employerContributions = DEFAULT_EMPLOYER_COMPONENTS.map((c, i) => ({
    ...c,
    id: `emp_${c.code.toLowerCase()}_${i + 1}`,
  }));

  return { earnings, deductions, employerContributions };
}

export interface ComponentBreakdown {
  componentCode: string;
  componentName: string;
  category: 'earning' | 'deduction' | 'employer_contribution';
  calculationType: SalaryComponentCalcType;
  baseAmount: number;
  baseDescription: string;
  rateApplied: string;
  evaluatedAmount: number;
  isEligible: boolean;
  notes?: string;
  formula?: string;
  explanation?: string;
}

export interface DynamicSalaryCalculationOptions {
  grossCalculationMode?: GrossCalculationMode;
  targetGross?: number;
  autoBalanceSpecial?: boolean;
  attendanceInput?: {
    presentDays?: number;
    absentDays?: number;
    halfDays?: number;
    paidLeaveDays?: number;
    sickLeaveDays?: number;
    casualLeaveDays?: number;
    weeklyOffDays?: number;
    holidayDays?: number;
    lwpDays?: number;
    otHours?: number;
    daysInMonth?: number;
  };
}

export interface DynamicSalaryCalculationResult {
  grossCalculationMode: GrossCalculationMode;
  targetGross: number;
  targetGrossDifference: number; // calculatedGross - targetGross
  grossSalary: number;
  totalEarnings: number;
  totalDeductions: number;
  totalEmployerContributions: number;
  estimatedNetSalary: number; // grossSalary - totalDeductions
  employerCost: number; // grossSalary + totalEmployerContributions
  computedEarnings: SalaryComponentConfig[];
  computedDeductions: SalaryComponentConfig[];
  computedEmployerContributions: SalaryComponentConfig[];
  breakdowns: Record<string, ComponentBreakdown>;
  attendanceSimulation: {
    divisorDays: number;
    perDayRate: number;
    normalHourlyRate: number;
    otHourlyRate: number;
    simulatedPayableDays: number;
    simulatedEarnedGross: number;
    simulatedOtEarnings: number;
    simulatedAdjustedNet: number;
    leaveDeductionsAmount: number;
  };
  hasCircularDependency?: boolean;
  circularDependencyError?: string;
}

/**
 * Calculates a single component amount based on base values and policy.
 */
export function calculateComponentAmount(
  component: SalaryComponentConfig,
  baseValues: {
    basic: number;
    da: number;
    basicDa: number;
    grossSalary: number;
    targetGross?: number;
  },
  policy: CompanySalaryPolicy = DEFAULT_COMPANY_SALARY_POLICY
): number {
  if (!component.isActive) return 0;

  if (component.calculationType === 'fixed') {
    let amt = component.amount || 0;
    if (component.minLimit !== undefined && amt < component.minLimit) amt = component.minLimit;
    if (component.maxLimit !== undefined && amt > component.maxLimit) amt = component.maxLimit;
    return roundPaise(amt);
  }

  if (component.calculationType === 'formula' && component.formulaExpression) {
    const res = evaluateFormula(component.formulaExpression, {
      BASIC: baseValues.basic,
      DA: baseValues.da,
      BASIC_DA: baseValues.basicDa,
      GROSS: baseValues.grossSalary,
      TARGET_GROSS: baseValues.targetGross || baseValues.grossSalary,
    });
    return res.success ? roundPaise(res.value) : 0;
  }

  // Percentage based
  let baseAmount = 0;
  if (component.baseComponentCode === 'BASIC') {
    baseAmount = baseValues.basic;
  } else if (component.baseComponentCode === 'DA') {
    baseAmount = baseValues.da;
  } else if (component.baseComponentCode === 'BASIC_DA') {
    baseAmount = baseValues.basicDa;
  } else if (component.baseComponentCode === 'GROSS') {
    baseAmount = baseValues.grossSalary;
  } else {
    baseAmount = baseValues.basic;
  }

  // Statutory PF ceiling check
  if (component.isStatutory && (component.code === 'EPF' || component.code === 'EMPLOYER_PF')) {
    const ceiling = component.statutoryEligibility?.wageCeiling ?? policy.pfWageCeiling ?? 15000;
    const applyCeiling = component.statutoryEligibility?.applyCeilingCap ?? true;
    if (applyCeiling && baseAmount > ceiling) {
      baseAmount = ceiling;
    }
  }

  // Statutory ESI eligibility check (Section 7 & 8: Validate eligibility)
  if (component.isStatutory && (component.code === 'ESI' || component.code === 'EMPLOYER_ESI')) {
    const limit = component.statutoryEligibility?.wageCeiling ?? policy.esiWageLimit ?? 21000;
    if (component.statutoryEligibility?.enabled !== false && baseValues.grossSalary > limit) {
      return 0; // Ineligible if gross salary exceeds statutory limit
    }
  }

  const percent = component.percentage || 0;
  let calculated = roundPaise((baseAmount * percent) / 100);

  if (component.minLimit !== undefined && calculated < component.minLimit) {
    calculated = component.minLimit;
  }
  if (component.maxLimit !== undefined && calculated > component.maxLimit) {
    calculated = component.maxLimit;
  }

  return roundPaise(calculated);
}

export interface DependencyCycleResult {
  hasCycle: boolean;
  cycle?: string[];
  error?: string;
}

/**
 * Validates earning components for circular dependencies in percentage bases and custom formulas.
 * In Component-Driven mode, no component can use GROSS as base because Gross = sum(components).
 */
export function detectCircularDependencies(
  earnings: SalaryComponentConfig[],
  mode: GrossCalculationMode = 'component_driven'
): DependencyCycleResult {
  const graph = new Map<string, string[]>();
  const codeToComp = new Map<string, SalaryComponentConfig>();

  const activeComps = earnings.filter((c) => c.isActive);
  for (const c of activeComps) {
    codeToComp.set(c.code.toUpperCase(), c);
  }

  for (const c of activeComps) {
    const code = c.code.toUpperCase();
    const deps: string[] = [];

    if (c.calculationType === 'percentage') {
      const base = (c.baseComponentCode || 'BASIC').toUpperCase();

      // Check GROSS in component-driven mode (Requirements 1 & 2)
      if (base === 'GROSS') {
        if (mode === 'component_driven') {
          return {
            hasCycle: true,
            cycle: [code, 'GROSS', code],
            error: `Circular calculation dependency: Component '${c.name}' (${c.code}) cannot use Gross Salary as its base in Component-Driven mode, because Gross is itself the sum of earning components. In Component-Driven mode, Basic and other components must use a fixed amount or an independent base. Switch to Target Gross mode to calculate from a target gross.`,
          };
        }
      } else if (base === 'BASIC_DA') {
        deps.push('BASIC', 'DA');
      } else if (base !== 'TARGET_GROSS') {
        deps.push(base);
      }
    } else if (c.calculationType === 'formula' && c.formulaExpression) {
      const vRes = validateFormula(c.formulaExpression);
      if (vRes.valid && vRes.referencedVariables) {
        for (const ref of vRes.referencedVariables) {
          const v = ref.toUpperCase();
          if (v === 'GROSS') {
            if (mode === 'component_driven') {
              return {
                hasCycle: true,
                cycle: [code, 'GROSS', code],
                error: `Circular formula dependency: Formula for '${c.name}' (${c.code}) references 'GROSS' in Component-Driven mode. Gross is calculated by summing earning components and cannot be used as an input. Switch to Target Gross mode or use independent component bases.`,
              };
            }
          } else if (v === 'BASIC_DA') {
            deps.push('BASIC', 'DA');
          } else if (v !== 'TARGET_GROSS') {
            deps.push(v);
          }
        }
      }
    }

    // Direct self-dependency
    if (deps.includes(code)) {
      return {
        hasCycle: true,
        cycle: [code, code],
        error: `Circular dependency detected: Component '${c.name}' (${c.code}) cannot depend on itself.`,
      };
    }

    graph.set(code, deps);
  }

  // Detect cycle in directed graph using DFS with recursion stack
  const visited = new Set<string>();
  const recStack = new Set<string>();
  const path: string[] = [];

  function dfs(node: string): boolean {
    visited.add(node);
    recStack.add(node);
    path.push(node);

    const neighbors = graph.get(node) || [];
    for (const neighbor of neighbors) {
      if (codeToComp.has(neighbor)) {
        if (!visited.has(neighbor)) {
          if (dfs(neighbor)) return true;
        } else if (recStack.has(neighbor)) {
          path.push(neighbor);
          return true;
        }
      }
    }

    recStack.delete(node);
    path.pop();
    return false;
  }

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      if (dfs(node)) {
        const cycleNode = path[path.length - 1];
        const cycleStartIndex = path.indexOf(cycleNode);
        const cyclePath = path.slice(cycleStartIndex);
        const names = cyclePath.map((cd) => codeToComp.get(cd)?.name || cd).join(' ➔ ');
        return {
          hasCycle: true,
          cycle: cyclePath,
          error: `Circular calculation dependency detected: ${names}. Components cannot depend on each other cyclically.`,
        };
      }
    }
  }

  return { hasCycle: false };
}

/**
 * Centralized Dynamic Salary Calculation Engine
 * Single source of truth across all 6 steps of the builder.
 */
export function calculateDynamicSalaryStructure(
  earnings: SalaryComponentConfig[],
  deductions: SalaryComponentConfig[],
  employerContributions: SalaryComponentConfig[],
  policy: CompanySalaryPolicy = DEFAULT_COMPANY_SALARY_POLICY,
  salaryType: SalaryType = 'monthly_fixed',
  options: DynamicSalaryCalculationOptions = {}
): DynamicSalaryCalculationResult {
  const mode: GrossCalculationMode = options.grossCalculationMode || 'component_driven';
  const targetGross = options.targetGross && options.targetGross > 0 ? roundPaise(options.targetGross) : 0;
  const breakdowns: Record<string, ComponentBreakdown> = {};

  const recordBreakdown = (c: { id?: string; code?: string }, b: ComponentBreakdown) => {
    if (c.code) breakdowns[c.code] = b;
    if (c.id) breakdowns[c.id] = b;
  };

  // Run Circular Dependency Detection (Requirement 1 & 9)
  const cycleResult = detectCircularDependencies(earnings, mode);

  // ─────────────────────────────────────────────────────────
  // Step 1: Dynamic Earnings Calculation
  // ─────────────────────────────────────────────────────────
  let basicVal = 0;
  let daVal = 0;

  // Basic pass
  const basicComp = earnings.find((c) => c.code === 'BASIC');
  if (basicComp && basicComp.isActive) {
    if (basicComp.calculationType === 'fixed') {
      basicVal = roundPaise(basicComp.amount || 0);
      recordBreakdown(basicComp, {
        componentCode: 'BASIC',
        componentName: basicComp.name,
        category: 'earning',
        calculationType: 'fixed',
        baseAmount: basicVal,
        baseDescription: 'Fixed Amount',
        rateApplied: formatINR(basicVal),
        evaluatedAmount: basicVal,
        isEligible: true,
        formula: `Fixed: ${formatINR(basicVal)}`,
        explanation: `Fixed Basic Salary: ${formatINR(basicVal)}`,
      });
    } else if (basicComp.calculationType === 'formula' && basicComp.formulaExpression) {
      const res = evaluateFormula(basicComp.formulaExpression, { TARGET_GROSS: targetGross });
      basicVal = res.success ? roundPaise(res.value) : 0;
      recordBreakdown(basicComp, {
        componentCode: 'BASIC',
        componentName: basicComp.name,
        category: 'earning',
        calculationType: 'formula',
        baseAmount: targetGross,
        baseDescription: `Formula: ${basicComp.formulaExpression}`,
        rateApplied: 'Formula',
        evaluatedAmount: basicVal,
        isEligible: true,
        notes: res.error,
        formula: `fx: ${basicComp.formulaExpression}`,
        explanation: `Formula evaluated to ${formatINR(basicVal)}`,
      });
    } else {
      // Percentage calculation (Requirement 2: Do not allow Basic to use Gross in Component-Driven mode)
      if (mode === 'fixed_target') {
        const pct = basicComp.percentage || 50;
        basicVal = roundPaise((targetGross * pct) / 100);
        recordBreakdown(basicComp, {
          componentCode: 'BASIC',
          componentName: basicComp.name,
          category: 'earning',
          calculationType: 'percentage',
          baseAmount: targetGross,
          baseDescription: `Target Gross (${formatINR(targetGross)})`,
          rateApplied: `${pct}%`,
          evaluatedAmount: basicVal,
          isEligible: true,
          formula: `${pct}% of Target Gross (${formatINR(targetGross)})`,
          explanation: `${pct}% of Target Gross ${formatINR(targetGross)} = ${formatINR(basicVal)}`,
        });
      } else {
        // Component-Driven Mode: Basic cannot use Gross as base (prevent circular dependency)
        if (basicComp.baseComponentCode === 'GROSS') {
          basicVal = roundPaise(basicComp.amount || 0);
          recordBreakdown(basicComp, {
            componentCode: 'BASIC',
            componentName: basicComp.name,
            category: 'earning',
            calculationType: 'fixed',
            baseAmount: basicVal,
            baseDescription: 'Fixed Amount (Gross forbidden in Component-Driven)',
            rateApplied: formatINR(basicVal),
            evaluatedAmount: basicVal,
            isEligible: true,
            formula: `Fixed: ${formatINR(basicVal)}`,
            explanation: `Basic Salary: ${formatINR(basicVal)} (Gross base forbidden in Component-Driven mode)`,
            notes: 'Gross base not permitted in Component-Driven mode. Using fixed amount.',
          });
        } else {
          const pct = basicComp.percentage || 50;
          const base = basicComp.amount || 0;
          basicVal = roundPaise((base * pct) / 100);
          recordBreakdown(basicComp, {
            componentCode: 'BASIC',
            componentName: basicComp.name,
            category: 'earning',
            calculationType: 'percentage',
            baseAmount: base,
            baseDescription: `Independent Base (${formatINR(base)})`,
            rateApplied: `${pct}%`,
            evaluatedAmount: basicVal,
            isEligible: true,
            formula: `${pct}% of Independent Base (${formatINR(base)})`,
            explanation: `${pct}% of ${formatINR(base)} = ${formatINR(basicVal)}`,
          });
        }
      }
    }
  }

  // Dearness Allowance (DA) pass
  const daComp = earnings.find((c) => c.code === 'DA');
  if (daComp && daComp.isActive) {
    if (daComp.calculationType === 'fixed') {
      daVal = roundPaise(daComp.amount || 0);
      recordBreakdown(daComp, {
        componentCode: 'DA',
        componentName: daComp.name,
        category: 'earning',
        calculationType: 'fixed',
        baseAmount: daVal,
        baseDescription: 'Fixed Amount',
        rateApplied: formatINR(daVal),
        evaluatedAmount: daVal,
        isEligible: true,
        formula: `Fixed: ${formatINR(daVal)}`,
        explanation: `Fixed DA: ${formatINR(daVal)}`,
      });
    } else if (daComp.calculationType === 'formula' && daComp.formulaExpression) {
      const res = evaluateFormula(daComp.formulaExpression, { BASIC: basicVal, TARGET_GROSS: targetGross });
      daVal = res.success ? roundPaise(res.value) : 0;
      recordBreakdown(daComp, {
        componentCode: 'DA',
        componentName: daComp.name,
        category: 'earning',
        calculationType: 'formula',
        baseAmount: basicVal,
        baseDescription: `Formula: ${daComp.formulaExpression}`,
        rateApplied: 'Formula',
        evaluatedAmount: daVal,
        isEligible: true,
        formula: `fx: ${daComp.formulaExpression}`,
        explanation: `Formula evaluated to ${formatINR(daVal)}`,
      });
    } else {
      const pct = daComp.percentage || 0;
      let base = basicVal;
      let baseDesc = `Basic (${formatINR(basicVal)})`;
      if (daComp.baseComponentCode === 'GROSS') {
        if (mode === 'fixed_target') {
          base = targetGross;
          baseDesc = `Target Gross (${formatINR(targetGross)})`;
        } else {
          base = 0;
          baseDesc = 'Gross (Forbidden in Component-Driven)';
        }
      }
      daVal = roundPaise((base * pct) / 100);
      recordBreakdown(daComp, {
        componentCode: 'DA',
        componentName: daComp.name,
        category: 'earning',
        calculationType: 'percentage',
        baseAmount: base,
        baseDescription: baseDesc,
        rateApplied: `${pct}%`,
        evaluatedAmount: daVal,
        isEligible: true,
        formula: `${pct}% of ${daComp.baseComponentCode === 'GROSS' && mode === 'fixed_target' ? 'Target Gross' : 'Basic'} (${formatINR(base)})`,
        explanation: `${pct}% of ${formatINR(base)} = ${formatINR(daVal)}`,
      });
    }
  }

  // Dictionary of resolved variables for custom formulas & percentage dependencies
  const resolvedEarningsMap: Record<string, number> = {
    BASIC: basicVal,
    DA: daVal,
    BASIC_DA: roundPaise(basicVal + daVal),
    TARGET_GROSS: targetGross,
    GROSS: mode === 'fixed_target' ? targetGross : 0,
  };

  // Evaluate other active earnings
  const computedEarnings: SalaryComponentConfig[] = earnings.map((c) => {
    if (!c.isActive) {
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'earning',
        calculationType: c.calculationType,
        baseAmount: 0,
        baseDescription: 'Component is Disabled',
        rateApplied: '0%',
        evaluatedAmount: 0,
        isEligible: false,
        notes: 'Disabled',
        formula: '0 (Disabled)',
        explanation: `${c.name} is disabled`,
      });
      return { ...c, amount: 0 };
    }

    if (c.code === 'BASIC') return { ...c, amount: basicVal };
    if (c.code === 'DA') return { ...c, amount: daVal };

    // Requirement 8: Overtime Earnings must be calculated using approved OT rules and attendance data,
    // not treated as a normal fixed monthly allowance.
    if (c.code === 'OT_EARNING' || c.code === 'OVERTIME') {
      const divisorDays =
        policy.payableDayFormula === 'standard_26'
          ? 26
          : policy.payableDayFormula === 'standard_30'
          ? 30
          : policy.payableDayFormula === 'working_days_only'
          ? policy.standardWorkDaysPerMonth || 26
          : 30;
      const stdHours = policy.otStandardHoursPerDay || 8;
      const otMultiplier = policy.otRateMultiplier || 1.5;

      // Base gross package for OT hourly calculation (sum of active non-OT earnings)
      const nonOtGross = earnings
        .filter(
          (comp) =>
            comp.isActive &&
            comp.isIncludedInGross &&
            comp.code !== 'OT_EARNING' &&
            comp.code !== 'OVERTIME'
        )
        .reduce(
          (sum, comp) =>
            sum +
            (resolvedEarningsMap[comp.code] ??
              (comp.calculationType === 'fixed' ? comp.amount || 0 : 0)),
          0
        );
      const basePackage =
        mode === 'fixed_target' && targetGross > 0 ? targetGross : nonOtGross;
      const perDay = basePackage > 0 ? basePackage / divisorDays : 0;
      const normalHourly = perDay / stdHours;
      const otHourlyRate = roundPaise(normalHourly * otMultiplier);

      const simOtHours = options.attendanceInput?.otHours ?? 0;
      const otAmt = roundPaise(simOtHours * otHourlyRate);

      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'earning',
        calculationType: 'formula',
        baseAmount: otHourlyRate,
        baseDescription: `Approved OT Rate: ${formatINR(otHourlyRate)}/hr`,
        rateApplied: `${otMultiplier}x hourly`,
        evaluatedAmount: otAmt,
        isEligible: true,
        formula: `(Gross ÷ ${divisorDays}d ÷ ${stdHours}h) × ${otMultiplier}x × OT Hours`,
        explanation: simOtHours > 0
          ? `OT Pay: ${simOtHours} hrs × ${formatINR(otHourlyRate)}/hr = ${formatINR(otAmt)}`
          : `Approved OT Rate: ${formatINR(otHourlyRate)}/hr (Derived from attendance OT hours)`,
        notes: 'Overtime is attendance-driven variable pay, calculated using approved company OT policy.',
      });
      return { ...c, amount: otAmt, calculationType: 'formula' };
    }

    // Fixed calculation
    if (c.calculationType === 'fixed') {
      const amt = roundPaise(c.amount || 0);
      resolvedEarningsMap[c.code] = amt;
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'earning',
        calculationType: 'fixed',
        baseAmount: amt,
        baseDescription: 'Fixed Amount',
        rateApplied: formatINR(amt),
        evaluatedAmount: amt,
        isEligible: true,
        formula: `Fixed: ${formatINR(amt)}`,
        explanation: `Fixed ${c.name}: ${formatINR(amt)}`,
      });
      return { ...c, amount: amt };
    }

    // Formula calculation
    if (c.calculationType === 'formula' && c.formulaExpression) {
      const res = evaluateFormula(c.formulaExpression, resolvedEarningsMap);
      const amt = res.success ? roundPaise(res.value) : 0;
      resolvedEarningsMap[c.code] = amt;
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'earning',
        calculationType: 'formula',
        baseAmount: resolvedEarningsMap['BASIC'] || 0,
        baseDescription: `Formula: ${c.formulaExpression}`,
        rateApplied: 'Custom Formula',
        evaluatedAmount: amt,
        isEligible: true,
        notes: res.error,
        formula: `fx: ${c.formulaExpression}`,
        explanation: `Formula evaluated to ${formatINR(amt)}`,
      });
      return { ...c, amount: amt };
    }

    // Percentage calculation
    let base = basicVal;
    let baseDesc = `Basic (${formatINR(basicVal)})`;
    if (c.baseComponentCode === 'DA') {
      base = daVal;
      baseDesc = `DA (${formatINR(daVal)})`;
    } else if (c.baseComponentCode === 'BASIC_DA') {
      base = roundPaise(basicVal + daVal);
      baseDesc = `Basic+DA (${formatINR(base)})`;
    } else if (c.baseComponentCode === 'GROSS' || c.baseComponentCode === 'TARGET_GROSS') {
      if (mode === 'fixed_target') {
        base = targetGross;
        baseDesc = `Target Gross (${formatINR(targetGross)})`;
      } else {
        base = 0;
        baseDesc = 'Gross (Forbidden in Component-Driven)';
      }
    } else if (c.baseComponentCode && resolvedEarningsMap[c.baseComponentCode] !== undefined) {
      base = resolvedEarningsMap[c.baseComponentCode];
      baseDesc = `${c.baseComponentCode} (${formatINR(base)})`;
    }

    const pct = c.percentage || 0;
    const amt = roundPaise((base * pct) / 100);
    resolvedEarningsMap[c.code] = amt;
    recordBreakdown(c, {
      componentCode: c.code,
      componentName: c.name,
      category: 'earning',
      calculationType: 'percentage',
      baseAmount: base,
      baseDescription: baseDesc,
      rateApplied: `${pct}%`,
      evaluatedAmount: amt,
      isEligible: true,
      formula: `${pct}% of ${c.baseComponentCode === 'GROSS' && mode === 'fixed_target' ? 'Target Gross' : (c.baseComponentCode || 'Basic')} (${formatINR(base)})`,
      explanation: `${pct}% of ${formatINR(base)} = ${formatINR(amt)}`,
    });
    return { ...c, amount: amt };
  });

  // CRITICAL REQUIREMENT 7: Never silently change component values to force a gross match.
  // autoBalanceSpecial is strictly opt-in for legacy tests only and never executed in UI workflows.
  if (options.autoBalanceSpecial === true && targetGross > 0) {
    const specialIndex = computedEarnings.findIndex((c) => c.code === 'SPECIAL' && c.isActive);
    if (specialIndex >= 0) {
      const otherGrossSum = computedEarnings
        .filter(
          (c, idx) =>
            idx !== specialIndex &&
            c.code !== 'OTHER_ALLOWANCE' &&
            c.code !== 'OT_EARNING' &&
            !c.id.startsWith('custom_') &&
            c.isActive &&
            c.isIncludedInGross
        )
        .reduce((acc, curr) => acc + (curr.amount || 0), 0);
      const balancedSpecial = roundPaise(Math.max(0, targetGross - otherGrossSum));
      computedEarnings[specialIndex] = { ...computedEarnings[specialIndex], amount: balancedSpecial };
      resolvedEarningsMap['SPECIAL'] = balancedSpecial;
    }
  }

  // Calculate Total Gross Salary (sum of active earnings included in gross)
  const grossSalary = roundPaise(
    computedEarnings
      .filter((c) => c.isActive && c.isIncludedInGross)
      .reduce((acc, curr) => acc + (curr.amount || 0), 0)
  );

  resolvedEarningsMap['GROSS'] = grossSalary;
  const targetGrossDifference = mode === 'fixed_target' ? roundPaise(grossSalary - targetGross) : 0;

  // Base values for deductions and employer contributions
  const baseValues = {
    basic: basicVal,
    da: daVal,
    basicDa: roundPaise(basicVal + daVal),
    grossSalary,
    targetGross,
  };

  // ─────────────────────────────────────────────────────────
  // Step 2: Dynamic Employee Deductions Calculation
  // ─────────────────────────────────────────────────────────
  const computedDeductions: SalaryComponentConfig[] = deductions.map((c) => {
    if (!c.isActive) {
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'deduction',
        calculationType: c.calculationType,
        baseAmount: 0,
        baseDescription: 'Disabled',
        rateApplied: '0%',
        evaluatedAmount: 0,
        isEligible: false,
        notes: 'Deduction is inactive',
        formula: '0 (Disabled)',
        explanation: `${c.name} is disabled`,
      });
      return { ...c, amount: 0 };
    }

    // Check statutory eligibility enabled flag
    if (c.isStatutory && c.statutoryEligibility?.enabled === false) {
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'deduction',
        calculationType: c.calculationType,
        baseAmount: 0,
        baseDescription: 'Statutory rule disabled',
        rateApplied: '0%',
        evaluatedAmount: 0,
        isEligible: false,
        notes: 'Statutory eligibility is toggled OFF',
        formula: 'Exempt / Toggled Off',
        explanation: 'Statutory rule is disabled for this employee',
      });
      return { ...c, amount: 0 };
    }

    // Professional Tax slab lookup
    if (c.code === 'PT' && policy.ptSlabs && policy.ptSlabs.length > 0 && c.calculationType === 'fixed' && (c.amount === 0 || !c.amount)) {
      const slab = policy.ptSlabs.find((s) => grossSalary >= s.minGross && grossSalary <= s.maxGross);
      const ptAmt = slab ? slab.amount : 200;
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'deduction',
        calculationType: 'fixed',
        baseAmount: grossSalary,
        baseDescription: slab ? `PT Slab (${formatINR(slab.minGross)} - ${formatINR(slab.maxGross)})` : 'Default PT Slab',
        rateApplied: formatINR(ptAmt),
        evaluatedAmount: ptAmt,
        isEligible: ptAmt > 0,
        formula: `PT Slab on Gross ${formatINR(grossSalary)}`,
        explanation: `Applicable state tax slab: ${formatINR(ptAmt)}`,
      });
      return { ...c, amount: ptAmt };
    }

    // EPF deduction check
    if (c.code === 'EPF') {
      let base = roundPaise(basicVal + daVal);
      const ceiling = c.statutoryEligibility?.wageCeiling ?? policy.pfWageCeiling ?? 15000;
      const applyCeiling = c.statutoryEligibility?.applyCeilingCap ?? true;
      let notes = '12% on Basic+DA';
      if (applyCeiling && base > ceiling) {
        base = ceiling;
        notes = `12% capped at ₹${ceiling.toLocaleString('en-IN')} wage ceiling`;
      }
      const pct = c.percentage || policy.pfEmployeePercent || 12;
      const amt = roundPaise((base * pct) / 100);
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'deduction',
        calculationType: 'percentage',
        baseAmount: base,
        baseDescription: applyCeiling ? `Capped Base (Max ${formatINR(ceiling)})` : 'Basic + DA',
        rateApplied: `${pct}%`,
        evaluatedAmount: amt,
        isEligible: true,
        notes,
        formula: applyCeiling && roundPaise(basicVal + daVal) > ceiling ? `12% of ₹${ceiling.toLocaleString('en-IN')} ceiling` : `12% of Basic+DA`,
        explanation: notes,
      });
      return { ...c, amount: amt };
    }

    // ESI deduction check
    if (c.code === 'ESI') {
      const limit = c.statutoryEligibility?.wageCeiling ?? policy.esiWageLimit ?? 21000;
      if (grossSalary > limit) {
        recordBreakdown(c, {
          componentCode: c.code,
          componentName: c.name,
          category: 'deduction',
          calculationType: 'percentage',
          baseAmount: grossSalary,
          baseDescription: `Gross (${formatINR(grossSalary)}) exceeds limit (${formatINR(limit)})`,
          rateApplied: '0%',
          evaluatedAmount: 0,
          isEligible: false,
          notes: `ESI Exempt: Gross exceeds ${formatINR(limit)} statutory ceiling`,
          formula: `Gross > ₹${limit.toLocaleString('en-IN')} limit (Exempt)`,
          explanation: `Gross ${formatINR(grossSalary)} exceeds ₹${limit.toLocaleString('en-IN')} ceiling (Exempt: ₹0.00)`,
        });
        return { ...c, amount: 0 };
      }
      const pct = c.percentage || policy.esiEmployeePercent || 0.75;
      const amt = roundPaise((grossSalary * pct) / 100);
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'deduction',
        calculationType: 'percentage',
        baseAmount: grossSalary,
        baseDescription: `Gross Salary (${formatINR(grossSalary)} ≤ ${formatINR(limit)})`,
        rateApplied: `${pct}%`,
        evaluatedAmount: amt,
        isEligible: true,
        notes: 'ESI Eligible',
        formula: `${pct}% of Gross`,
        explanation: `${pct}% of ${formatINR(grossSalary)} = ${formatINR(amt)}`,
      });
      return { ...c, amount: amt };
    }

    // Custom or formula deduction
    if (c.calculationType === 'formula' && c.formulaExpression) {
      const res = evaluateFormula(c.formulaExpression, { ...resolvedEarningsMap, GROSS: grossSalary });
      const amt = res.success ? roundPaise(res.value) : 0;
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'deduction',
        calculationType: 'formula',
        baseAmount: grossSalary,
        baseDescription: `Formula: ${c.formulaExpression}`,
        rateApplied: 'Custom Formula',
        evaluatedAmount: amt,
        isEligible: true,
        notes: res.error,
        formula: `fx: ${c.formulaExpression}`,
        explanation: `Formula evaluated to ${formatINR(amt)}`,
      });
      return { ...c, amount: amt };
    }

    const calculatedAmt = calculateComponentAmount(c, baseValues, policy);
    recordBreakdown(c, {
      componentCode: c.code,
      componentName: c.name,
      category: 'deduction',
      calculationType: c.calculationType,
      baseAmount: c.calculationType === 'fixed' ? (c.amount || 0) : grossSalary,
      baseDescription: c.calculationType === 'fixed' ? 'Fixed Amount' : `${c.baseComponentCode || 'Gross'}`,
      rateApplied: c.calculationType === 'fixed' ? formatINR(calculatedAmt) : `${c.percentage}%`,
      evaluatedAmount: calculatedAmt,
      isEligible: true,
      formula: c.calculationType === 'fixed' ? formatINR(calculatedAmt) : `${c.percentage}% of ${c.baseComponentCode || 'Gross'}`,
      explanation: `Calculated deduction: ${formatINR(calculatedAmt)}`,
    });
    return { ...c, amount: calculatedAmt };
  });

  const totalDeductions = roundPaise(
    computedDeductions
      .filter((c) => c.isActive)
      .reduce((acc, curr) => acc + (curr.amount || 0), 0)
  );

  // ─────────────────────────────────────────────────────────
  // Step 3: Dynamic Employer Contributions Calculation
  // ─────────────────────────────────────────────────────────
  const computedEmployerContributions: SalaryComponentConfig[] = employerContributions.map((c) => {
    if (!c.isActive) {
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'employer_contribution',
        calculationType: c.calculationType,
        baseAmount: 0,
        baseDescription: 'Disabled',
        rateApplied: '0%',
        evaluatedAmount: 0,
        isEligible: false,
        notes: 'Contribution is inactive',
        formula: '0 (Disabled)',
        explanation: `${c.name} is disabled`,
      });
      return { ...c, amount: 0 };
    }

    // Employer PF
    if (c.code === 'EMPLOYER_PF') {
      let base = roundPaise(basicVal + daVal);
      const ceiling = c.statutoryEligibility?.wageCeiling ?? policy.pfWageCeiling ?? 15000;
      const applyCeiling = c.statutoryEligibility?.applyCeilingCap ?? true;
      let notes = '12% Employer PF on Basic+DA';
      if (applyCeiling && base > ceiling) {
        base = ceiling;
        notes = `12% capped at ₹${ceiling.toLocaleString('en-IN')} wage ceiling`;
      }
      const pct = c.percentage || policy.pfEmployerPercent || 12;
      const amt = roundPaise((base * pct) / 100);
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'employer_contribution',
        calculationType: 'percentage',
        baseAmount: base,
        baseDescription: applyCeiling ? `Capped Base (Max ${formatINR(ceiling)})` : 'Basic + DA',
        rateApplied: `${pct}%`,
        evaluatedAmount: amt,
        isEligible: true,
        notes,
        formula: applyCeiling && roundPaise(basicVal + daVal) > ceiling ? `12% of ₹${ceiling.toLocaleString('en-IN')} ceiling` : `12% of Basic+DA`,
        explanation: notes,
      });
      return { ...c, amount: amt };
    }

    // Employer ESI
    if (c.code === 'EMPLOYER_ESI') {
      const limit = c.statutoryEligibility?.wageCeiling ?? policy.esiWageLimit ?? 21000;
      if (grossSalary > limit) {
        recordBreakdown(c, {
          componentCode: c.code,
          componentName: c.name,
          category: 'employer_contribution',
          calculationType: 'percentage',
          baseAmount: grossSalary,
          baseDescription: `Gross exceeds limit (${formatINR(limit)})`,
          rateApplied: '0%',
          evaluatedAmount: 0,
          isEligible: false,
          notes: 'ESI Exempt (Gross > ₹21,000)',
          formula: `Gross > ₹${limit.toLocaleString('en-IN')} limit (Exempt)`,
          explanation: `Gross ${formatINR(grossSalary)} exceeds ₹${limit.toLocaleString('en-IN')} ceiling (Exempt: ₹0.00)`,
        });
        return { ...c, amount: 0 };
      }
      const pct = c.percentage || policy.esiEmployerPercent || 3.25;
      const amt = roundPaise((grossSalary * pct) / 100);
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'employer_contribution',
        calculationType: 'percentage',
        baseAmount: grossSalary,
        baseDescription: `Gross Salary (${formatINR(grossSalary)})`,
        rateApplied: `${pct}%`,
        evaluatedAmount: amt,
        isEligible: true,
        notes: 'Employer ESI (3.25%)',
        formula: `${pct}% of Gross`,
        explanation: `${pct}% of ${formatINR(grossSalary)} = ${formatINR(amt)}`,
      });
      return { ...c, amount: amt };
    }

    // Formula contribution
    if (c.calculationType === 'formula' && c.formulaExpression) {
      const res = evaluateFormula(c.formulaExpression, { ...resolvedEarningsMap, GROSS: grossSalary });
      const amt = res.success ? roundPaise(res.value) : 0;
      recordBreakdown(c, {
        componentCode: c.code,
        componentName: c.name,
        category: 'employer_contribution',
        calculationType: 'formula',
        baseAmount: grossSalary,
        baseDescription: `Formula: ${c.formulaExpression}`,
        rateApplied: 'Custom Formula',
        evaluatedAmount: amt,
        isEligible: true,
        notes: res.error,
        formula: `fx: ${c.formulaExpression}`,
        explanation: `Formula evaluated to ${formatINR(amt)}`,
      });
      return { ...c, amount: amt };
    }

    const calculatedAmt = calculateComponentAmount(c, baseValues, policy);
    recordBreakdown(c, {
      componentCode: c.code,
      componentName: c.name,
      category: 'employer_contribution',
      calculationType: c.calculationType,
      baseAmount: c.calculationType === 'fixed' ? (c.amount || 0) : grossSalary,
      baseDescription: c.calculationType === 'fixed' ? 'Fixed Amount' : `${c.baseComponentCode || 'Gross'}`,
      rateApplied: c.calculationType === 'fixed' ? formatINR(calculatedAmt) : `${c.percentage}%`,
      evaluatedAmount: calculatedAmt,
      isEligible: true,
      formula: c.calculationType === 'fixed' ? formatINR(calculatedAmt) : `${c.percentage}% of ${c.baseComponentCode || 'Gross'}`,
      explanation: `Contribution amount: ${formatINR(calculatedAmt)}`,
    });
    return { ...c, amount: calculatedAmt };
  });

  const totalEmployerContributions = roundPaise(
    computedEmployerContributions
      .filter((c) => c.isActive)
      .reduce((acc, curr) => acc + (curr.amount || 0), 0)
  );

  // Take-Home Net Salary & Employer Cost (CTC)
  const estimatedNetSalary = roundPaise(Math.max(0, grossSalary - totalDeductions));
  const employerCost = roundPaise(grossSalary + totalEmployerContributions);

  // ─────────────────────────────────────────────────────────
  // Step 4: Policy & Attendance Simulation
  // ─────────────────────────────────────────────────────────
  let divisorDays = 30;
  if (policy.payableDayFormula === 'standard_26') divisorDays = 26;
  else if (policy.payableDayFormula === 'standard_30') divisorDays = 30;
  else if (policy.payableDayFormula === 'calendar_days') divisorDays = options.attendanceInput?.daysInMonth || 30;
  else if (policy.payableDayFormula === 'working_days_only') divisorDays = policy.standardWorkDaysPerMonth || 26;

  const perDayRate = roundPaise(divisorDays > 0 ? grossSalary / divisorDays : 0);
  const hoursPerDay = policy.otStandardHoursPerDay || 8;
  const normalHourlyRate = roundPaise(hoursPerDay > 0 ? perDayRate / hoursPerDay : 0);
  const otHourlyRate = roundPaise(normalHourlyRate * (policy.otRateMultiplier || 1.5));

  // Simulation inputs
  const sim = options.attendanceInput || {
    presentDays: divisorDays >= 26 ? 22 : divisorDays,
    absentDays: 0,
    halfDays: 0,
    paidLeaveDays: 0,
    sickLeaveDays: 0,
    casualLeaveDays: 0,
    weeklyOffDays: 4,
    holidayDays: 0,
    lwpDays: 0,
    otHours: 0,
  };

  let payable = sim.presentDays ?? 22;
  payable += (sim.halfDays ?? 0) * (policy.halfDayDeductionRatio ?? 0.5);
  if (policy.paidLeavePaid) payable += sim.paidLeaveDays ?? 0;
  if (policy.sickLeavePaid) payable += sim.sickLeaveDays ?? 0;
  if (policy.casualLeavePaid) payable += sim.casualLeaveDays ?? 0;
  if (policy.weeklyOffPaid) payable += sim.weeklyOffDays ?? 4;
  if (policy.holidayPaid) payable += sim.holidayDays ?? 0;

  payable = Math.min(divisorDays, Math.max(0, roundPaise(payable)));
  const simulatedEarnedGross = roundPaise(Math.min(grossSalary, perDayRate * payable));
  const simulatedOtEarnings = roundPaise((sim.otHours ?? 0) * otHourlyRate);
  const leaveDeductionsAmount = roundPaise(Math.max(0, grossSalary - simulatedEarnedGross));
  const simulatedAdjustedNet = roundPaise(
    Math.max(0, simulatedEarnedGross + simulatedOtEarnings - totalDeductions)
  );

  return {
    grossCalculationMode: mode,
    targetGross,
    targetGrossDifference,
    grossSalary,
    totalEarnings: grossSalary,
    totalDeductions,
    totalEmployerContributions,
    estimatedNetSalary,
    employerCost,
    computedEarnings,
    computedDeductions,
    computedEmployerContributions,
    breakdowns,
    attendanceSimulation: {
      divisorDays,
      perDayRate,
      normalHourlyRate,
      otHourlyRate,
      simulatedPayableDays: payable,
      simulatedEarnedGross,
      simulatedOtEarnings,
      simulatedAdjustedNet,
      leaveDeductionsAmount,
    },
    hasCircularDependency: cycleResult.hasCycle,
    circularDependencyError: cycleResult.error,
  };
}

/**
 * Calculates full salary structure summary:
 * Delegates to centralized calculateDynamicSalaryStructure.
 */
export function calculateSalaryStructureSummary(
  earnings: SalaryComponentConfig[],
  deductions: SalaryComponentConfig[],
  employerContributions: SalaryComponentConfig[],
  policy: CompanySalaryPolicy = DEFAULT_COMPANY_SALARY_POLICY,
  salaryType: SalaryType = 'monthly_fixed',
  targetGross?: number,
  options?: DynamicSalaryCalculationOptions
): {
  grossSalary: number;
  totalDeductions: number;
  estimatedNetSalary: number;
  employerCost: number;
  computedEarnings: SalaryComponentConfig[];
  computedDeductions: SalaryComponentConfig[];
  computedEmployerContributions: SalaryComponentConfig[];
  breakdowns: Record<string, ComponentBreakdown>;
  attendanceSimulation: DynamicSalaryCalculationResult['attendanceSimulation'];
  targetGrossDifference: number;
} {
  const dynamicResult = calculateDynamicSalaryStructure(
    earnings,
    deductions,
    employerContributions,
    policy,
    salaryType,
    {
      targetGross,
      grossCalculationMode:
        options?.grossCalculationMode ?? (targetGross && targetGross > 0 ? 'fixed_target' : 'component_driven'),
      autoBalanceSpecial:
        options?.autoBalanceSpecial ?? (targetGross && targetGross > 0 ? true : false),
      ...options,
    }
  );

  return {
    grossSalary: dynamicResult.grossSalary,
    totalDeductions: dynamicResult.totalDeductions,
    estimatedNetSalary: dynamicResult.estimatedNetSalary,
    employerCost: dynamicResult.employerCost,
    computedEarnings: dynamicResult.computedEarnings,
    computedDeductions: dynamicResult.computedDeductions,
    computedEmployerContributions: dynamicResult.computedEmployerContributions,
    breakdowns: dynamicResult.breakdowns,
    attendanceSimulation: dynamicResult.attendanceSimulation,
    targetGrossDifference: dynamicResult.targetGrossDifference,
  };
}

/**
 * Attendance Linkage (Section 10):
 * Calculates payable days and estimated earned salary based on company attendance policy.
 */
export function calculateAttendanceImpact(
  structure: SalaryStructureRecord,
  policy: CompanySalaryPolicy,
  monthlyAttendance: {
    presentDays: number;
    absentDays: number;
    halfDays: number;
    paidLeaveDays: number;
    sickLeaveDays: number;
    casualLeaveDays: number;
    weeklyOffDays: number;
    holidayDays: number;
    lwpDays: number;
    otHours: number;
  },
  daysInMonth = 30
): {
  payableDays: number;
  earnedGross: number;
  otEarnings: number;
  attendanceAdjustedNet: number;
  divisorDays: number;
} {
  // Determine standard divisor days based on company policy
  let divisorDays = 30;
  if (policy.payableDayFormula === 'standard_26') {
    divisorDays = 26;
  } else if (policy.payableDayFormula === 'standard_30') {
    divisorDays = 30;
  } else if (policy.payableDayFormula === 'calendar_days') {
    divisorDays = daysInMonth;
  } else if (policy.payableDayFormula === 'working_days_only') {
    divisorDays = policy.standardWorkDaysPerMonth || 26;
  }

  // Calculate Payable Days based on company policy
  let payable = monthlyAttendance.presentDays;
  payable += monthlyAttendance.halfDays * (policy.halfDayDeductionRatio ?? 0.5);

  if (policy.paidLeavePaid) payable += monthlyAttendance.paidLeaveDays;
  if (policy.sickLeavePaid) payable += monthlyAttendance.sickLeaveDays;
  if (policy.casualLeavePaid) payable += monthlyAttendance.casualLeaveDays;
  if (policy.weeklyOffPaid) payable += monthlyAttendance.weeklyOffDays;
  if (policy.holidayPaid) payable += monthlyAttendance.holidayDays;

  // LWP and Absent are not payable
  payable = Math.min(divisorDays, Math.max(0, roundPaise(payable)));

  // Calculate Earned Gross based on attendance
  const perDayGross = roundPaise(structure.grossSalary / divisorDays);
  const earnedGross = roundPaise(Math.min(structure.grossSalary, perDayGross * payable));

  // Overtime Calculation based on company policy
  const hoursPerDay = policy.otStandardHoursPerDay || 8;
  const normalHourlyRate = perDayGross / hoursPerDay;
  const otEarnings = roundPaise(monthlyAttendance.otHours * normalHourlyRate * (policy.otRateMultiplier || 1.5));

  // Estimated attendance-adjusted net (deducting proportional employee deductions or standard deductions)
  const attendanceAdjustedNet = roundPaise(
    Math.max(0, earnedGross + otEarnings - structure.totalDeductions)
  );

  return {
    payableDays: payable,
    earnedGross,
    otEarnings,
    attendanceAdjustedNet,
    divisorDays,
  };
}

/**
 * Validation helper: Validates a salary structure input before saving or approval.
 */
export function validateSalaryStructure(
  data: Partial<SalaryStructureRecord>,
  existingCompanyEmployeeIds?: string[]
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!data.companyId || !data.companyName) {
    errors.push('Company selection is mandatory.');
  }

  if (!data.employeeId || !data.employeeName) {
    errors.push('Employee selection is mandatory.');
  }

  if (existingCompanyEmployeeIds && data.employeeId) {
    if (!existingCompanyEmployeeIds.includes(data.employeeId)) {
      errors.push(
        `Cross-company violation: Employee ${data.employeeName} does not belong to company ${data.companyName}.`
      );
    }
  }

  if (!data.salaryType) {
    errors.push('Salary type is mandatory.');
  }

  if (!data.effectiveFrom) {
    errors.push('Effective Date is mandatory.');
  }

  if (data.grossSalary !== undefined && data.grossSalary < 0) {
    errors.push('Gross salary cannot be negative.');
  }

  if (data.totalDeductions !== undefined && data.totalDeductions < 0) {
    errors.push('Total deductions cannot be negative.');
  }

  // Requirement 9: Prevent circular formula and base dependencies before saving
  if (data.earnings && data.earnings.length > 0) {
    const cycleRes = detectCircularDependencies(
      data.earnings,
      data.grossCalculationMode || 'component_driven'
    );
    if (cycleRes.hasCycle && cycleRes.error) {
      errors.push(cycleRes.error);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
