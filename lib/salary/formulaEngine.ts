/**
 * Custom Safe Formula Engine for Gowtham Enterprises Payroll ERP
 *
 * Safe mathematical expression tokenizer, parser, and AST evaluator.
 * NEVER uses eval(), new Function(), or arbitrary string execution.
 * Completely sandboxed, deterministic, and decimal-safe.
 */

import { roundPaise } from './calculations';

// ─────────────────────────────────────────────────────────
// AST Node Types
// ─────────────────────────────────────────────────────────

export type ASTNode =
  | { type: 'number'; value: number }
  | { type: 'variable'; name: string }
  | { type: 'unary'; op: '-' | '+'; expr: ASTNode }
  | {
      type: 'binary';
      op: '+' | '-' | '*' | '/' | '%' | '>' | '<' | '>=' | '<=' | '==' | '!=' | 'AND' | 'OR';
      left: ASTNode;
      right: ASTNode;
    }
  | {
      type: 'function';
      name: 'MIN' | 'MAX' | 'IF' | 'ROUND' | 'FLOOR' | 'CEIL' | 'ABS' | 'AND' | 'OR';
      args: ASTNode[];
    };

// ─────────────────────────────────────────────────────────
// Approved Components & Formula Variables Metadata
// ─────────────────────────────────────────────────────────

export const APPROVED_COMPONENTS = [
  'BASIC',
  'DA',
  'HRA',
  'CONVEYANCE',
  'MEDICAL',
  'SPECIAL',
  'OTHER_ALLOWANCE',
  'OT_EARNING',
  'BONUS',
  'INCENTIVES',
  'BASIC_DA',
  'GROSS',
  'TARGET_GROSS',
  'CALENDAR_DAYS',
  'SCHEDULED_DAYS',
  'PAID_DAYS',
  'PRESENT_DAYS',
  'ABSENT_DAYS',
  'HALF_DAYS',
  'OT_HOURS',
  'WEEKLY_OFFS',
  'HOLIDAYS',
  'DIVISOR',
  'DAILY_RATE',
  'HOURLY_RATE',
  'EARNED_BASIC',
  'EARNED_DA',
  'EARNED_GROSS',
  'EARNED_HRA',
  'EARNED_OTHER_ALLOWANCE',
  'EARNED_EL_WAGES',
  'ACTUAL_BASIC',
  'ACTUAL_DA',
  'ACTUAL_BASIC_DA',
  'ACTUAL_HRA',
  'ACTUAL_OTHER_ALLOWANCE',
  'ACTUAL_EL_WAGES',
  'ACTUAL_CONVEYANCE',
  'EARNED_CONVEYANCE',
  'TOTAL_ACTUAL',
  'RATE_PER_DAY',
  'INCENTIVE_RATE_PER_HOUR',
  'INCENTIVE_HOURS',
  'WAGE_BASE',
  'PERCENTAGE_RATE',
  'INCENTIVE_RATE',
  'WORKING_DAYS',
  'PAYABLE_DAYS',
  'SCHEDULED_WORKING_DAYS',
  'SCHEDULED_WEEKLY_OFF_DAYS',
  'BASIC_PLUS_DA',
];

const APPROVED_COMPONENT_LOWER_SET = new Set(APPROVED_COMPONENTS.map((c) => c.toLowerCase()));

export interface FormulaVariableMeta {
  id: string;
  label: string;
  category: 'master' | 'earned' | 'attendance' | 'rates';
  description: string;
  unit: 'INR' | 'INR/hr' | 'days' | 'hours' | 'percentage' | 'number';
  exampleValue: number;
  dataType?: 'currency' | 'integer' | 'decimal' | 'percentage';
  sourceModule?: 'Salary Master' | 'Attendance' | 'Work Calendar' | 'Monthly Earnings' | 'Reference Rates' | 'Formula Config';
  sourceField?: string;
  nullHandling?: string;
  allowedOperations?: Array<'+' | '-' | '*' | '/' | 'compare'>;
  validationRules?: string;
}

