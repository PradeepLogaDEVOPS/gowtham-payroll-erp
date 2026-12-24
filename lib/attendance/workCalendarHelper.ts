/**
 * Centralized Monthly Work Calendar & Weekly Off Service
 * Gowtham Enterprises Facility Payroll ERP
 *
 * Implements:
 * 1. Single Source of Truth for:
 *    - Calendar Days (exact days in selected month)
 *    - Monthly Scheduled Weekly Offs (Default: 4 per month under company policy)
 *    - Scheduled Working Days = Calendar Days − Scheduled Weekly Offs
 * 2. Standard 4 Scheduled Weekly Offs Policy:
 *    - September 2026: 30 Calendar Days, 4 Weekly Offs = 26 Scheduled Working Days
 *    - October 2026: 31 Calendar Days, 4 Weekly Offs = 27 Scheduled Working Days
 *    - November 2026: 30 Calendar Days, 4 Weekly Offs = 26 Scheduled Working Days
 *    - December 2026: 31 Calendar Days, 4 Weekly Offs = 27 Scheduled Working Days
 *    - January 2027: 31 Calendar Days, 4 Weekly Offs = 27 Scheduled Working Days
 *    - February 2027: 28 Calendar Days, 4 Weekly Offs = 24 Scheduled Working Days
 * 3. Configurable by authorized administrators:
 *    - Company-specific calendar configuration
 *    - Month-specific approved weekly-off count
 *    - Employee-specific roster exceptions
 * 4. Strict separation of:
 *    - Calendar Days
 *    - Scheduled Weekly Offs
 *    - Scheduled Working Days
 *    - Employee Actual Working Days
 * 5. Strict Attendance Calculation:
 *    - Payable Days = P + (HD × 0.5) + PH (WO, A, LWP excluded)
 *    - Actual Working Days = P + PH + (HD × 0.5)
 */

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday

export const WEEKDAY_NAMES: readonly string[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const WEEKDAY_SHORT_NAMES: readonly string[] = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
];

/** Standard approved monthly policy: 4 scheduled weekly offs per month */
export const STANDARD_MONTHLY_WEEKLY_OFFS = 4;

export type WorkCalendarPolicyType = 'standard_4_offs' | 'custom_count' | 'weekday_pattern';

export interface WorkCalendarConfigOptions {
  policyType?: WorkCalendarPolicyType;
  weeklyOffCount?: number; // Explicit approved weekly-off count (e.g. 4, 5, 8)
  weeklyOffWeekdays?: number[]; // Weekday indices if using a weekday pattern (e.g. [0, 6])
  holidayDates?: string[]; // YYYY-MM-DD non-working full-day holiday dates
  payrollSalaryDivisor?: number | null; // Optional manual proration divisor (e.g. 30)
  manualScheduledWorkingDays?: number | null; // Optional manual Scheduled Working Days override (1..totalCalendarDays)
  clientId?: string;
  clientName?: string;
  employeeId?: string;
  notes?: string;
  approvedBy?: string;
}

export interface MonthCalendarMetrics {
  year: number;
  month: number; // 1-12
  monthStr: string; // YYYY-MM
  totalCalendarDays: number;
  weeklyOffDays: number; // Scheduled weekly off count for the month
  holidayDays: number; // Non-working full-day holidays not falling on weekly offs
  scheduledWorkingDays: number; // totalCalendarDays − weeklyOffDays − holidayDays (or manual override)
  autoScheduledWorkingDays?: number; // Always totalCalendarDays − weeklyOffDays − holidayDays
  manualScheduledWorkingDays?: number | null; // Null when automatic; 1..totalCalendarDays when manual
  isScheduledWorkingDaysManual?: boolean;
  payrollSalaryDivisor?: number | null; // Optional manual proration divisor (e.g. 30)
  policyType: WorkCalendarPolicyType;
  weeklyOffWeekdayNames: string[];
  daysBreakdown: Record<string, number>;
  isStandardPolicy: boolean;
  clientId?: string;
  employeeId?: string;
}

/** In-memory registry of saved administrator configurations per client/month */
const savedCalendarConfigurations = new Map<string, WorkCalendarConfigOptions>();

