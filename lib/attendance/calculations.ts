import type {
  AttendanceCode,
  DailyAttendanceRecord,
  Employee,
  MonthlyEmployeeAttendance,
  CompanyAttendanceSummary,
  AttendanceDashboardKPIs,
  ClientCompany,
} from '@/lib/types/domain';

export interface StatusMeta {
  code: AttendanceCode;
  label: string;
  shortLabel: string;
  payableMultiplier: number;
  isLeave: boolean;
  colorClass: string;
  bgClass: string;
  borderClass: string;
}

export const ATTENDANCE_STATUSES: Record<AttendanceCode, StatusMeta> = {
  UNMARKED: {
    code: 'UNMARKED',
    label: 'Unmarked',
    shortLabel: 'Unmarked',
    payableMultiplier: 0.0,
    isLeave: false,
    colorClass: 'text-slate-600 dark:text-slate-400',
    bgClass: 'bg-slate-100 dark:bg-slate-800',
    borderClass: 'border-slate-300 dark:border-slate-700',
  },
  P: {
    code: 'P',
    label: 'Present',
    shortLabel: 'P',
    payableMultiplier: 1.0,
    isLeave: false,
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    bgClass: 'bg-emerald-50 dark:bg-emerald-950/40',
    borderClass: 'border-emerald-200 dark:border-emerald-800',
  },
  A: {
    code: 'A',
    label: 'Absent',
    shortLabel: 'A',
    payableMultiplier: 0.0,
    isLeave: false,
    colorClass: 'text-rose-700 dark:text-rose-400',
    bgClass: 'bg-rose-50 dark:bg-rose-950/40',
    borderClass: 'border-rose-200 dark:border-rose-800',
  },
  HD: {
    code: 'HD',
    label: 'Half Day',
    shortLabel: 'HD',
    payableMultiplier: 0.5,
    isLeave: false,
    colorClass: 'text-amber-700 dark:text-amber-400',
    bgClass: 'bg-amber-50 dark:bg-amber-950/40',
    borderClass: 'border-amber-200 dark:border-amber-800',
  },
  WO: {
    code: 'WO',
    label: 'Weekly Off',
    shortLabel: 'WO',
    payableMultiplier: 1.0,
    isLeave: false,
    colorClass: 'text-blue-700 dark:text-blue-400',
    bgClass: 'bg-blue-50 dark:bg-blue-950/40',
    borderClass: 'border-blue-200 dark:border-blue-800',
  },
  PL: {
    code: 'PL',
    label: 'Paid Leave',
    shortLabel: 'PL',
    payableMultiplier: 1.0,
    isLeave: true,
    colorClass: 'text-indigo-700 dark:text-indigo-400',
    bgClass: 'bg-indigo-50 dark:bg-indigo-950/40',
    borderClass: 'border-indigo-200 dark:border-indigo-800',
  },
  SL: {
    code: 'SL',
    label: 'Sick Leave',
    shortLabel: 'SL',
    payableMultiplier: 1.0,
    isLeave: true,
    colorClass: 'text-purple-700 dark:text-purple-400',
    bgClass: 'bg-purple-50 dark:bg-purple-950/40',
    borderClass: 'border-purple-200 dark:border-purple-800',
  },
  CL: {
    code: 'CL',
    label: 'Casual Leave',
    shortLabel: 'CL',
    payableMultiplier: 1.0,
    isLeave: true,
    colorClass: 'text-teal-700 dark:text-teal-400',
    bgClass: 'bg-teal-50 dark:bg-teal-950/40',
    borderClass: 'border-teal-200 dark:border-teal-800',
  },
  H: {
    code: 'H',
    label: 'Holiday',
    shortLabel: 'H',
    payableMultiplier: 1.0,
    isLeave: false,
    colorClass: 'text-cyan-700 dark:text-cyan-400',
    bgClass: 'bg-cyan-50 dark:bg-cyan-950/40',
    borderClass: 'border-cyan-200 dark:border-cyan-800',
  },
  LWP: {
    code: 'LWP',
    label: 'Leave Without Pay',
    shortLabel: 'LWP',
    payableMultiplier: 0.0,
    isLeave: true,
    colorClass: 'text-orange-700 dark:text-orange-400',
    bgClass: 'bg-orange-50 dark:bg-orange-950/40',
    borderClass: 'border-orange-200 dark:border-orange-800',
  },
  PH: {
    code: 'PH',
    label: 'Public Holiday',
    shortLabel: 'PH',
    payableMultiplier: 1.0,
    isLeave: false,
    colorClass: 'text-cyan-700 dark:text-cyan-400',
    bgClass: 'bg-cyan-50 dark:bg-cyan-950/40',
    borderClass: 'border-cyan-200 dark:border-cyan-800',
  },
  NH: {
    code: 'NH',
    label: 'National Holiday',
    shortLabel: 'NH',
    payableMultiplier: 1.0,
    isLeave: false,
    colorClass: 'text-cyan-700 dark:text-cyan-400',
    bgClass: 'bg-cyan-50 dark:bg-cyan-950/40',
    borderClass: 'border-cyan-200 dark:border-cyan-800',
  },
  CO: {
    code: 'CO',
    label: 'Compensatory Off',
    shortLabel: 'CO',
    payableMultiplier: 1.0,
    isLeave: false,
    colorClass: 'text-blue-700 dark:text-blue-400',
    bgClass: 'bg-blue-50 dark:bg-blue-950/40',
    borderClass: 'border-blue-200 dark:border-blue-800',
  },
};

