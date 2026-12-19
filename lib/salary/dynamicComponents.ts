/**
 * Dynamic Salary Component Registry & Formula Helpers
 * Single source of truth for per-employee configured salary components,
 * visibility rules, and Variable Transport / Washing Allowance earned formulas.
 */

export type EarningComponentCode =
  | 'basic'
  | 'da'
  | 'hra'
  | 'variable_transport'
  | 'washing_allowance'
  | 'other_allowance'
  | 'el_wages'
  | 'conveyance';

export interface EarningComponentMeta {
  code: EarningComponentCode;
  label: string;
  shortLabel: string;
  earnedLabel: string;
  sortOrder: number;
  formulaHint: string;
}

export const EARNING_COMPONENT_CATALOG: EarningComponentMeta[] = [
  {
    code: 'basic',
    label: 'Basic',
    shortLabel: 'Basic',
    earnedLabel: 'Earned Basic',
    sortOrder: 1,
    formulaHint: 'Prorated by Paid Days / Divisor (or Sched. Working Days)',
  },
  {
    code: 'da',
    label: 'DA (Dearness Allowance)',
    shortLabel: 'DA',
    earnedLabel: 'Earned DA',
    sortOrder: 2,
    formulaHint: 'Prorated by Paid Days / Divisor (or Sched. Working Days)',
  },
  {
    code: 'hra',
    label: 'HRA (House Rent Allowance)',
    shortLabel: 'HRA',
    earnedLabel: 'Earned HRA',
    sortOrder: 3,
    formulaHint: 'Prorated by Paid Days / Divisor (or Sched. Working Days)',
  },
  {
    code: 'variable_transport',
    label: 'Variable Transport Allowance',
    shortLabel: 'Var. Transport',
    earnedLabel: 'Earned Variable Transport Allowance',
    sortOrder: 4,
    formulaHint: '(Actual Variable Transport / Calendar Days) × Paid Days',
  },
  {
    code: 'washing_allowance',
    label: 'Washing Allowance',
    shortLabel: 'Washing Allow.',
    earnedLabel: 'Earned Washing Allowance',
    sortOrder: 5,
    formulaHint: 'ROUND((Actual Washing Allowance / Calendar Days) × Paid Days, 0)',
  },
  {
    code: 'other_allowance',
    label: 'Other Allowance',
    shortLabel: 'Other Allow.',
    earnedLabel: 'Earned Other Allowance',
    sortOrder: 6,
    formulaHint: 'Monthly overridable / formula-based',
  },
  {
    code: 'el_wages',
    label: 'EL Wages',
    shortLabel: 'EL Wages',
    earnedLabel: 'Earned EL Wages',
    sortOrder: 7,
    formulaHint: 'Prorated by Paid Days / Scheduled Working Days',
  },
  {
    code: 'conveyance',
    label: 'Conveyance Allowance',
    shortLabel: 'Conveyance',
    earnedLabel: 'Earned Conveyance',
    sortOrder: 8,
    formulaHint: 'ROUND((Actual Conveyance / 30) × Paid Days, 0)',
  },
];

export const EARNING_COMPONENT_MAP: Record<EarningComponentCode, EarningComponentMeta> =
  EARNING_COMPONENT_CATALOG.reduce((acc, item) => {
    acc[item.code] = item;
    return acc;
  }, {} as Record<EarningComponentCode, EarningComponentMeta>);

/**
 * Earned Variable Transport Allowance:
 * (Actual Variable Transport Allowance / Calendar Days in Payroll Month) * Total Paid Days
 * Matches Excel `=(G4/31)*J4` using actual calendar days of the month (rounded to paise precision).
 */