export const APPROVED_VARIABLES: FormulaVariableMeta[] = [
  // 1. Contractual Master Salaries (Tab B Baseline)
  {
    id: 'actual_basic',
    label: 'Actual Basic',
    category: 'master',
    description: 'Fixed contractual Basic Pay defined in Employee Salary Master',
    unit: 'INR',
    exampleValue: 15000,
  },
  {
    id: 'actual_da',
    label: 'Actual DA',
    category: 'master',
    description: 'Fixed contractual Dearness Allowance defined in Salary Master',
    unit: 'INR',
    exampleValue: 3000,
  },
  {
    id: 'actual_basic_da',
    label: 'Actual Basic + DA',
    category: 'master',
    description: 'Sum of Actual Basic and Actual DA from Salary Master',
    unit: 'INR',
    exampleValue: 18000,
  },
  {
    id: 'basic_plus_da',
    label: 'Basic + DA',
    category: 'master',
    description: 'Sum of Actual Basic and Actual DA from Salary Master (alias for actual_basic_da)',
    unit: 'INR',
    exampleValue: 18000,
  },
  {
    id: 'actual_hra',
    label: 'Actual HRA',
    category: 'master',
    description: 'Fixed contractual House Rent Allowance defined in Salary Master',
    unit: 'INR',
    exampleValue: 2000,
  },
  {
    id: 'actual_other_allowance',
    label: 'Actual Other Allowance',
    category: 'master',
    description: 'Fixed contractual Other Allowance defined in Salary Master',
    unit: 'INR',
    exampleValue: 1000,
  },
  {
    id: 'actual_el_wages',
    label: 'Actual EL Wages',
    category: 'master',
    description: 'Fixed contractual Earned Leave Wages defined in Salary Master',
    unit: 'INR',
    exampleValue: 500,
  },
  {
    id: 'actual_conveyance',
    label: 'Actual Conveyance',
    category: 'master',
    description: 'Fixed contractual Conveyance Allowance defined in Salary Master',
    unit: 'INR',
    exampleValue: 944,
  },
  {
    id: 'total_actual',
    label: 'Total Actual',
    category: 'master',
    description: 'Sum of all contractual salary components in Salary Master',
    unit: 'INR',
    exampleValue: 21500,
  },
  {
    id: 'rate_per_day',
    label: 'Rate Per Day',
    category: 'master',
    description: 'Contractual reference daily rate from Salary Master (Tab B)',
    unit: 'INR',
    exampleValue: 659,
  },
  {
    id: 'incentive_rate_per_hour',
    label: 'Incentive Rate Per Hour',
    category: 'master',
    description: 'Contractual reference hourly incentive rate from Salary Master (Tab B): (Basic + DA) / Working Days / 8',
    unit: 'INR/hr',
    exampleValue: 71,
  },

  // 2. Monthly Earned Salary Components (Tab D Manual Inputs)
  {
    id: 'earned_basic',
    label: 'Earned Basic',
    category: 'earned',
    description: 'Monthly Earned Basic Pay entered in Tab D',
    unit: 'INR',
    exampleValue: 13000,
  },
  {
    id: 'earned_da',
    label: 'Earned DA',
    category: 'earned',
    description: 'Monthly Earned Dearness Allowance entered in Tab D',
    unit: 'INR',
    exampleValue: 2600,
  },
  {
    id: 'earned_basic_da',
    label: 'Earned Basic + DA',
    category: 'earned',
    description: 'Monthly subtotal of Earned Basic and Earned DA',
    unit: 'INR',
    exampleValue: 15600,
  },
  {
    id: 'earned_hra',
    label: 'Earned HRA',
    category: 'earned',
    description: 'Monthly Earned House Rent Allowance entered in Tab D',
    unit: 'INR',
    exampleValue: 1500,
  },
  {
    id: 'earned_other_allowance',
    label: 'Earned Other Allowance',
    category: 'earned',
    description: 'Monthly Earned Other Allowance entered in Tab D',
    unit: 'INR',
    exampleValue: 1200,
  },
  {
    id: 'earned_el_wages',
    label: 'Earned EL Wages',
    category: 'earned',
    description: 'Monthly Earned EL Wages entered in Tab D',
    unit: 'INR',
    exampleValue: 800,
  },

  // 3. Official Attendance & Working Days Metrics
  {
    id: 'calendar_days',
    label: 'Calendar Days',
    category: 'attendance',
    description: 'Total calendar days in the monthly payroll period (e.g. 30 or 31)',
    unit: 'days',
    exampleValue: 30,
  },
  {
    id: 'scheduled_working_days',
    label: 'Scheduled Working Days',
    category: 'attendance',
    description: 'Calendar Days minus configured Weekly Offs for the month (e.g. 26 in Sep, 27 in Oct)',
    unit: 'days',
    exampleValue: 26,
  },
  {
    id: 'scheduled_weekly_off_days',
    label: 'Scheduled Weekly Offs',
    category: 'attendance',
    description: 'Configured weekly off count in the monthly calendar (e.g. 4 or 5)',
    unit: 'days',
    exampleValue: 4,
    dataType: 'integer',
    sourceModule: 'Work Calendar',
    sourceField: 'company_work_calendar_configs.weekly_off_count',
    nullHandling: 'Defaults to actual Sundays in month',
    allowedOperations: ['+', '-', '*', '/', 'compare'],
    validationRules: '>= 0',
  },
  {
    id: 'payroll_salary_divisor',
    label: 'Payroll Salary Divisor',
    category: 'attendance',
    description: 'Manual proration divisor configured in Work Calendar (e.g. 26 or 30); falls back to Scheduled Working Days',
    unit: 'days',
    exampleValue: 26,
    dataType: 'decimal',
    sourceModule: 'Work Calendar',
    sourceField: 'company_work_calendar_configs.payroll_salary_divisor',
    nullHandling: 'Falls back to scheduled_working_days',
    allowedOperations: ['+', '-', '*', '/', 'compare'],
    validationRules: 'Must be > 0 when used as denominator',
  },
  {
    id: 'working_days',
    label: 'Eligible Working Days',
    category: 'attendance',
    description: 'Total eligible working days in period (P + PH + HD*0.5)',
    unit: 'days',
    exampleValue: 26,
  },
  {
    id: 'payable_days',
    label: 'Payable Days',
    category: 'attendance',
    description: 'Verified Payable Days for payroll disbursement (P + PH + HD*0.5)',
    unit: 'days',
    exampleValue: 26,
  },
  {
    id: 'present_days',
    label: 'Present Days (P)',
    category: 'attendance',
    description: 'Number of full present days worked',
    unit: 'days',
    exampleValue: 25,
  },
  {
    id: 'public_holidays',
    label: 'Public Holidays (PH)',
    category: 'attendance',
    description: 'Paid public holidays credited in the month',
    unit: 'days',
    exampleValue: 1,
  },
  {
    id: 'absent_days',
    label: 'Absent Days (A)',
    category: 'attendance',
    description: 'Unexcused absent days during the month',
    unit: 'days',
    exampleValue: 0,
  },
  {
    id: 'weekly_offs',
    label: 'Weekly Off (WO)',
    category: 'attendance',
    description: 'Designated weekly off days',
    unit: 'days',
    exampleValue: 4,
  },
  {
    id: 'half_days',
    label: 'Half Days (HD)',
    category: 'attendance',
    description: 'Half days worked during the month',
    unit: 'days',
    exampleValue: 0,
  },
  {
    id: 'ot_hours',
    label: 'Eligible Incentive / OT Hours',
    category: 'attendance',
    description: 'Approved overtime and operational incentive hours',
    unit: 'hours',
    exampleValue: 44,
  },
  {
    id: 'incentive_hours',
    label: 'Total Incentive Hours',
    category: 'attendance',
    description: 'Total monthly incentive hours worked (separate from statutory OT)',
    unit: 'hours',
    exampleValue: 44,
  },

  // 4. Rate, Base & Threshold Parameters
  {
    id: 'incentive_rate',
    label: 'Configured Incentive Rate',
    category: 'rates',
    description: 'Hourly incentive compensation rate (₹/hr)',
    unit: 'INR',
    exampleValue: 100,
  },
  {
    id: 'wage_base',
    label: 'Configured Wage Base',
    category: 'rates',
    description: 'Base salary selected for bonus/statutory percentage computations',
    unit: 'INR',
    exampleValue: 15600,
  },
  {
    id: 'percentage_rate',
    label: 'Configured Percentage Rate',
    category: 'rates',
    description: 'Applicable statutory percentage (e.g. 8.33%)',
    unit: 'percentage',
    exampleValue: 8.33,
  },
  {
    id: 'wage_ceiling',
    label: 'Applicable Wage Ceiling',
    category: 'rates',
    description: 'Statutory wage ceiling cap (e.g. ₹7,000 or ₹21,000)',
    unit: 'INR',
    exampleValue: 7000,
  },
];

export const ALLOWED_VARIABLE_IDS = new Set([
  ...APPROVED_VARIABLES.map((v) => v.id),
  ...APPROVED_VARIABLES.map((v) => v.id.toUpperCase()),
]);

const APPROVED_VARIABLE_MAP = new Map<string, FormulaVariableMeta>(
  APPROVED_VARIABLES.map((v) => [v.id.toLowerCase(), v])
);

export const KNOWN_COMPONENT_CODES = new Set([
  'basic',
  'da',
  'hra',
  'other_allowance',
  'el_wages',
  'conveyance',
  'attendance_bonus',
  'incentive',
  'statutory_bonus',
  'actual_basic',
  'actual_da',
  'actual_basic_da',
  'actual_hra',
  'actual_other_allowance',
  'actual_el_wages',
  'actual_conveyance',
  'total_actual',
  'earned_basic',
  'earned_da',
  'earned_basic_da',
  'earned_hra',
  'earned_other_allowance',
  'earned_el_wages',
  'earned_conveyance',
  'calendar_days',
  'payable_days',
  'working_days',
  'BASIC',
  'DA',
  'HRA',
  'OTHER_ALLOWANCE',
  'EL_WAGES',
  'ATTENDANCE_BONUS',
  'INCENTIVE',
  'STATUTORY_BONUS',
  'ACTUAL_BASIC',
  'ACTUAL_DA',
  'ACTUAL_BASIC_DA',
  'ACTUAL_HRA',
  'ACTUAL_OTHER_ALLOWANCE',
  'ACTUAL_EL_WAGES',
  'ACTUAL_CONVEYANCE',
  'EARNED_CONVEYANCE',
  'TOTAL_ACTUAL',
  'EARNED_BASIC',
  'EARNED_DA',
  'EARNED_BASIC_DA',
  'EARNED_HRA',
  'EARNED_OTHER_ALLOWANCE',
  'EARNED_EL_WAGES',
  'CALENDAR_DAYS',
  'PAYABLE_DAYS',
  'WORKING_DAYS',
  'scheduled_working_days',
  'SCHEDULED_WORKING_DAYS',
  'scheduled_weekly_off_days',
  'SCHEDULED_WEEKLY_OFF_DAYS',
  'basic_plus_da',
  'BASIC_PLUS_DA',
  'rate_per_day',
  'RATE_PER_DAY',
  'incentive_rate_per_hour',
  'INCENTIVE_RATE_PER_HOUR',
]);