/**
 * Validates whether In Time and Out Time form a valid range.
 * For ordinary same-day shifts (!isNextDay), Out Time must be later than In Time.
 * For overnight shifts (isNextDay), crossing midnight is valid.
 */
export function isTimeRangeValid(
  inTime?: string | null,
  outTime?: string | null,
  isNextDay: boolean = false
): boolean {
  if (!inTime || !outTime) return true;
  const timeRegex = /^([01]?\d|2[0-3]):([0-5]\d)$/;
  const inMatch = inTime.trim().match(timeRegex);
  const outMatch = outTime.trim().match(timeRegex);
  if (!inMatch || !outMatch) return false;

  const inMinutes = parseInt(inMatch[1], 10) * 60 + parseInt(inMatch[2], 10);
  const outMinutes = parseInt(outMatch[1], 10) * 60 + parseInt(outMatch[2], 10);

  if (isNextDay) {
    return true; // Overnight shift is valid as out time is on next day
  }
  return outMinutes > inMinutes; // Ordinary shift requires Out > In
}

/**
 * Parse time string/value from various formats into minutes from midnight (0..1439).
 * Supports:
 * - 24-hour formats ("09:00", "9:00", "18:30", "18:30:00")
 * - 12-hour AM/PM formats ("09:00 AM", "9:00 am", "06:00 PM", "6:00 pm", "12:00 AM", "12:30 PM", "11:59 PM")
 * - Excel time fractions (e.g. 0.375 = 9:00 AM, 0.75 = 6:00 PM)
 * - Date objects
 * Returns null if missing or invalid.
 */
export function parseTimeToMinutes(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;

  if (val instanceof Date) {
    return val.getHours() * 60 + val.getMinutes();
  }

  if (typeof val === 'number') {
    if (isNaN(val)) return null;
    const fraction = val < 1 && val >= 0 ? val : val - Math.floor(val);
    if (fraction > 0) {
      return Math.round(fraction * 24 * 60) % 1440;
    }
    // If it's an integer representing minutes in the day
    if (val >= 0 && val < 1440) return Math.floor(val);
    return null;
  }

  const str = String(val).trim();
  if (!str) return null;

  // 1. 12-hour AM/PM regex: e.g. "09:00 AM", "9:00am", "6:30 PM", "12:00 AM"
  const ampmMatch = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)$/i);
  if (ampmMatch) {
    let hours = parseInt(ampmMatch[1], 10);
    const minutes = parseInt(ampmMatch[2], 10);
    const period = ampmMatch[3].toLowerCase();

    if (hours === 12) {
      hours = period === 'am' ? 0 : 12;
    } else if (period === 'pm') {
      hours += 12;
    }

    if (hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60) {
      return hours * 60 + minutes;
    }
    return null;
  }

  // 2. 24-hour regex: e.g. "09:00", "9:00", "18:30", "18:30:00"
  const h24Match = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    const hours = parseInt(h24Match[1], 10);
    const minutes = parseInt(h24Match[2], 10);
    if (hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60) {
      return hours * 60 + minutes;
    }
    return null;
  }

  return null;
}

/**
 * Format minutes from midnight to HH:mm (24-hour).
 */