export function calculateEarnedVariableTransport(
  actualVariableTransport: number,
  calendarDaysInMonth: number,
  totalPaidDays: number
): number {
  if (
    !Number.isFinite(actualVariableTransport) ||
    !Number.isFinite(calendarDaysInMonth) ||
    !Number.isFinite(totalPaidDays) ||
    actualVariableTransport <= 0 ||
    calendarDaysInMonth <= 0 ||
    totalPaidDays <= 0
  ) {
    return 0;
  }
  const raw = (actualVariableTransport / calendarDaysInMonth) * totalPaidDays;
  return Math.round(raw * 100) / 100;
}

/**
 * Earned Washing Allowance:
 * ROUND((Actual Washing Allowance / Calendar Days in Payroll Month) * Total Paid Days, 0)
 * Matches Excel `=ROUND((H4/31)*J4,0)` using actual calendar days of the month.
 */
export function calculateEarnedWashingAllowance(
  actualWashingAllowance: number,
  calendarDaysInMonth: number,
  totalPaidDays: number
): number {
  if (
    !Number.isFinite(actualWashingAllowance) ||
    !Number.isFinite(calendarDaysInMonth) ||
    !Number.isFinite(totalPaidDays) ||
    actualWashingAllowance <= 0 ||
    calendarDaysInMonth <= 0 ||
    totalPaidDays <= 0
  ) {
    return 0;
  }
  return Math.round((actualWashingAllowance / calendarDaysInMonth) * totalPaidDays);
}

export interface StructureLikeForComponents {
  basic_paise?: number | null;
  da_paise?: number | null;
  hra_paise?: number | null;
  other_allowance_paise?: number | null;
  el_wages_paise?: number | null;
  conveyance_paise?: number | null;
  components?: Array<{
    code: string;
    amount_paise?: number | null;
    amountPaise?: number | null;
    formula_expression?: string | null;
    formulaExpression?: string | null;
  }> | null;
}

/**
 * Resolve which earning component codes are genuinely configured on a salary structure.
 * - New dynamic structures mark configured rows with `formula_expression = 'configured'`
 *   or only insert the selected rows into `salary_structure_components`.
 * - Legacy 5-row structures (basic, da, hra, other_allowance, el_wages) only treat
 *   optional allowances with `amount_paise > 0` as configured so ₹0 unconfigured columns stay hidden.
 */
export function getConfiguredComponentCodes(
  structure: StructureLikeForComponents | null | undefined
): EarningComponentCode[] {
  if (!structure) return [];

  const comps = Array.isArray(structure.components) ? structure.components : [];
  const configured = new Set<EarningComponentCode>();

  const hasExplicitDynamicFlag = comps.some(
    (c) => (c.formula_expression || c.formulaExpression) === 'configured'
  );
  const isCustomSubset = comps.length > 0 && comps.length !== 5;

  for (const c of comps) {
    const code = String(c.code || '').toLowerCase() as EarningComponentCode;
    if (!EARNING_COMPONENT_MAP[code]) continue;
    const amt = Number(c.amount_paise ?? c.amountPaise ?? 0);
    const isExplicit = (c.formula_expression || c.formulaExpression) === 'configured';

    if (hasExplicitDynamicFlag) {
      if (isExplicit || amt > 0) {
        configured.add(code);
      }
    } else if (isCustomSubset) {
      if (amt > 0 || code === 'basic' || code === 'da') {
        configured.add(code);
      }
    } else {
      // Legacy 5-row default insert: only show basic/da or allowances with positive amounts
      if (amt > 0 || code === 'basic' || code === 'da') {
        configured.add(code);
      }
    }
  }

  // Also check direct columns on salary_structures in case components weren't joined
  if (Number(structure.basic_paise || 0) > 0) configured.add('basic');
  if (Number(structure.da_paise || 0) > 0) configured.add('da');
  if (Number(structure.hra_paise || 0) > 0) configured.add('hra');
  if (Number(structure.other_allowance_paise || 0) > 0) configured.add('other_allowance');
  if (Number(structure.el_wages_paise || 0) > 0) configured.add('el_wages');
  if (Number(structure.conveyance_paise || 0) > 0) configured.add('conveyance');

  return EARNING_COMPONENT_CATALOG.map((m) => m.code).filter((code) => configured.has(code));
}