const VARIABLE_ALIASES: Record<string, string> = {
  'actual basic': 'actual_basic',
  actualbasic: 'actual_basic',
  'actual da': 'actual_da',
  actualda: 'actual_da',
  'actual basic + da': 'actual_basic_da',
  actualbasicda: 'actual_basic_da',
  'actual basic+da': 'actual_basic_da',
  'actual hra': 'actual_hra',
  actualhra: 'actual_hra',
  'actual other allowance': 'actual_other_allowance',
  actualotherallowance: 'actual_other_allowance',
  'actual el wages': 'actual_el_wages',
  actualelwages: 'actual_el_wages',
  'actual conveyance': 'actual_conveyance',
  'actual conveyance allowance': 'actual_conveyance',
  actualconveyance: 'actual_conveyance',
  actual_conveyance: 'actual_conveyance',
  'earned conveyance': 'earned_conveyance',
  'earned conveyance allowance': 'earned_conveyance',
  earnedconveyance: 'earned_conveyance',
  earned_conveyance: 'earned_conveyance',
  'total actual': 'total_actual',
  totalactual: 'total_actual',
  'earned basic': 'earned_basic',
  earnedbasic: 'earned_basic',
  'earned da': 'earned_da',
  earnedda: 'earned_da',
  'earned basic + da': 'earned_basic_da',
  earnedbasicda: 'earned_basic_da',
  'earned basic+da': 'earned_basic_da',
  'earned hra': 'earned_hra',
  earnedhra: 'earned_hra',
  'earned other allowance': 'earned_other_allowance',
  earnedotherallowance: 'earned_other_allowance',
  'earned el wages': 'earned_el_wages',
  earnedelwages: 'earned_el_wages',
  'calendar days': 'calendar_days',
  calendardays: 'calendar_days',
  period: 'calendar_days',
  'working days': 'working_days',
  workingdays: 'working_days',
  'eligible working days': 'working_days',
  'payable days': 'payable_days',
  'pay days': 'payable_days',
  pay_days: 'payable_days',
  paydays: 'payable_days',
  payabledays: 'payable_days',
  'present days': 'present_days',
  'present days (p)': 'present_days',
  presentdays: 'present_days',
  'public holidays': 'public_holidays',
  'public holidays (ph)': 'public_holidays',
  publicholidays: 'public_holidays',
  'weekly offs': 'weekly_offs',
  'weekly off': 'weekly_offs',
  'weekly off (wo)': 'weekly_offs',
  'weekly offs (wo)': 'weekly_offs',
  weeklyoffs: 'weekly_offs',
  'half days': 'half_days',
  'half day': 'half_days',
  'half days (hd)': 'half_days',
  halfdays: 'half_days',
  'absent days': 'absent_days',
  'absent days (a)': 'absent_days',
  absentdays: 'absent_days',
  'ot hours': 'ot_hours',
  othours: 'ot_hours',
  'overtime hours': 'ot_hours',
  'total incentive hours': 'incentive_hours',
  total_incentive_hours: 'incentive_hours',
  totalincentivehours: 'incentive_hours',
  'incentive hours': 'incentive_hours',
  incentivehours: 'incentive_hours',
  incentive_hours: 'incentive_hours',
  'eligible incentive hours': 'incentive_hours',
  'incentive rate per hour': 'incentive_rate_per_hour',
  'incentive rate hr': 'incentive_rate_per_hour',
  'incentive rate': 'incentive_rate_per_hour',
  incentiverate: 'incentive_rate_per_hour',
  'hourly incentive rate': 'incentive_rate_per_hour',
  incentive_rate_per_hour: 'incentive_rate_per_hour',
  incentive_rate_hr: 'incentive_rate_per_hour',
  incentive_rate: 'incentive_rate_per_hour',
  'configured incentive rate': 'incentive_rate_per_hour',
  'percentage rate': 'percentage_rate',
  percentagerate: 'percentage_rate',
  'configured percentage': 'percentage_rate',
  'wage base': 'wage_base',
  wagebase: 'wage_base',
  'configured wage base': 'wage_base',
  'eligible wage base': 'wage_base',
  'configured eligible wage base': 'wage_base',
  'wage ceiling': 'wage_ceiling',
  wageceiling: 'wage_ceiling',
  'applicable wage ceiling': 'wage_ceiling',
  'rate per day': 'rate_per_day',
  'rate perday': 'rate_per_day',
  rateperday: 'rate_per_day',
  'daily rate': 'rate_per_day',
  dailyrate: 'rate_per_day',
  rate_per_day: 'rate_per_day',
};

export interface FormulaCondition {
  id: string;
  field: string;
  operator: '>=' | '<=' | '>' | '<' | '==' | '!=';
  value: number;
}

export interface BonusConfig {
  percentageRate: number;
  wageBase: 'earned_basic_da' | 'actual_basic_da' | 'earned_basic' | 'custom';
  customWageBaseFormula?: string;
  eligibilityConditions: FormulaCondition[];
  effectiveFrom?: string;
  effectiveTo?: string;
  wageCeilingPaise?: number | null;
  roundingRule: 'nearest' | 'up' | 'down' | 'none' | '2dp';
  allowOverride: boolean;
}

export interface ComponentFormulaDefinition {
  formulaName: string;
  formulaText: string;
  description?: string;
  variables: string[];
  bonusConfig?: BonusConfig;
  roundingRule?: 'nearest' | 'up' | 'down' | 'none' | '2dp';
  rateMultiplier?: number;
}

export interface FormulaEvaluationContext {
  [key: string]: number | undefined;
}

// ─────────────────────────────────────────────────────────
// Global Human-Readable Formula Expression Normalizer & Formatter
// ─────────────────────────────────────────────────────────

const MAX_FORMULA_CACHE_SIZE = 512;

function getBoundedCache<T>(cache: Map<string, T>, key: string): T | undefined {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key) as T;
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_FORMULA_CACHE_SIZE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
}

const PHRASE_MAPPINGS: Array<[string, string]> = [
  ['scheduled weekly off days', 'scheduled_weekly_off_days'],
  ['scheduled weekly offs', 'scheduled_weekly_off_days'],
  ['scheduled working days', 'scheduled_working_days'],
  ['basic + da', 'basic_plus_da'],
  ['basic+da', 'basic_plus_da'],
  ['actual basic + da', 'actual_basic_da'],
  ['actual basic+da', 'actual_basic_da'],
  ['earned basic + da', 'earned_basic_da'],
  ['earned basic+da', 'earned_basic_da'],
  ['actual other allowance', 'actual_other_allowance'],
  ['earned other allowance', 'earned_other_allowance'],
  ['eligible working days', 'working_days'],
  ['present days (p)', 'present_days'],
  ['present days', 'present_days'],
  ['public holidays (ph)', 'public_holidays'],
  ['public holidays', 'public_holidays'],
  ['weekly offs (wo)', 'weekly_offs'],
  ['weekly off (wo)', 'weekly_offs'],
  ['weekly offs', 'weekly_offs'],
  ['weekly off', 'weekly_offs'],
  ['half days (hd)', 'half_days'],
  ['half days', 'half_days'],
  ['half day', 'half_days'],
  ['absent days (a)', 'absent_days'],
  ['absent days', 'absent_days'],
  ['actual el wages', 'actual_el_wages'],
  ['earned el wages', 'earned_el_wages'],
  ['calendar days', 'calendar_days'],
  ['payable days', 'payable_days'],
  ['pay days', 'payable_days'],
  ['working days', 'working_days'],
  ['actual basic', 'actual_basic'],
  ['actual da', 'actual_da'],
  ['actual hra', 'actual_hra'],
  ['earned basic', 'earned_basic'],
  ['earned da', 'earned_da'],
  ['earned hra', 'earned_hra'],
  ['total actual', 'total_actual'],
  ['incentive rate per hour', 'incentive_rate_per_hour'],
  ['incentive rate hr', 'incentive_rate_per_hour'],
  ['incentive rate', 'incentive_rate_per_hour'],
  ['total incentive hours', 'incentive_hours'],
  ['incentive hours', 'incentive_hours'],
  ['ot hours', 'ot_hours'],
  ['wage base', 'wage_base'],
  ['percentage rate', 'percentage_rate'],
  ['wage ceiling', 'wage_ceiling'],
  ['attendance bonus', 'attendance_bonus'],
  ['statutory bonus', 'statutory_bonus'],
  ['rate per day', 'rate_per_day'],
  ['rate perday', 'rate_per_day'],
  ['daily rate', 'rate_per_day'],
];