export function formatMinutesToTime(minutes: number): string {
  const norm = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Parse break duration into minutes.
 * Supports:
 * - integer minutes (e.g. 60, "60", "60 mins", "30m", "45 min")
 * - hours format (e.g. "1 hr", "1 hour", "1.5 hrs", "0.5 hr")
 * - time format (e.g. "01:00", "00:30")
 * - fraction of day (e.g. 0.0416666 = 1 hr)
 */
export function parseBreakToMinutes(val: any): number {
  if (val === undefined || val === null || val === '') return 0;

  if (typeof val === 'number') {
    if (isNaN(val) || val <= 0) return 0;
    // Fractional day <= 0.5 (e.g. 0.0416666 -> 1 hour)
    if (val <= 0.5) {
      return Math.round(val * 24 * 60);
    }
    return Math.max(0, Math.round(val));
  }

  const str = String(val).trim();
  if (!str) return 0;

  // Minutes regex: "60", "60 mins", "30m", "45 min"
  const minMatch = str.match(/^(\d+)\s*(?:m|min|mins|minutes)?$/i);
  if (minMatch) {
    return parseInt(minMatch[1], 10);
  }

  // Hours regex: "1 hr", "1.5 hours", "0.5 hr"
  const hrMatch = str.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours)$/i);
  if (hrMatch) {
    return Math.round(parseFloat(hrMatch[1]) * 60);
  }

  // Time format: "01:00", "00:30"
  const timeMatch = str.match(/^(\d{1,2}):(\d{2})$/);
  if (timeMatch) {
    return parseInt(timeMatch[1], 10) * 60 + parseInt(timeMatch[2], 10);
  }

  const num = Number(str);
  return isNaN(num) ? 0 : Math.max(0, Math.round(num));
}

export interface AttendanceHoursCalculation {
  netMinutes: number;
  netWorkingHours: number;
  regularHours: number;
  otHours: number;
  isNextDay: boolean;
  breakMinutes: number;
  isIncomplete: boolean;
}

/**
 * Calculate Net Working Hours, Regular Hours, and Overtime Hours.
 * Net Working Hours = Check-out Time - Check-in Time - Break Duration
 * Regular Hours = MIN(Net Working Hours, Standard Working Hours)
 * OT Hours = MAX(0, Net Working Hours - Standard Working Hours)
 * Requirements:
 * - Support AM/PM and 24-hour formats.
 * - Handle overnight shifts.
 * - Handle missing or invalid timestamps accurately without generating fake hours.
 * - Store calculations accurately in minutes.
 */
export function calculateAttendanceHours(params: {
  inTime?: string | null;
  outTime?: string | null;
  breakDuration?: string | number | null;
  status?: AttendanceCode;
  isNextDay?: boolean;
  standardDailyHours?: number; // default 8.0 hours
}): AttendanceHoursCalculation {
  const standardDailyHours = params.standardDailyHours ?? 8.0;
  const standardMinutes = standardDailyHours * 60;
  const breakMinutes = parseBreakToMinutes(params.breakDuration);

  // If status indicates absence or leave without pay, working hours are 0
  if (params.status && ['A', 'LWP'].includes(params.status)) {
    return {
      netMinutes: 0,
      netWorkingHours: 0,
      regularHours: 0,
      otHours: 0,
      isNextDay: false,
      breakMinutes,
      isIncomplete: false,
    };
  }

  // If status is Weekly Off or Holiday without punch times, return 0
  if (
    params.status &&
    ['WO', 'H', 'PH', 'NH', 'CO', 'PL', 'SL', 'CL'].includes(params.status) &&
    (!params.inTime || !params.outTime)
  ) {
    return {
      netMinutes: 0,
      netWorkingHours: 0,
      regularHours: 0,
      otHours: 0,
      isNextDay: false,
      breakMinutes,
      isIncomplete: false,
    };
  }

  const inMinutes = parseTimeToMinutes(params.inTime);
  const outMinutes = parseTimeToMinutes(params.outTime);

  // Missing or invalid timestamps -> Do not generate fake working hours for incomplete records
  if (inMinutes === null || outMinutes === null) {
    return {
      netMinutes: 0,
      netWorkingHours: 0,
      regularHours: 0,
      otHours: 0,
      isNextDay: false,
      breakMinutes,
      isIncomplete: true,
    };
  }

  // Determine elapsed time and overnight shift
  let isOvernight = false;
  let elapsedMinutes = 0;

  if (params.isNextDay === true) {
    isOvernight = true;
    elapsedMinutes = outMinutes + 24 * 60 - inMinutes;
  } else if (params.isNextDay === false) {
    isOvernight = false;
    elapsedMinutes = outMinutes - inMinutes;
  } else {
    // Auto-detect overnight shift if check-out time is earlier than check-in time
    if (outMinutes < inMinutes) {
      isOvernight = true;
      elapsedMinutes = outMinutes + 24 * 60 - inMinutes;
    } else {
      isOvernight = false;
      elapsedMinutes = outMinutes - inMinutes;
    }
  }

  if (elapsedMinutes <= 0) {
    return {
      netMinutes: 0,
      netWorkingHours: 0,
      regularHours: 0,
      otHours: 0,
      isNextDay: isOvernight,
      breakMinutes,
      isIncomplete: false,
    };
  }

  // Net Working Minutes = Elapsed Minutes - Break Duration
  const netMinutes = Math.max(0, elapsedMinutes - breakMinutes);
  const netWorkingHours = Math.round((netMinutes / 60) * 10) / 10;

  // Regular Hours = MIN(Net Working Hours, Standard Working Hours)
  const regularMinutes = Math.min(netMinutes, standardMinutes);
  const regularHours = Math.round((regularMinutes / 60) * 10) / 10;

  // OT Hours = MAX(0, Net Working Hours - Standard Working Hours)
  const otMinutes = Math.max(0, netMinutes - standardMinutes);
  const otHours = Math.round((otMinutes / 60) * 10) / 10;

  return {
    netMinutes,
    netWorkingHours,
    regularHours,
    otHours,
    isNextDay: isOvernight,
    breakMinutes,
    isIncomplete: false,
  };
}