/** In-memory registry of employee-specific roster calendar exceptions per employee/month */
const savedRosterExceptions = new Map<string, number>();

/**
 * Returns total calendar days in a month (1-12), handling leap years properly.
 */
export function getCalendarDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/**
 * Calculates the exact count of specific weekdays in a month.
 * Used when an approved configuration specifically requests a weekday pattern (e.g. 5-day week).
 */
export function calculateWeeklyOffCount(
  year: number,
  month: number,
  weeklyOffWeekdays: number[] = [0]
): number {
  const totalDays = getCalendarDaysInMonth(year, month);
  let count = 0;
  for (let d = 1; d <= totalDays; d++) {
    const dayOfWeek = new Date(year, month - 1, d).getDay();
    if (weeklyOffWeekdays.includes(dayOfWeek)) {
      count++;
    }
  }
  return count;
}

/**
 * Register or update an administrator-approved monthly calendar configuration.
 */
export function setSavedCalendarConfiguration(
  monthStr: string,
  clientId: string | undefined,
  config: WorkCalendarConfigOptions
): void {
  const key = `${monthStr}_${clientId || 'all'}`;
  savedCalendarConfigurations.set(key, config);
}

/**
 * Retrieve a saved administrator configuration for a client and month.
 */
export function getSavedCalendarConfiguration(
  monthStr: string,
  clientId?: string
): WorkCalendarConfigOptions | undefined {
  if (clientId && clientId !== 'all') {
    const specific = savedCalendarConfigurations.get(`${monthStr}_${clientId}`);
    if (specific) return specific;
  }
  return savedCalendarConfigurations.get(`${monthStr}_all`);
}

/**
 * Register or update an employee roster-specific weekly-off exception for a month.
 */
export function setEmployeeRosterException(
  employeeId: string,
  monthStr: string,
  weeklyOffCount: number
): void {
  const key = `${employeeId}_${monthStr}`;
  savedRosterExceptions.set(key, weeklyOffCount);
}

/**
 * Get employee roster-specific weekly-off exception if configured.
 */
export function getEmployeeRosterException(
  employeeId: string,
  monthStr: string
): number | undefined {
  return savedRosterExceptions.get(`${employeeId}_${monthStr}`);
}

/**
 * Single Centralized Monthly Work Calendar Service.
 *
 * Implements the company's approved standard policy:
 * - Default: 4 scheduled weekly offs per month
 * - Scheduled Working Days = Calendar Days − 4
 *
 * Examples (Standard Policy):
 * - 2026-09: 30 Calendar Days, 4 Weekly Offs, 26 Scheduled Working Days
 * - 2026-10: 31 Calendar Days, 4 Weekly Offs, 27 Scheduled Working Days
 * - 2026-11: 30 Calendar Days, 4 Weekly Offs, 26 Scheduled Working Days
 * - 2026-12: 31 Calendar Days, 4 Weekly Offs, 27 Scheduled Working Days
 * - 2027-01: 31 Calendar Days, 4 Weekly Offs, 27 Scheduled Working Days
 * - 2027-02: 28 Calendar Days, 4 Weekly Offs, 24 Scheduled Working Days
 *
 * Supports:
 * - Custom approved weekly-off counts (e.g. 5, 6, 8 for 5-day week)
 * - Company-specific saved configurations
 * - Employee-specific roster exceptions
 */