const NORMALIZE_PHRASE_PATTERNS: Array<[RegExp, string]> = PHRASE_MAPPINGS.map(([phrase, canonicalId]) => {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [new RegExp(`(?<=[^A-Za-z0-9_]|^)${escaped}(?=[^A-Za-z0-9_]|$)`, 'gi'), canonicalId];
});

const ID_TO_READABLE_MAPPINGS: Array<[string, string]> = [
  ['actual_basic_da', 'Actual Basic + DA'],
  ['earned_basic_da', 'Earned Basic + DA'],
  ['actual_other_allowance', 'Actual Other Allowance'],
  ['earned_other_allowance', 'Earned Other Allowance'],
  ['actual_el_wages', 'Actual EL Wages'],
  ['earned_el_wages', 'Earned EL Wages'],
  ['calendar_days', 'Calendar Days'],
  ['payable_days', 'Payable Days'],
  ['working_days', 'Working Days'],
  ['present_days', 'Present Days'],
  ['public_holidays', 'Public Holidays'],
  ['weekly_offs', 'Weekly Offs'],
  ['half_days', 'Half Days'],
  ['absent_days', 'Absent Days'],
  ['actual_basic', 'Actual Basic'],
  ['actual_da', 'Actual DA'],
  ['actual_hra', 'Actual HRA'],
  ['earned_basic', 'Earned Basic'],
  ['earned_da', 'Earned DA'],
  ['earned_hra', 'Earned HRA'],
  ['total_actual', 'Total Actual'],
  ['incentive_rate_per_hour', 'Incentive Rate Per Hour'],
  ['incentive_rate', 'Incentive Rate Per Hour'],
  ['incentive_hours', 'Total Incentive Hours'],
  ['ot_hours', 'OT Hours'],
  ['wage_base', 'Wage Base'],
  ['percentage_rate', 'Percentage Rate'],
  ['wage_ceiling', 'Wage Ceiling'],
  ['attendance_bonus', 'Attendance Bonus'],
  ['statutory_bonus', 'Statutory Bonus'],
  ['rate_per_day', 'Rate Per Day'],
];

const FORMAT_READABLE_PATTERNS: Array<[RegExp, string]> = ID_TO_READABLE_MAPPINGS.map(([id, readable]) => [
  new RegExp(`(?<=[^A-Za-z0-9_]|^)(${id}|${id.toUpperCase()})(?=[^A-Za-z0-9_]|$)`, 'g'),
  readable,
]);

const normalizedFormulaCache = new Map<string, string>();

export function normalizeHumanReadableFormula(input: string): string {
  if (!input || typeof input !== 'string') return '';
  const cached = getBoundedCache(normalizedFormulaCache, input);
  if (cached !== undefined) return cached;

  let expr = input.trim();

  // Strip formula label prefix if user entered an assignment e.g. "Bonus = (Earned Basic + Earned DA) × 8.33%"
  // or "Earned Basic = Actual Basic × Payable Days / Calendar Days"
  if (
    expr.includes('=') &&
    !expr.includes('==') &&
    !expr.includes('<=') &&
    !expr.includes('>=') &&
    !expr.includes('!=')
  ) {
    const eqIdx = expr.indexOf('=');
    const leftPart = expr.substring(0, eqIdx).trim();
    if (/^[A-Za-z0-9_\s+()-]+$/.test(leftPart)) {
      expr = expr.substring(eqIdx + 1).trim();
    }
  }

  // 1. Math symbols: × to *, ÷ to /
  expr = expr.replace(/×/g, '*').replace(/÷/g, '/');

  // Strip square brackets if present e.g. [Total Actual] -> Total Actual
  expr = expr.replace(/\[\s*([a-zA-Z0-9_\s+()-]+)\s*\]/g, '$1');

  // 2. Percentage notation: e.g. "8.33%" -> "(8.33 / 100)", "10%" -> "(10 / 100)"
  expr = expr.replace(/(\d+(?:\.\d+)?)\s*%/g, '($1 / 100)');

  // 3. Human-readable component names mapping (longest phrases first, pre-compiled RegExps)
  for (const [regex, canonicalId] of NORMALIZE_PHRASE_PATTERNS) {
    regex.lastIndex = 0;
    expr = expr.replace(regex, canonicalId);
  }

  setBoundedCache(normalizedFormulaCache, input, expr);
  return expr;
}

export function formatToHumanReadableFormula(expression: string): string {
  if (!expression || typeof expression !== 'string') return '';
  let formatted = expression.trim();

  // 1. Convert percentage divisions back to % notation:
  // e.g. "* (8.33 / 100)" -> "× 8.33%"
  // e.g. "* (10 / 100)" -> "× 10%"
  formatted = formatted.replace(/\*\s*\(\s*(\d+(?:\.\d+)?)\s*\/\s*100\s*\)/g, '× $1%');
  formatted = formatted.replace(/\*\s*\(?\s*0\.0833\s*\)?/g, '× 8.33%');

  // 2. Convert technical identifiers to capitalized human readable labels (pre-compiled RegExps)
  for (const [regex, readable] of FORMAT_READABLE_PATTERNS) {
    regex.lastIndex = 0;
    formatted = formatted.replace(regex, readable);
  }

  // 3. Multiplication symbol * to × (excluding when part of other syntax)
  formatted = formatted.replace(/\s*\*\s*/g, ' × ');

  // 4. Ensure clean spacing around operators +, -, /
  formatted = formatted
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s*-\s*/g, ' - ')
    .replace(/\s*\/\s*/g, ' / ');

  // Clean double spaces
  formatted = formatted.replace(/\s{2,}/g, ' ').trim();

  return formatted;
}

// ─────────────────────────────────────────────────────────
// Tokenizer
// ─────────────────────────────────────────────────────────

type TokenType =
  | 'NUMBER'
  | 'IDENTIFIER'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'COMMA'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

const APPROVED_FUNCTIONS = new Set(['MIN', 'MAX', 'IF', 'ROUND', 'FLOOR', 'CEIL', 'ABS', 'AND', 'OR']);