/**
 * Calculate working hours automatically from In Time, Out Time, and optional Break Duration.
 * Backward-compatible helper that delegates to calculateAttendanceHours.
 * Never generates fake hours for incomplete records.
 */
export function calculateWorkingHours(
  inTime?: string | null,
  outTime?: string | null,
  status?: AttendanceCode,
  isNextDay?: boolean,
  breakDuration?: string | number | null
): number {
  const result = calculateAttendanceHours({
    inTime,
    outTime,
    status,
    isNextDay,
    breakDuration,
  });
  return result.netWorkingHours;
}

export interface EmployeeEligibilityResult {
  isEligible: boolean;
  reason?: string;
  badgeText?: string;
}

/**
 * Check whether employee is eligible for attendance on a given date.
 * Enforces:
 * - Active: eligible
 * - Inactive: excluded from normal attendance
 * - Resigned: cannot record after resignation date
 * - Relieved: cannot record after relieving date
 */
export function checkEmployeeEligibility(
  emp: Employee,
  attendanceDate: string
): EmployeeEligibilityResult {
  if (emp.status === 'inactive') {
    return {
      isEligible: false,
      reason: 'Employee is inactive. Normal attendance is restricted.',
      badgeText: 'Inactive',
    };
  }

  if (emp.status === 'relieved') {
    if (emp.relievingDate && attendanceDate > emp.relievingDate) {
      return {
        isEligible: false,
        reason: `Employee was relieved on ${emp.relievingDate}. Attendance cannot be recorded after relieving date.`,
        badgeText: `Relieved (${emp.relievingDate})`,
      };
    }
    if (!emp.relievingDate) {
      return {
        isEligible: false,
        reason: 'Employee status is relieved. Normal attendance is restricted.',
        badgeText: 'Relieved',
      };
    }
  }

  if (emp.status === 'resigned') {
    const endDt = emp.spotResignationDate || emp.relievingDate || emp.noticeGivenDate;
    if (endDt && attendanceDate > endDt) {
      return {
        isEligible: false,
        reason: `Employee resigned effective ${endDt}. Attendance cannot be recorded after employment end date.`,
        badgeText: `Resigned (${endDt})`,
      };
    }
    if (!endDt) {
      return {
        isEligible: false,
        reason: 'Employee status is resigned. Normal attendance is restricted.',
        badgeText: 'Resigned',
      };
    }
  }

  if (emp.status === 'archived') {
    return {
      isEligible: false,
      reason: 'Employee record is archived.',
      badgeText: 'Archived',
    };
  }

  return { isEligible: true };
}

/**
 * Returns number of days in a given year and month (1-12)
 */
export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/**
 * Format date to YYYY-MM-DD
 */
export function formatDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Compute aggregated monthly attendance for all provided employees.
 */