export function calculateMonthCalendarMetrics(
  monthStr: string,
  configOrWeekdays?: number[] | number | WorkCalendarConfigOptions
): MonthCalendarMetrics {
  const parts = (monthStr || '').split('-');
  const year = parseInt(parts[0], 10) || new Date().getFullYear();
  const month = parseInt(parts[1], 10) || new Date().getMonth() + 1;
  const safeMonthStr = `${year}-${String(month).padStart(2, '0')}`;

  const totalCalendarDays = getCalendarDaysInMonth(year, month);

  // Compute weekday breakdown for display
  const daysBreakdown: Record<string, number> = {};
  for (let d = 1; d <= totalCalendarDays; d++) {
    const dayOfWeek = new Date(year, month - 1, d).getDay();
    const dayName = WEEKDAY_NAMES[dayOfWeek];
    daysBreakdown[dayName] = (daysBreakdown[dayName] || 0) + 1;
  }

  // Check if a saved configuration exists in the registry
  let resolvedConfig: WorkCalendarConfigOptions | undefined;
  if (configOrWeekdays && typeof configOrWeekdays === 'object' && !Array.isArray(configOrWeekdays)) {
    resolvedConfig = configOrWeekdays;
  } else {
    resolvedConfig = getSavedCalendarConfiguration(safeMonthStr);
  }

  // Check employee roster exception if employeeId is specified
  let rosterWeeklyOffs: number | undefined;
  if (resolvedConfig?.employeeId) {
    rosterWeeklyOffs = getEmployeeRosterException(resolvedConfig.employeeId, safeMonthStr);
  }

  let weeklyOffDays = 0;
  let policyType: WorkCalendarPolicyType = 'weekday_pattern';
  let weeklyOffWeekdayNames: string[] = ['Sunday'];

  if (rosterWeeklyOffs !== undefined && rosterWeeklyOffs >= 0) {
    // Employee-specific roster exception
    weeklyOffDays = rosterWeeklyOffs;
    policyType = 'custom_count';
    weeklyOffWeekdayNames = [`Roster (${weeklyOffDays} Offs)`];
  } else if (typeof configOrWeekdays === 'number') {
    // Explicit numeric weekly off count passed
    weeklyOffDays = configOrWeekdays;
    policyType = 'custom_count';
    weeklyOffWeekdayNames = [`Configured (${weeklyOffDays} Offs)`];
  } else if (resolvedConfig?.policyType === 'custom_count' && resolvedConfig.weeklyOffCount !== undefined) {
    // Saved explicit custom numeric count
    weeklyOffDays = resolvedConfig.weeklyOffCount;
    policyType = 'custom_count';
    weeklyOffWeekdayNames = [`Approved (${weeklyOffDays} Offs)`];
  } else if (Array.isArray(configOrWeekdays) && configOrWeekdays.length > 0) {
    // Explicit weekday pattern (e.g. [0] for Sunday, [0, 6] for Saturday + Sunday)
    weeklyOffDays = calculateWeeklyOffCount(year, month, configOrWeekdays);
    policyType = 'weekday_pattern';
    weeklyOffWeekdayNames = configOrWeekdays.map((w) => WEEKDAY_NAMES[w] || 'Sunday');
  } else if (
    resolvedConfig?.weeklyOffWeekdays &&
    resolvedConfig.weeklyOffWeekdays.length > 0
  ) {
    // Saved weekday pattern
    weeklyOffDays = calculateWeeklyOffCount(year, month, resolvedConfig.weeklyOffWeekdays);
    policyType = 'weekday_pattern';
    weeklyOffWeekdayNames = resolvedConfig.weeklyOffWeekdays.map((w) => WEEKDAY_NAMES[w] || 'Sunday');
  } else {
    // Default dynamic work calendar: actual Sundays [0] occurring in the selected month
    weeklyOffDays = calculateWeeklyOffCount(year, month, [0]);
    policyType = 'weekday_pattern';
    weeklyOffWeekdayNames = ['Sunday'];
  }

  // Count configured non-working full-day holidays in this month without double-counting weekly offs
  const configuredWeekdays =
    Array.isArray(configOrWeekdays) && configOrWeekdays.length > 0
      ? configOrWeekdays
      : resolvedConfig?.weeklyOffWeekdays && resolvedConfig.weeklyOffWeekdays.length > 0
      ? resolvedConfig.weeklyOffWeekdays
      : policyType === 'weekday_pattern'
      ? [0]
      : [];

  let holidayDays = 0;
  if (resolvedConfig?.holidayDates && resolvedConfig.holidayDates.length > 0) {
    const seenHolidays = new Set<string>();
    for (const hDate of resolvedConfig.holidayDates) {
      const normalized = String(hDate || '').trim();
      if (!normalized.startsWith(`${safeMonthStr}-`) || seenHolidays.has(normalized)) continue;
      const dayNum = parseInt(normalized.slice(8, 10), 10);
      if (isNaN(dayNum) || dayNum < 1 || dayNum > totalCalendarDays) continue;
      seenHolidays.add(normalized);
      const dow = new Date(year, month - 1, dayNum).getDay();
      if (!configuredWeekdays.includes(dow)) {
        holidayDays += 1;
      }
    }
  }

  // Scheduled Working Days = Calendar Days − Scheduled Weekly Offs − non-overlapping Holidays (or Manual Override)
  const autoScheduledWorkingDays = Math.max(0, totalCalendarDays - weeklyOffDays - holidayDays);
  const rawManual = resolvedConfig?.manualScheduledWorkingDays;
  const hasValidManual =
    rawManual !== undefined &&
    rawManual !== null &&
    Number.isFinite(rawManual) &&
    rawManual >= 1 &&
    rawManual <= totalCalendarDays;
  const scheduledWorkingDays = hasValidManual ? Number(rawManual) : autoScheduledWorkingDays;
  const isStandardPolicy = policyType === 'weekday_pattern' && weeklyOffWeekdayNames.length === 1 && weeklyOffWeekdayNames[0] === 'Sunday';

  return {
    year,
    month,
    monthStr: safeMonthStr,
    totalCalendarDays,
    weeklyOffDays,
    holidayDays,
    scheduledWorkingDays,
    autoScheduledWorkingDays,
    manualScheduledWorkingDays: hasValidManual ? Number(rawManual) : null,
    isScheduledWorkingDaysManual: hasValidManual,
    payrollSalaryDivisor: resolvedConfig?.payrollSalaryDivisor ?? null,
    policyType,
    weeklyOffWeekdayNames,
    daysBreakdown,
    isStandardPolicy,
    clientId: resolvedConfig?.clientId,
    employeeId: resolvedConfig?.employeeId,
  };
}