export function tokenize(input: string): Token[] {
  // Apply Global Human-Readable Formula Normalization first
  const normalized = normalizeHumanReadableFormula(input);

  // Pre-normalize operators
  let expr = normalized
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/%/g, ' * 0.01 ');

  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    // Whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Number literals (e.g. 1000, 0.75, 12.5)
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(expr[i + 1] || ''))) {
      const start = i;
      let hasDot = false;
      while (i < expr.length && (/[0-9]/.test(expr[i]) || expr[i] === '.')) {
        if (expr[i] === '.') {
          if (hasDot) break;
          hasDot = true;
        }
        i++;
      }
      tokens.push({
        type: 'NUMBER',
        value: expr.slice(start, i),
        pos: start,
      });
      continue;
    }

    // Identifiers (variable names, function names)
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        i++;
      }
      const raw = expr.slice(start, i);
      const upper = raw.toUpperCase();
      // Support infix AND / OR when not followed by '('
      let lookahead = i;
      while (lookahead < expr.length && /\s/.test(expr[lookahead])) lookahead++;
      if ((upper === 'AND' || upper === 'OR') && expr[lookahead] !== '(') {
        tokens.push({
          type: 'OP',
          value: upper,
          pos: start,
        });
        continue;
      }
      tokens.push({
        type: 'IDENTIFIER',
        value: raw,
        pos: start,
      });
      continue;
    }

    // Two-character operators
    const two = expr.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ type: 'OP', value: two, pos: i });
      i += 2;
      continue;
    }

    // Single-character operators and symbols
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '>' || ch === '<') {
      tokens.push({ type: 'OP', value: ch, pos: i });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(', pos: i });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')', pos: i });
      i++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ',', pos: i });
      i++;
      continue;
    }

    throw new Error(`Unexpected character '${ch}' at position ${i}`);
  }

  tokens.push({ type: 'EOF', value: '', pos: i });
  return tokens;
}

// ─────────────────────────────────────────────────────────
// Recursive Descent Parser
// ─────────────────────────────────────────────────────────

export class FormulaParser {
  private tokens: Token[];
  private current = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.current] || { type: 'EOF', value: '', pos: 0 };
  }

  private advance(): Token {
    const token = this.peek();
    if (this.current < this.tokens.length) {
      this.current++;
    }
    return token;
  }

  private match(...types: TokenType[]): boolean {
    const next = this.peek();
    return types.includes(next.type);
  }

  public parse(): ASTNode {
    const node = this.parseExpression();
    if (this.peek().type !== 'EOF') {
      throw new Error(`Unexpected token '${this.peek().value}' at index ${this.peek().pos}`);
    }
    return node;
  }

  private parseExpression(): ASTNode {
    return this.parseLogicalOr();
  }

  private parseLogicalOr(): ASTNode {
    let node = this.parseLogicalAnd();
    while (this.match('OP') && this.peek().value === 'OR') {
      this.advance();
      const right = this.parseLogicalAnd();
      node = { type: 'binary', op: 'OR', left: node, right };
    }
    return node;
  }

  private parseLogicalAnd(): ASTNode {
    let node = this.parseComparison();
    while (this.match('OP') && this.peek().value === 'AND') {
      this.advance();
      const right = this.parseComparison();
      node = { type: 'binary', op: 'AND', left: node, right };
    }
    return node;
  }

  private parseComparison(): ASTNode {
    let node = this.parseAdditive();

    while (
      this.match('OP') &&
      ['==', '!=', '<=', '>=', '<', '>'].includes(this.peek().value)
    ) {
      const op = this.advance().value as any;
      const right = this.parseAdditive();
      node = { type: 'binary', op, left: node, right };
    }

    return node;
  }

  private parseAdditive(): ASTNode {
    let node = this.parseMultiplicative();

    while (
      this.match('OP') &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.advance().value as any;
      const right = this.parseMultiplicative();
      node = { type: 'binary', op, left: node, right };
    }

    return node;
  }

  private parseMultiplicative(): ASTNode {
    let node = this.parseUnary();

    while (
      this.match('OP') &&
      ['*', '/', '%'].includes(this.peek().value)
    ) {
      const op = this.advance().value as any;
      const right = this.parseUnary();
      node = { type: 'binary', op, left: node, right };
    }

    return node;
  }

  private parseUnary(): ASTNode {
    if (
      this.match('OP') &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.advance().value as any;
      const expr = this.parseUnary();
      return { type: 'unary', op, expr };
    }

    return this.parsePrimary();
  }

  private parsePrimary(): ASTNode {
    const token = this.peek();

    if (token.type === 'NUMBER') {
      this.advance();
      return { type: 'number', value: parseFloat(token.value) };
    }

    if (token.type === 'IDENTIFIER') {
      this.advance();
      const raw = token.value;
      const upper = raw.toUpperCase();

      // Function call
      if (this.peek().type === 'LPAREN') {
        if (!APPROVED_FUNCTIONS.has(upper)) {
          throw new Error(`Function '${upper}' is not in the approved function list.`);
        }
        this.advance(); // consume '('
        const args: ASTNode[] = [];
        if (this.peek().type !== 'RPAREN') {
          args.push(this.parseExpression());
          while (this.peek().type === 'COMMA') {
            this.advance(); // consume ','
            args.push(this.parseExpression());
          }
        }
        if (this.peek().type !== 'RPAREN') {
          throw new Error(`Expected ')' after function arguments at index ${this.peek().pos}`);
        }
        this.advance(); // consume ')'
        return {
          type: 'function',
          name: upper as any,
          args,
        };
      }

      // Variable identifier (normalized)
      const normalized = normalizeVariableIdentifier(raw);
      return { type: 'variable', name: normalized };
    }

    if (token.type === 'LPAREN') {
      this.advance(); // consume '('
      const expr = this.parseExpression();
      if (this.peek().type !== 'RPAREN') {
        throw new Error(`Mismatched parenthesis: expected ')' at index ${this.peek().pos}`);
      }
      this.advance(); // consume ')'
      return expr;
    }

    throw new Error(`Unexpected token '${token.value || 'EOF'}' at position ${token.pos}`);
  }
}

export function normalizeVariableIdentifier(identifier: string): string {
  const clean = identifier.toLowerCase().trim();
  if (ALLOWED_VARIABLE_IDS.has(clean) || KNOWN_COMPONENT_CODES.has(clean)) {
    return clean;
  }
  if (VARIABLE_ALIASES[clean]) {
    return VARIABLE_ALIASES[clean];
  }
  const stripped = clean.replace(/[\s_]+/g, '');
  if (VARIABLE_ALIASES[stripped]) {
    return VARIABLE_ALIASES[stripped];
  }
  return clean;
}

// ─────────────────────────────────────────────────────────
// AST Evaluator
// ─────────────────────────────────────────────────────────