export function calculateMonthlyAttendance(
  employees: Employee[],
  dailyRecords: DailyAttendanceRecord[],
  year: number,
  month: number
): MonthlyEmployeeAttendance[] {
  const period = `${year}-${String(month).padStart(2, '0')}`;
  const totalCalendarDays = getDaysInMonth(year, month);

  // Group daily records by both employeeId and employeeCode for bulletproof matching
  const recordsByEmp = new Map<string, DailyAttendanceRecord[]>();
  for (const record of dailyRecords) {
    if (record.date.startsWith(period)) {
      const keys = [
        record.employeeId,
        record.employeeCode,
        (record as any).employee_id,
        (record as any).employee_code,
      ]
        .filter(Boolean)
        .map((k) => String(k).trim().toUpperCase());

      const uniqueKeys = Array.from(new Set(keys));
      for (const k of uniqueKeys) {
        const list = recordsByEmp.get(k) || [];
        list.push(record);
        recordsByEmp.set(k, list);
      }
    }
  }

  return employees.map((emp) => {
    const candidateKeys = [
      emp.id,
      emp.employeeCode,
      emp.employeeId,
      emp.oldCode,
      (emp as any).employee_code,
      (emp as any).employee_id,
    ]
      .filter(Boolean)
      .map((k) => String(k).trim().toUpperCase());

    let empRecords: DailyAttendanceRecord[] = [];
    for (const key of candidateKeys) {
      const found = recordsByEmp.get(key);
      if (found && found.length > 0) {
        empRecords = found;
        break;
      }
    }
    const dailyStatuses: Record<string, AttendanceCode> = {};
    const dailyMap: Record<string, DailyAttendanceRecord> = {};

    let presentDays = 0;
    let absentDays = 0;
    let halfDays = 0;
    let paidLeave = 0;
    let sickLeave = 0;
    let casualLeave = 0;
    let weeklyOff = 0;
    let holidays = 0;
    let leaveWithoutPay = 0;
    let otHours = 0;
    let totalWorkingHours = 0;
    let totalRegularHours = 0;
    let totalCalculatedOtHours = 0;
    let totalApprovedOtHours = 0;
    let lateArrivals = 0;
    let earlyDepartures = 0;

    for (const rec of empRecords) {
      dailyStatuses[rec.date] = rec.status;
      dailyMap[rec.date] = rec;
      const wHrs = rec.workingHours || 0;
      const regHrs = rec.regularHours ?? Math.min(wHrs, 8.0);
      const calcOt = rec.otHours || Math.max(0, wHrs - 8.0);
      const appOt =
        rec.approvedOtHours !== undefined && rec.approvedOtHours !== null && rec.approvedOtHours > 0
          ? rec.approvedOtHours
          : calcOt;

      otHours += calcOt;
      totalWorkingHours += wHrs;
      totalRegularHours += regHrs;
      totalCalculatedOtHours += calcOt;
      totalApprovedOtHours += appOt;

      // Late arrival check (after 09:15 AM)
      if (rec.inTime) {
        const inMin = parseTimeToMinutes(rec.inTime);
        if (inMin !== null && inMin > (9 * 60 + 15)) {
          lateArrivals += 1;
        }
      }

      // Early departure check (before 05:45 PM for same-day shifts)
      if (rec.outTime && !rec.isNextDay) {
        const outMin = parseTimeToMinutes(rec.outTime);
        if (outMin !== null && outMin < (17 * 60 + 45)) {
          earlyDepartures += 1;
        }
      }

      switch (rec.status) {
        case 'P':
          presentDays += 1;
          break;
        case 'A':
          absentDays += 1;
          break;
        case 'HD':
          halfDays += 1;
          break;
        case 'WO':
        case 'CO':
          weeklyOff += 1;
          break;
        case 'PL':
          paidLeave += 1;
          break;
        case 'SL':
          sickLeave += 1;
          break;
        case 'CL':
          casualLeave += 1;
          break;
        case 'H':
        case 'PH':
        case 'NH':
          holidays += 1;
          break;
        case 'LWP':
          leaveWithoutPay += 1;
          break;
        default:
          break;
      }
    }

    const totalWorkingDays = presentDays + halfDays * 0.5;
    const leaveDays = paidLeave + sickLeave + casualLeave + leaveWithoutPay;

    // Standard formula:
    // Payable Days = Present + Paid Leave + Sick Leave + Casual Leave + Weekly Off + Holidays + (Half Days * 0.5)
    const totalPayableDays =
      presentDays +
      paidLeave +
      sickLeave +
      casualLeave +
      weeklyOff +
      holidays +
      halfDays * 0.5;

    const recordedDays = Object.keys(dailyStatuses).length;
    let unrecordedEligibleDays = 0;
    for (let d = 1; d <= totalCalendarDays; d++) {
      const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (!dailyStatuses[dayStr]) {
        if (checkEmployeeEligibility(emp, dayStr).isEligible) {
          unrecordedEligibleDays += 1;
        }
      }
    }
    const missingDays = unrecordedEligibleDays;

    return {
      employeeId: emp.id,
      employeeCode: emp.employeeCode || emp.employeeId || '',
      oldCode: emp.oldCode || '',
      employeeName: emp.name,
      companyId: emp.currentClientId,
      companyName: emp.currentClientName,
      department: emp.department || 'General',
      designation: emp.designation || 'Staff',
      location: emp.workLocation || emp.location || '',
      status: emp.status,
      month,
      year,
      period,
      totalWorkingDays: Math.round(totalWorkingDays * 10) / 10,
      presentDays,
      absentDays,
      halfDays,
      paidLeave,
      sickLeave,
      casualLeave,
      leaveDays,
      weeklyOff,
      holidays,
      leaveWithoutPay,
      totalWorkingHours: Math.round(totalWorkingHours * 10) / 10,
      totalRegularHours: Math.round(totalRegularHours * 10) / 10,
      otHours: Math.round(otHours * 10) / 10,
      totalCalculatedOtHours: Math.round(totalCalculatedOtHours * 10) / 10,
      totalApprovedOtHours: Math.round(totalApprovedOtHours * 10) / 10,
      lateArrivals,
      earlyDepartures,
      totalCalendarDays,
      totalPayableDays: Math.round(totalPayableDays * 10) / 10,
      missingDays,
      dailyStatuses,
      dailyRecords: dailyMap,
    };
  });
}