export function getComponentAmountPaise(
  structure: StructureLikeForComponents | null | undefined,
  code: EarningComponentCode
): number {
  if (!structure) return 0;
  const comps = Array.isArray(structure.components) ? structure.components : [];
  const found = comps.find((c) => String(c.code || '').toLowerCase() === code);
  if (found) {
    const val = Number(found.amount_paise ?? found.amountPaise ?? 0);
    if (val > 0) return val;
  }
  switch (code) {
    case 'basic':
      return Number(structure.basic_paise || 0);
    case 'da':
      return Number(structure.da_paise || 0);
    case 'hra':
      return Number(structure.hra_paise || 0);
    case 'other_allowance':
      return Number(structure.other_allowance_paise || 0);
    case 'el_wages':
      return Number(structure.el_wages_paise || 0);
    case 'conveyance':
      return Number(structure.conveyance_paise || 0);
    default:
      return 0;
  }
}

/**
 * Given a list of rows that each carry `configuredComponents?: string[]`,
 * return the union of configured component codes in canonical display order.
 * When no row specifies `configuredComponents`, falls back to checking non-zero amounts.
 */
export function getVisibleComponentCodesFromRows(
  rows: Array<{
    configuredComponents?: string[];
    actualBasic?: number;
    actualDa?: number;
    actualHra?: number;
    actualVariableTransport?: number;
    actualWashingAllowance?: number;
    actualOtherAllowance?: number;
    actualOther?: number;
    actualElWages?: number;
    actualEl?: number;
    actualConveyance?: number;
    earnedBasic?: number | string;
    earnedDa?: number | string;
    earnedHra?: number | string;
    earnedVariableTransport?: number | string;
    earnedWashingAllowance?: number | string;
    earnedOtherAllowance?: number | string;
    earnedOther?: number | string;
    earnedElWages?: number | string;
    earnedEl?: number | string;
    earnedConveyance?: number | string;
  }>
): EarningComponentCode[] {
  const present = new Set<EarningComponentCode>();
  for (const r of rows) {
    if (Array.isArray(r.configuredComponents) && r.configuredComponents.length > 0) {
      for (const code of r.configuredComponents) {
        if (EARNING_COMPONENT_MAP[code as EarningComponentCode]) {
          present.add(code as EarningComponentCode);
        }
      }
      continue;
    }
    if (Number(r.actualBasic || 0) > 0 || Number(r.earnedBasic || 0) > 0) present.add('basic');
    if (Number(r.actualDa || 0) > 0 || Number(r.earnedDa || 0) > 0) present.add('da');
    if (Number(r.actualHra || 0) > 0 || Number(r.earnedHra || 0) > 0) present.add('hra');
    if (Number(r.actualVariableTransport || 0) > 0 || Number(r.earnedVariableTransport || 0) > 0) {
      present.add('variable_transport');
    }
    if (Number(r.actualWashingAllowance || 0) > 0 || Number(r.earnedWashingAllowance || 0) > 0) {
      present.add('washing_allowance');
    }
    if (
      Number(r.actualOtherAllowance || r.actualOther || 0) > 0 ||
      Number(r.earnedOtherAllowance || r.earnedOther || 0) > 0
    ) {
      present.add('other_allowance');
    }
    if (Number(r.actualElWages || r.actualEl || 0) > 0 || Number(r.earnedElWages || r.earnedEl || 0) > 0) {
      present.add('el_wages');
    }
    if (Number(r.actualConveyance || 0) > 0 || Number(r.earnedConveyance || 0) > 0) {
      present.add('conveyance');
    }
  }
  return EARNING_COMPONENT_CATALOG.map((m) => m.code).filter((code) => present.has(code));
}