export function evaluateAST(node: ASTNode, variables: Record<string, number | undefined>): number {
  switch (node.type) {
    case 'number':
      return node.value;

    case 'variable': {
      const varName = node.name;
      // Direct lookup
      if (varName in variables && typeof variables[varName] === 'number') {
        return variables[varName] as number;
      }
      // Upper-case lookup for legacy
      const upper = varName.toUpperCase();
      if (upper in variables && typeof variables[upper] === 'number') {
        return variables[upper] as number;
      }

      // Standard composite fallbacks
      if (varName === 'basic_plus_da' || varName === 'actual_basic_da' || upper === 'BASIC_PLUS_DA' || upper === 'BASIC_DA') {
        if (variables.basic_plus_da !== undefined) return variables.basic_plus_da;
        if (variables.actual_basic_da !== undefined) return variables.actual_basic_da;
        const b = variables.actual_basic ?? variables.BASIC ?? 0;
        const d = variables.actual_da ?? variables.DA ?? 0;
        return b + d;
      }
      if (
        varName === 'scheduled_working_days' ||
        upper === 'SCHEDULED_WORKING_DAYS' ||
        upper === 'SCHEDULED_DAYS'
      ) {
        return variables.scheduled_working_days ?? variables.SCHEDULED_WORKING_DAYS ?? variables.working_days ?? 26;
      }
      if (varName === 'payroll_salary_divisor' || upper === 'PAYROLL_SALARY_DIVISOR' || upper === 'DIVISOR') {
        return (
          variables.payroll_salary_divisor ??
          variables.PAYROLL_SALARY_DIVISOR ??
          variables.scheduled_working_days ??
          variables.SCHEDULED_WORKING_DAYS ??
          26
        );
      }
      if (
        varName === 'payable_days' ||
        varName === 'pay_days' ||
        upper === 'PAYABLE_DAYS' ||
        upper === 'PAY_DAYS' ||
        upper === 'PAID_DAYS'
      ) {
        return (
          variables.payable_days ??
          variables.pay_days ??
          variables.PAYABLE_DAYS ??
          variables.PAY_DAYS ??
          variables.working_days ??
          0
        );
      }
      if (
        varName === 'scheduled_weekly_off_days' ||
        upper === 'SCHEDULED_WEEKLY_OFF_DAYS' ||
        varName === 'weekly_off_days'
      ) {
        return variables.scheduled_weekly_off_days ?? variables.weekly_off_days ?? variables.weekly_offs ?? 4;
      }
      if (varName === 'earned_basic_da') {
        const b = variables.earned_basic ?? variables.EARNED_BASIC ?? 0;
        const d = variables.earned_da ?? variables.EARNED_DA ?? 0;
        return b + d;
      }
      if (varName === 'calendar_days' || upper === 'CALENDAR_DAYS') {
        return variables.calendar_days ?? variables.CALENDAR_DAYS ?? 30;
      }
      if (varName === 'total_actual') {
        const b = variables.actual_basic ?? variables.BASIC ?? 0;
        const d = variables.actual_da ?? variables.DA ?? 0;
        const h = variables.actual_hra ?? variables.HRA ?? 0;
        const o = variables.actual_other_allowance ?? variables.OTHER_ALLOWANCE ?? 0;
        const e = variables.actual_el_wages ?? variables.EL_WAGES ?? 0;
        return b + d + h + o + e;
      }
      if (varName === 'actual_hra') {
        return variables.actual_hra ?? variables.HRA ?? 0;
      }
      if (varName === 'actual_other_allowance') {
        return variables.actual_other_allowance ?? variables.OTHER_ALLOWANCE ?? 0;
      }
      if (varName === 'actual_el_wages') {
        return variables.actual_el_wages ?? variables.EL_WAGES ?? 0;
      }
      if (varName === 'actual_conveyance' || upper === 'ACTUAL_CONVEYANCE') {
        return variables.actual_conveyance ?? variables.ACTUAL_CONVEYANCE ?? variables.CONVEYANCE ?? 0;
      }
      if (varName === 'earned_conveyance' || upper === 'EARNED_CONVEYANCE') {
        return variables.earned_conveyance ?? variables.EARNED_CONVEYANCE ?? 0;
      }
      if (varName === 'rate_per_day' || upper === 'RATE_PER_DAY' || varName === 'daily_rate' || upper === 'DAILY_RATE') {
        return variables.rate_per_day ?? variables.RATE_PER_DAY ?? variables.daily_rate ?? variables.DAILY_RATE ?? 0;
      }
      if (
        varName === 'incentive_rate_per_hour' ||
        upper === 'INCENTIVE_RATE_PER_HOUR' ||
        varName === 'incentive_rate_hr' ||
        varName === 'incentive_rate' ||
        upper === 'INCENTIVE_RATE'
      ) {
        return (
          variables.incentive_rate_per_hour ??
          variables.INCENTIVE_RATE_PER_HOUR ??
          variables.incentive_rate_hr ??
          variables.incentive_rate ??
          variables.INCENTIVE_RATE ??
          0
        );
      }
      if (
        varName === 'incentive_hours' ||
        upper === 'INCENTIVE_HOURS' ||
        varName === 'total_incentive_hours' ||
        upper === 'TOTAL_INCENTIVE_HOURS'
      ) {
        return (
          variables.incentive_hours ??
          variables.INCENTIVE_HOURS ??
          variables.total_incentive_hours ??
          variables.TOTAL_INCENTIVE_HOURS ??
          0
        );
      }

      throw new Error(`Undefined variable '${varName}' in formula context`);
    }

    case 'unary': {
      const inner = evaluateAST(node.expr, variables);
      return node.op === '-' ? -inner : inner;
    }

    case 'binary': {
      if (node.op === 'AND') {
        const l = evaluateAST(node.left, variables);
        if (l === 0) return 0;
        return evaluateAST(node.right, variables) !== 0 ? 1 : 0;
      }
      if (node.op === 'OR') {
        const l = evaluateAST(node.left, variables);
        if (l !== 0) return 1;
        return evaluateAST(node.right, variables) !== 0 ? 1 : 0;
      }

      const l = evaluateAST(node.left, variables);
      const r = evaluateAST(node.right, variables);

      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          if (r === 0) {
            throw new Error('Division by zero is not permitted in formula (Scheduled Working Days or divisor is 0)');
          }
          return l / r;
        case '%':
          if (r === 0) {
            throw new Error('Division by zero is not permitted in formula (Scheduled Working Days or divisor is 0)');
          }
          return l % r;
        case '>':
          return l > r ? 1 : 0;
        case '<':
          return l < r ? 1 : 0;
        case '>=':
          return l >= r ? 1 : 0;
        case '<=':
          return l <= r ? 1 : 0;
        case '==':
          return Math.abs(l - r) < 0.000001 ? 1 : 0;
        case '!=':
          return Math.abs(l - r) >= 0.000001 ? 1 : 0;
      }
      break;
    }

    case 'function': {
      if (node.name === 'IF') {
        const condition = evaluateAST(node.args[0], variables) !== 0;
        return condition
          ? (node.args[1] ? evaluateAST(node.args[1], variables) : 0)
          : (node.args[2] ? evaluateAST(node.args[2], variables) : 0);
      }
      if (node.name === 'AND') {
        return node.args.every((arg) => evaluateAST(arg, variables) !== 0) ? 1 : 0;
      }
      if (node.name === 'OR') {
        return node.args.some((arg) => evaluateAST(arg, variables) !== 0) ? 1 : 0;
      }

      const evaluatedArgs = node.args.map((arg) => evaluateAST(arg, variables));

      if (node.name === 'MIN') {
        return Math.min(...evaluatedArgs);
      }

      if (node.name === 'MAX') {
        return Math.max(...evaluatedArgs);
      }

      if (node.name === 'ROUND') {
        const val = evaluatedArgs[0] ?? 0;
        const decimals = evaluatedArgs[1] !== undefined ? Math.round(evaluatedArgs[1]) : 0;
        const factor = Math.pow(10, decimals);
        return Math.round(val * factor) / factor;
      }

      if (node.name === 'FLOOR') {
        return Math.floor(evaluatedArgs[0] ?? 0);
      }

      if (node.name === 'CEIL') {
        return Math.ceil(evaluatedArgs[0] ?? 0);
      }

      if (node.name === 'ABS') {
        return Math.abs(evaluatedArgs[0] ?? 0);
      }
      break;
    }
  }

  return 0;
}