export interface DailyAttendanceSummaryCounts {
  companyName?: string;
  attendanceDate: string;
  totalEligibleEmployees: number;
  present: number;
  absent: number;
  halfDay: number;
  weeklyOff: number;
  paidLeave: number;
  sickLeave: number;
  casualLeave: number;
  holiday: number;
  leaveWithoutPay: number;
  totalLeave: number;
  unmarked: number;
  savedCount: number;
  unsavedCount: number;
}

/**
 * Calculate accurate daily attendance summary counts for a set of employees
 * and records (or in-memory state).
 */
export function calculateDailyAttendanceSummary(
  employees: Employee[],
  dailyRecords: DailyAttendanceRecord[],
  selectedDate: string,
  localRowStates?: Record<string, { status: AttendanceCode; isModified?: boolean }>
): DailyAttendanceSummaryCounts {
  const eligibleEmployees = employees.filter(
    (e) => checkEmployeeEligibility(e, selectedDate).isEligible
  );

  const existingMap = new Map<string, DailyAttendanceRecord>();
  for (const r of dailyRecords) {
    if (r.date === selectedDate) {
      if (r.employeeId) existingMap.set(String(r.employeeId).toUpperCase(), r);
      if (r.employeeCode) existingMap.set(String(r.employeeCode).toUpperCase(), r);
      if ((r as any).employee_id) existingMap.set(String((r as any).employee_id).toUpperCase(), r);
      if ((r as any).employee_code) existingMap.set(String((r as any).employee_code).toUpperCase(), r);
    }
  }

  let present = 0;
  let absent = 0;
  let halfDay = 0;
  let weeklyOff = 0;
  let paidLeave = 0;
  let sickLeave = 0;
  let casualLeave = 0;
  let holiday = 0;
  let leaveWithoutPay = 0;
  let unmarked = 0;
  let savedCount = 0;
  let unsavedCount = 0;

  for (const emp of eligibleEmployees) {
    const candidateKeys = [
      emp.id,
      emp.employeeCode,
      emp.employeeId,
      (emp as any).employee_code,
      (emp as any).employee_id,
    ]
      .filter(Boolean)
      .map((k) => String(k).toUpperCase());

    let local = undefined;
    let dbRec: DailyAttendanceRecord | undefined = undefined;

    if (localRowStates) {
      for (const k of candidateKeys) {
        if (localRowStates[k]) {
          local = localRowStates[k];
          break;
        }
      }
    }

    for (const k of candidateKeys) {
      if (existingMap.has(k)) {
        dbRec = existingMap.get(k);
        break;
      }
    }

    const status = local ? local.status : dbRec ? dbRec.status : 'UNMARKED';

    if (dbRec && (!local || !local.isModified)) {
      savedCount += 1;
    } else if (local?.isModified) {
      unsavedCount += 1;
    }

    switch (status) {
      case 'P':
        present += 1;
        break;
      case 'A':
        absent += 1;
        break;
      case 'HD':
        halfDay += 1;
        break;
      case 'WO':
      case 'CO':
        weeklyOff += 1;
        break;
      case 'PL':
        paidLeave += 1;
        break;
      case 'SL':
        sickLeave += 1;
        break;
      case 'CL':
        casualLeave += 1;
        break;
      case 'H':
      case 'PH':
      case 'NH':
        holiday += 1;
        break;
      case 'LWP':
        leaveWithoutPay += 1;
        break;
      case 'UNMARKED':
      default:
        unmarked += 1;
        break;
    }
  }

  const totalLeave = paidLeave + sickLeave + casualLeave + leaveWithoutPay;

  return {
    attendanceDate: selectedDate,
    totalEligibleEmployees: eligibleEmployees.length,
    present,
    absent,
    halfDay,
    weeklyOff,
    paidLeave,
    sickLeave,
    casualLeave,
    holiday,
    leaveWithoutPay,
    totalLeave,
    unmarked,
    savedCount,
    unsavedCount,
  };
}

/**
 * Compute KPI stats for the Attendance Dashboard
 */