/**
 * Standard weekly off presets for quick administrator configuration.
 */
export const WEEKLY_OFF_PRESETS: {
  id: string;
  label: string;
  policyType: WorkCalendarPolicyType;
  count?: number;
  days: number[];
}[] = [
  {
    id: 'standard_4',
    label: 'Standard Policy (4 Weekly Offs / Month)',
    policyType: 'standard_4_offs',
    count: 4,
    days: [0],
  },
  {
    id: 'sat_sun',
    label: 'Saturday & Sunday (5-Day Work Week)',
    policyType: 'weekday_pattern',
    days: [0, 6],
  },
  {
    id: 'fri_only',
    label: 'Friday Only',
    policyType: 'weekday_pattern',
    days: [5],
  },
  {
    id: 'sun_only',
    label: 'Sunday Roster Pattern',
    policyType: 'weekday_pattern',
    days: [0],
  },
];

/**
 * Business Attendance Calculation Rules
 * Strict weights:
 * P = 1, PH = 1, HD = 0.5, WO = 0, A = 0, LWP = 0
 * Payable Days = P + PH + (HD × 0.5)
 * Weekly Offs, Absent days and LWP are strictly excluded from Payable Days.
 */
export function calculatePayableDays(params: {
  presentDays: number;
  publicHolidays?: number;
  halfDays?: number;
  weeklyOffs?: number;
  absentDays?: number;
  unpaidLeaves?: number;
  paidLeaves?: number;
}): number {
  const p = Number(params.presentDays) || 0;
  const ph = Number(params.publicHolidays) || 0;
  const hd = Number(params.halfDays) || 0;
  return p + ph + (hd * 0.5);
}

/**
 * Actual Working Days calculated from employee attendance records.
 * Formula: Present + Public Holidays + (0.5 × Half Days)
 * Never simply copies Payable Days or Scheduled Working Days into this field.
 */
export function calculateEmployeeWorkingDays(params: {
  presentDays: number;
  halfDays?: number;
  publicHolidays?: number;
  weeklyOffs?: number;
}): number {
  const p = Number(params.presentDays) || 0;
  const hd = Number(params.halfDays) || 0;
  const ph = Number(params.publicHolidays) || 0;
  return p + ph + (hd * 0.5);
}