// ─────────────────────────────────────────────────────────
// Variable Extraction & Dependency Cycle Detection
// ─────────────────────────────────────────────────────────

export function extractReferencedVariables(node: ASTNode): string[] {
  const vars = new Set<string>();

  function walk(n: ASTNode) {
    if (n.type === 'variable') {
      vars.add(n.name);
    } else if (n.type === 'unary') {
      walk(n.expr);
    } else if (n.type === 'binary') {
      walk(n.left);
      walk(n.right);
    } else if (n.type === 'function') {
      n.args.forEach(walk);
    }
  }

  walk(node);
  return Array.from(vars);
}

export const extractASTVariables = extractReferencedVariables;

export function detectCircularDependency(
  targetComponentCode: string,
  formulaVariables: string[],
  componentFormulas: Record<string, string[]> = {}
): { hasCycle: boolean; cyclePath?: string[] } {
  const targetLower = targetComponentCode.toLowerCase();
  const varsLower = formulaVariables.map((v) => v.toLowerCase());
  const selfAliases = new Set([targetLower, `earned_${targetLower}`]);

  // 1. Direct Self-Reference Check
  const selfHit = varsLower.find((v) => selfAliases.has(v));
  if (selfHit) {
    return {
      hasCycle: true,
      cyclePath: [targetComponentCode, selfHit],
    };
  }

  // 2. DFS Graph Cycle Detection
  const visited = new Set<string>();
  const recStack = new Set<string>();
  const path: string[] = [];

  function dfs(curr: string): boolean {
    visited.add(curr);
    recStack.add(curr);
    path.push(curr);

    const neighbors = curr === targetLower
      ? varsLower
      : (componentFormulas[curr] || []).map((v) => v.toLowerCase());

    for (const neighbor of neighbors) {
      if (neighbor === targetLower) {
        path.push(targetComponentCode);
        return true;
      }
      if (!visited.has(neighbor)) {
        if (dfs(neighbor)) return true;
      } else if (recStack.has(neighbor)) {
        path.push(neighbor);
        return true;
      }
    }

    recStack.delete(curr);
    path.pop();
    return false;
  }

  if (dfs(targetLower)) {
    return { hasCycle: true, cyclePath: path };
  }

  return { hasCycle: false };
}

// ─────────────────────────────────────────────────────────
// Public Validation & Execution APIs
// ─────────────────────────────────────────────────────────

export interface FormulaValidationResult {
  valid: boolean;
  isValid: boolean;
  error?: string;
  warnings?: string[];
  referencedVariables: string[];
  variables: string[];
  ast?: ASTNode;
}

export function detectDivideByZeroRisks(node: ASTNode): {
  literalZeroError?: string;
  warnings: string[];
} {
  const warnings: string[] = [];
  let literalZeroError: string | undefined;

  function walk(n: ASTNode, guardedZeroCheck: boolean) {
    if (n.type === 'binary') {
      if (n.op === '/' || n.op === '%') {
        if (n.right.type === 'number' && n.right.value === 0) {
          literalZeroError = 'Division by zero literal (/ 0) is not permitted.';
        } else if (n.right.type === 'variable' && !guardedZeroCheck) {
          warnings.push(
            `Potential divide-by-zero risk when '${n.right.name}' is 0. Consider guarding with IF(${n.right.name} > 0, ..., 0).`
          );
        }
      }
      walk(n.left, guardedZeroCheck);
      walk(n.right, guardedZeroCheck);
    } else if (n.type === 'unary') {
      walk(n.expr, guardedZeroCheck);
    } else if (n.type === 'function') {
      if (n.name === 'IF' && n.args.length >= 2) {
        walk(n.args[0], guardedZeroCheck);
        walk(n.args[1], true);
        if (n.args[2]) walk(n.args[2], guardedZeroCheck);
      } else {
        n.args.forEach((arg) => walk(arg, guardedZeroCheck));
      }
    }
  }

  walk(node, false);
  return { literalZeroError, warnings: Array.from(new Set(warnings)) };
}

type ParsedAstCacheEntry =
  | { ok: true; ast: ASTNode; referenced: string[] }
  | { ok: false; error: string };

const parsedAstCache = new Map<string, ParsedAstCacheEntry>();
const baseValidationCache = new Map<string, FormulaValidationResult>();

function parseExpressionCached(expression: string): ParsedAstCacheEntry {
  const cached = getBoundedCache(parsedAstCache, expression);
  if (cached) return cached;

  try {
    const tokens = tokenize(expression);
    const parser = new FormulaParser(tokens);
    const ast = parser.parse();
    const referenced = extractReferencedVariables(ast);
    const entry: ParsedAstCacheEntry = { ok: true, ast, referenced };
    setBoundedCache(parsedAstCache, expression, entry);
    return entry;
  } catch (err: any) {
    const entry: ParsedAstCacheEntry = {
      ok: false,
      error: err?.message || 'Invalid formula syntax.',
    };
    setBoundedCache(parsedAstCache, expression, entry);
    return entry;
  }
}

export function validateFormula(
  expression: string,
  allowedVariablesOrTargetCode?: string[] | string,
  componentFormulas?: Record<string, string[]>
): FormulaValidationResult {
  if (!expression || !expression.trim()) {
    return {
      valid: false,
      isValid: false,
      error: 'Formula expression cannot be empty.',
      referencedVariables: [],
      variables: [],
    };
  }

  const isBaseValidation =
    allowedVariablesOrTargetCode === undefined && componentFormulas === undefined;
  if (isBaseValidation) {
    const cachedBase = getBoundedCache(baseValidationCache, expression);
    if (cachedBase) {
      return {
        ...cachedBase,
        referencedVariables: [...cachedBase.referencedVariables],
        variables: [...cachedBase.variables],
      };
    }
  }

  const parsed = parseExpressionCached(expression);
  if (!parsed.ok) {
    const errRes: FormulaValidationResult = {
      valid: false,
      isValid: false,
      error: parsed.error,
      referencedVariables: [],
      variables: [],
    };
    if (isBaseValidation) {
      setBoundedCache(baseValidationCache, expression, errRes);
    }
    return errRes;
  }

  const { ast, referenced } = parsed;

  // Case 1: allowedVariablesOrTargetCode is an array of allowed variables
  if (Array.isArray(allowedVariablesOrTargetCode) && allowedVariablesOrTargetCode.length > 0) {
    const allowedSet = new Set(allowedVariablesOrTargetCode.map((v) => v.toLowerCase()));
    for (const ref of referenced) {
      if (!allowedSet.has(ref.toLowerCase())) {
        return {
          valid: false,
          isValid: false,
          error: `Variable '${ref}' is not an approved salary component. Allowed: ${allowedVariablesOrTargetCode.join(', ')}`,
          referencedVariables: [...referenced],
          variables: [...referenced],
        };
      }
    }
  } else {
    // Validate all variables against approved list / known components
    const extraKnownSet = componentFormulas
      ? new Set(Object.keys(componentFormulas).map((k) => k.toLowerCase()))
      : null;
    for (const v of referenced) {
      const vLower = v.toLowerCase();
      if (
        !ALLOWED_VARIABLE_IDS.has(vLower) &&
        !KNOWN_COMPONENT_CODES.has(vLower) &&
        !(extraKnownSet && extraKnownSet.has(vLower)) &&
        !APPROVED_COMPONENT_LOWER_SET.has(vLower)
      ) {
        const invalidRes: FormulaValidationResult = {
          valid: false,
          isValid: false,
          error: `Unknown variable or component '${v}'. Please select from approved salary variables.`,
          referencedVariables: [...referenced],
          variables: [...referenced],
        };
        if (isBaseValidation) {
          setBoundedCache(baseValidationCache, expression, invalidRes);
        }
        return invalidRes;
      }
    }

    // Check for circular dependency / self reference if targetComponentCode is provided
    if (typeof allowedVariablesOrTargetCode === 'string') {
      const targetCode = allowedVariablesOrTargetCode;
      const cycleCheck = detectCircularDependency(targetCode, referenced, componentFormulas || {});
      if (cycleCheck.hasCycle) {
        const pathStr = cycleCheck.cyclePath ? cycleCheck.cyclePath.join(' → ') : targetCode;
        return {
          valid: false,
          isValid: false,
          error: `Circular dependency detected: ${pathStr}. Components cannot reference themselves or create dependency loops.`,
          referencedVariables: [...referenced],
          variables: [...referenced],
        };
      }
    }
  }

  const divRisk = detectDivideByZeroRisks(ast);
  if (divRisk.literalZeroError) {
    return {
      valid: false,
      isValid: false,
      error: divRisk.literalZeroError,
      warnings: divRisk.warnings,
      referencedVariables: [...referenced],
      variables: [...referenced],
    };
  }

  const okRes: FormulaValidationResult = {
    valid: true,
    isValid: true,
    warnings: divRisk.warnings,
    referencedVariables: [...referenced],
    variables: [...referenced],
    ast,
  };
  if (isBaseValidation) {
    setBoundedCache(baseValidationCache, expression, okRes);
  }
  return okRes;
}