export function computeAttendanceKPIs(
  employees: Employee[],
  dailyRecords: DailyAttendanceRecord[],
  selectedDate: string,
  year: number,
  month: number,
  selectedCompanyId = 'all',
  localRowStates?: Record<string, { status: AttendanceCode; isModified?: boolean }>
): AttendanceDashboardKPIs {
  const activeEmployees = employees.filter((e) => e.status === 'active');
  const totalActiveEmployees = activeEmployees.length;

  // Distinct companies represented in current filtered employee set
  const distinctCompanyIds = new Set<string>();
  for (const emp of employees) {
    if (emp.currentClientId) distinctCompanyIds.add(emp.currentClientId);
  }
  const totalCompanies = selectedCompanyId !== 'all' ? 1 : distinctCompanyIds.size;

  // Use the detailed daily summary for accuracy
  const summary = calculateDailyAttendanceSummary(
    employees,
    dailyRecords,
    selectedDate,
    localRowStates
  );

  // Weekly attendance summary (last 7 days from selectedDate)
  const selDateObj = new Date(selectedDate);
  const weekDates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(selDateObj);
    d.setDate(d.getDate() - i);
    weekDates.push(formatDateISO(d));
  }

  const weekRecords = dailyRecords.filter((r) => weekDates.includes(r.date));
  const weeklyPresentDays = weekRecords.filter((r) => r.status === 'P' || r.status === 'HD').length;
  const weeklyTotalDays = weekRecords.length;
  const weeklyAttendanceRate =
    weeklyTotalDays > 0 ? Math.round((weeklyPresentDays / weeklyTotalDays) * 100) : 0;

  // Monthly summary
  const period = `${year}-${String(month).padStart(2, '0')}`;
  const monthRecords = dailyRecords.filter((r) => r.date.startsWith(period));
  const monthPresent = monthRecords.filter((r) => r.status === 'P' || r.status === 'HD').length;
  const monthTotal = monthRecords.length;
  const monthlyAttendanceRate =
    monthTotal > 0 ? Math.round((monthPresent / monthTotal) * 100) : 0;

  const monthlyPayableDays = monthRecords.reduce((acc, r) => {
    const mult = ATTENDANCE_STATUSES[r.status]?.payableMultiplier ?? 0;
    return acc + mult;
  }, 0);

  return {
    totalCompanies,
    totalActiveEmployees,
    presentToday: summary.present,
    absentToday: summary.absent,
    halfDayToday: summary.halfDay,
    onLeaveToday: summary.totalLeave,
    weeklyOffToday: summary.weeklyOff,
    unmarkedToday: summary.unmarked,
    weeklyAttendanceRate,
    weeklyPresentDays,
    weeklyTotalDays,
    monthlyAttendanceRate,
    monthlyTotalWorkdays: monthTotal,
    monthlyPayableDays: Math.round(monthlyPayableDays * 10) / 10,
  };
}

/**
 * Company-wise attendance aggregations
 */
export function calculateCompanySummaries(
  clients: ClientCompany[],
  monthlyData: MonthlyEmployeeAttendance[]
): CompanyAttendanceSummary[] {
  return clients.map((client) => {
    const companyRecords = monthlyData.filter(
      (m) => m.companyId === client.id || m.companyName === client.name
    );

    const totalEmployees = companyRecords.length;
    const activeEmployees = companyRecords.filter((r) => r.status === 'active').length;

    let totalPresentDays = 0;
    let totalAbsentDays = 0;
    let totalHalfDays = 0;
    let totalLeaveDays = 0;
    let totalWeeklyOffDays = 0;
    let totalOTHours = 0;

    for (const r of companyRecords) {
      totalPresentDays += r.presentDays;
      totalAbsentDays += r.absentDays;
      totalHalfDays += r.halfDays;
      totalLeaveDays += r.paidLeave + r.sickLeave + r.casualLeave + r.leaveWithoutPay;
      totalWeeklyOffDays += r.weeklyOff;
      totalOTHours += r.otHours;
    }

    const totalTrackedDays =
      totalPresentDays + totalAbsentDays + totalHalfDays + totalLeaveDays;
    const averageAttendanceRate =
      totalTrackedDays > 0
        ? Math.round(((totalPresentDays + totalHalfDays * 0.5) / totalTrackedDays) * 100)
        : 0;

    return {
      companyId: client.id,
      companyName: client.name,
      companyCode: client.code,
      totalEmployees,
      activeEmployees,
      totalPresentDays,
      totalAbsentDays,
      totalHalfDays,
      totalLeaveDays,
      totalWeeklyOffDays,
      totalOTHours: Math.round(totalOTHours * 10) / 10,
      averageAttendanceRate,
    };
  });
}

export interface MonthlyAttendanceOverviewKPIs {
  year: number;
  month: number;
  period: string;
  totalActiveEmployees: number;
  totalEligibleEmployees: number;
  totalCompanies: number;
  // Totals across employee-days in the month
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyOffDays: number;
  paidLeaveDays: number;
  sickLeaveDays: number;
  casualLeaveDays: number;
  holidayDays: number;
  leaveWithoutPayDays: number;
  totalLeaveDays: number;
  unmarkedDays: number;
  totalPayableDays: number;
  totalOtHours: number;
  attendancePercentage: number;
  // Distinct employee counts in the month
  employeesWithPresent: number;
  employeesWithAbsent: number;
  employeesWithHalfDay: number;
  employeesWithWeeklyOff: number;
  employeesWithPaidLeave: number;
  employeesWithSickLeave: number;
  employeesWithCasualLeave: number;
  employeesWithHoliday: number;
  employeesWithLwp: number;
  employeesWithUnmarked: number;
}

/**
 * Compute unified, 100% consistent live monthly attendance KPIs across
 * the Dashboard, Monthly Register, and Company Summaries.
 */
export function calculateMonthlyAttendanceOverview(
  monthlyData: MonthlyEmployeeAttendance[],
  year: number,
  month: number,
  selectedCompanyId = 'all'
): MonthlyAttendanceOverviewKPIs {
  const period = `${year}-${String(month).padStart(2, '0')}`;
  const filtered =
    selectedCompanyId && selectedCompanyId !== 'all'
      ? monthlyData.filter((m) => m.companyId === selectedCompanyId)
      : monthlyData;

  const activeEmployees = filtered.filter((m) => m.status === 'active');
  const distinctCompanies = new Set(filtered.map((m) => m.companyId).filter(Boolean));

  let presentDays = 0;
  let absentDays = 0;
  let halfDays = 0;
  let weeklyOffDays = 0;
  let paidLeaveDays = 0;
  let sickLeaveDays = 0;
  let casualLeaveDays = 0;
  let holidayDays = 0;
  let leaveWithoutPayDays = 0;
  let unmarkedDays = 0;
  let totalPayableDays = 0;
  let totalOtHours = 0;

  let employeesWithPresent = 0;
  let employeesWithAbsent = 0;
  let employeesWithHalfDay = 0;
  let employeesWithWeeklyOff = 0;
  let employeesWithPaidLeave = 0;
  let employeesWithSickLeave = 0;
  let employeesWithCasualLeave = 0;
  let employeesWithHoliday = 0;
  let employeesWithLwp = 0;
  let employeesWithUnmarked = 0;

  for (const row of activeEmployees) {
    presentDays += row.presentDays;
    absentDays += row.absentDays;
    halfDays += row.halfDays;
    weeklyOffDays += row.weeklyOff;
    paidLeaveDays += row.paidLeave;
    sickLeaveDays += row.sickLeave;
    casualLeaveDays += row.casualLeave;
    holidayDays += row.holidays;
    leaveWithoutPayDays += row.leaveWithoutPay;
    unmarkedDays += row.missingDays;
    totalPayableDays += row.totalPayableDays;
    totalOtHours += row.otHours;

    if (row.presentDays > 0) employeesWithPresent += 1;
    if (row.absentDays > 0) employeesWithAbsent += 1;
    if (row.halfDays > 0) employeesWithHalfDay += 1;
    if (row.weeklyOff > 0) employeesWithWeeklyOff += 1;
    if (row.paidLeave > 0) employeesWithPaidLeave += 1;
    if (row.sickLeave > 0) employeesWithSickLeave += 1;
    if (row.casualLeave > 0) employeesWithCasualLeave += 1;
    if (row.holidays > 0) employeesWithHoliday += 1;
    if (row.leaveWithoutPay > 0) employeesWithLwp += 1;
    if (row.missingDays > 0) employeesWithUnmarked += 1;
  }

  const totalLeaveDays = paidLeaveDays + sickLeaveDays + casualLeaveDays + leaveWithoutPayDays;
  const totalTrackedWorkingDays = presentDays + absentDays + halfDays + totalLeaveDays;

  const attendancePercentage =
    totalTrackedWorkingDays > 0
      ? Math.round(((presentDays + halfDays * 0.5) / totalTrackedWorkingDays) * 100)
      : 0;

  return {
    year,
    month,
    period,
    totalActiveEmployees: activeEmployees.length,
    totalEligibleEmployees: filtered.length,
    totalCompanies: selectedCompanyId !== 'all' ? 1 : distinctCompanies.size,
    presentDays,
    absentDays,
    halfDays,
    weeklyOffDays,
    paidLeaveDays,
    sickLeaveDays,
    casualLeaveDays,
    holidayDays,
    leaveWithoutPayDays,
    totalLeaveDays,
    unmarkedDays,
    totalPayableDays: Math.round(totalPayableDays * 10) / 10,
    totalOtHours: Math.round(totalOtHours * 10) / 10,
    attendancePercentage,
    employeesWithPresent,
    employeesWithAbsent,
    employeesWithHalfDay,
    employeesWithWeeklyOff,
    employeesWithPaidLeave,
    employeesWithSickLeave,
    employeesWithCasualLeave,
    employeesWithHoliday,
    employeesWithLwp,
    employeesWithUnmarked,
  };
}