export function evaluateFormula(
  expression: string,
  variables: Record<string, number | undefined>
): { success: boolean; value: number; error?: string } {
  const validation = validateFormula(expression);
  if (!validation.valid || !validation.ast) {
    return { success: false, value: 0, error: validation.error };
  }

  try {
    const rawResult = evaluateAST(validation.ast, variables);
    return { success: true, value: roundPaise(rawResult) };
  } catch (err: any) {
    return { success: false, value: 0, error: err?.message || 'Evaluation error.' };
  }
}

export function testFormula(
  expression: string,
  sampleValues: Record<string, number>,
  targetComponentCode?: string,
  componentFormulas?: Record<string, string[]>
): {
  success: boolean;
  result?: number;
  formattedResult?: string;
  error?: string;
  resolvedVariables?: Record<string, number>;
} {
  const validation = validateFormula(expression, targetComponentCode, componentFormulas);
  if (!validation.isValid || !validation.ast) {
    return { success: false, error: validation.error || 'Formula validation failed' };
  }

  try {
    const context: Record<string, number> = { ...sampleValues };
    const resolved: Record<string, number> = {};

    for (const v of validation.variables) {
      if (context[v] === undefined) {
        const meta = APPROVED_VARIABLE_MAP.get(v.toLowerCase());
        context[v] = meta ? meta.exampleValue : 0;
      }
      resolved[v] = context[v] ?? 0;
    }

    if (
      context.actual_basic_da === undefined &&
      (context.actual_basic !== undefined || context.actual_da !== undefined)
    ) {
      context.actual_basic_da = (context.actual_basic || 0) + (context.actual_da || 0);
    }
    if (
      context.earned_basic_da === undefined &&
      (context.earned_basic !== undefined || context.earned_da !== undefined)
    ) {
      context.earned_basic_da = (context.earned_basic || 0) + (context.earned_da || 0);
    }
    if (context.calendar_days === undefined) {
      context.calendar_days = 30;
    }
    if (context.total_actual === undefined) {
      context.total_actual =
        (context.actual_basic || 0) +
        (context.actual_da || 0) +
        (context.actual_hra || 0) +
        (context.actual_other_allowance || 0) +
        (context.actual_el_wages || 0);
    }

    const rawResult = evaluateAST(validation.ast, context);

    if (isNaN(rawResult) || !isFinite(rawResult)) {
      return { success: false, error: 'Formula resulted in non-finite value or NaN' };
    }

    const rounded = Math.round(rawResult * 100) / 100;

    return {
      success: true,
      result: rounded,
      formattedResult: `₹ ${rounded.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
      resolvedVariables: resolved,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error evaluating formula test',
    };
  }
}

export function evaluateBonusConfig(
  config: BonusConfig,
  context: FormulaEvaluationContext
): {
  eligible: boolean;
  wageBaseAmount: number;
  cappedWageBase: number;
  calculatedBonus: number;
  roundedBonus: number;
  reason?: string;
} {
  // 1. Check eligibility conditions (e.g. payable_days >= 30, working_days > 0)
  if (Array.isArray(config.eligibilityConditions)) {
    for (const cond of config.eligibilityConditions) {
      const fieldVal = context[cond.field] || 0;
      let passes = false;
      switch (cond.operator) {
        case '>=':
          passes = fieldVal >= cond.value;
          break;
        case '<=':
          passes = fieldVal <= cond.value;
          break;
        case '>':
          passes = fieldVal > cond.value;
          break;
        case '<':
          passes = fieldVal < cond.value;
          break;
        case '==':
          passes = fieldVal === cond.value;
          break;
        case '!=':
          passes = fieldVal !== cond.value;
          break;
      }
      if (!passes) {
        return {
          eligible: false,
          wageBaseAmount: 0,
          cappedWageBase: 0,
          calculatedBonus: 0,
          roundedBonus: 0,
          reason: `Employee failed condition: ${cond.field} (${fieldVal}) ${cond.operator} ${cond.value}`,
        };
      }
    }
  }

  // 2. Resolve Wage Base
  let wageBaseAmount = 0;
  if (config.wageBase === 'earned_basic_da') {
    wageBaseAmount = (context.earned_basic || 0) + (context.earned_da || 0);
  } else if (config.wageBase === 'actual_basic_da') {
    wageBaseAmount = (context.actual_basic || 0) + (context.actual_da || 0);
  } else if (config.wageBase === 'earned_basic') {
    wageBaseAmount = context.earned_basic || 0;
  } else if (config.wageBase === 'custom' && config.customWageBaseFormula) {
    const res = testFormula(config.customWageBaseFormula, context as Record<string, number>);
    wageBaseAmount = res.success ? (res.result || 0) : 0;
  }

  // 3. Apply Wage Ceiling Limit (if configured, e.g. ₹7,000 / ₹21,000)
  let cappedWageBase = wageBaseAmount;
  if (config.wageCeilingPaise && config.wageCeilingPaise > 0) {
    const ceilingInr = config.wageCeilingPaise / 100;
    cappedWageBase = Math.min(wageBaseAmount, ceilingInr);
  }

  // 4. Calculate Percentage Bonus
  const rate = Number(config.percentageRate) || 8.33;
  const rawBonus = cappedWageBase * (rate / 100);

  // 5. Apply Rounding Rule
  let roundedBonus = rawBonus;
  switch (config.roundingRule) {
    case 'nearest':
      roundedBonus = Math.round(rawBonus);
      break;
    case '2dp':
      roundedBonus = Math.round(rawBonus * 100) / 100;
      break;
    case 'up':
      roundedBonus = Math.ceil(rawBonus);
      break;
    case 'down':
      roundedBonus = Math.floor(rawBonus);
      break;
    case 'none':
    default:
      roundedBonus = rawBonus;
      break;
  }

  return {
    eligible: true,
    wageBaseAmount,
    cappedWageBase,
    calculatedBonus: rawBonus,
    roundedBonus,
  };
}
