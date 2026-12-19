import type { Employee, DailyAttendanceRecord, AttendanceCode } from '@/lib/types/domain';
import {
  ATTENDANCE_IMPORT_COLUMNS,
  ATTENDANCE_TEMPLATE_STANDARD_COLUMNS,
  ATTENDANCE_TEMPLATE_7_COLUMNS,
  ATTENDANCE_TEMPLATE_10_COLUMNS,
  ATTENDANCE_CODE_ENUM,
  timeFormatRegex,
  dateFormatRegex,
  type ParsedAttendanceImportRow,
} from '@/lib/validations/attendance';
import {
  parseTimeToMinutes,
  formatMinutesToTime,
  parseBreakToMinutes,
  calculateAttendanceHours,
  calculateWorkingHours,
  calculatePresentDays,
  calculatePayableDays,
  calculateTotalWorkingDays,
} from '@/lib/attendance/calculations';
import { getCompanySalaryPolicyDefaults } from '@/lib/salary/calculations';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const MONTH_LOOKUP: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

/**
 * Normalize date string from various common formats (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, Date, or Excel serial number).
 * Validates calendar dates strictly without silent rollover.
 */
export function normalizeDate(val: any): string {
  if (!val && val !== 0) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'number') {
    const utc_days = Math.floor(val - 25569);
    const utc_value = utc_days * 86400;
    const date_info = new Date(utc_value * 1000);
    if (isNaN(date_info.getTime())) return String(val);
    const y = date_info.getUTCFullYear();
    const m = String(date_info.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date_info.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const str = String(val).trim();
  const isValidCalendarDate = (y: number, m: number, d: number): boolean => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };

  if (dateFormatRegex.test(str)) {
    const [y, m, d] = str.split('-').map(Number);
    return isValidCalendarDate(y, m, d) ? str : str;
  }

  // DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return str;
  }

  return str;
}

export const STANDARD_ERP_ATTENDANCE_CODES = new Set<AttendanceCode>([
  'P',
  'A',
  'HD',
  'WO',
  'PH',
  'PL',
  'SL',
  'CL',
  'L',
  'H',
  'LWP',
  'NH',
  'FH',
  'CHD',
  'CO',
]);

/**
 * Resolve an Excel attendance status code using company-specific mappings first,
 * then canonical ERP codes. Never guesses unknown codes.
 */
export function resolveAttendanceStatusCode(
  val: any,
  companyCodeMappings?: Record<string, AttendanceCode>
): { code: AttendanceCode | null; originalCode: string; isCustomMapped: boolean } {
  const originalCode = val !== undefined && val !== null ? String(val).trim() : '';
  const upper = originalCode.toUpperCase();
  if (!upper) return { code: null, originalCode: '', isCustomMapped: false };

  if (companyCodeMappings) {
    const mapped = companyCodeMappings[upper] || companyCodeMappings[originalCode];
    if (mapped && STANDARD_ERP_ATTENDANCE_CODES.has(mapped)) {
      return { code: mapped, originalCode, isCustomMapped: true };
    }
  }

  if (STANDARD_ERP_ATTENDANCE_CODES.has(upper as AttendanceCode)) {
    return { code: upper as AttendanceCode, originalCode, isCustomMapped: false };
  }

  return { code: null, originalCode, isCustomMapped: false };
}

/**
 * Normalize time string into 24-hour HH:mm.
 * Supports AM/PM, 24-hr, decimal fractions, and Date objects.
 */
export function normalizeTime(val: any): string {
  if (val === undefined || val === null || val === '') return '';
  const minutes = parseTimeToMinutes(val);
  if (minutes === null) return '';
  return formatMinutesToTime(minutes);
}

/**
 * Map monthly matrix short codes into canonical AttendanceCode
 * P -> Present (P)
 * A -> Absent (A)
 * WO -> Weekly Off (WO)
 * PH / H -> Public Holiday (H or PH)
 * HD -> Half Day (HD)
 * PL -> Paid Leave (PL)
 * SL -> Sick Leave (SL)
 * CL -> Casual Leave (CL)
 * LWP -> Leave Without Pay (LWP)
 * CO -> Comp Off (CO)
 */
export function normalizeMatrixStatusCode(val: any): AttendanceCode | null {
  if (val === undefined || val === null) return null;
  const s = String(val).trim().toUpperCase();
  if (!s) return null;

  if (s === 'P' || s === 'PRESENT' || s === 'OD' || s === 'ON DUTY' || s === 'ONDUTY') return 'P';
  if (s === 'A' || s === 'ABSENT') return 'A';
  if (
    s === 'WO' ||
    s === 'WD' ||
    s === 'WEEKLY OFF' ||
    s === 'WEEKLYOFF' ||
    s === 'WEEKLY DAY OFF' ||
    s === 'OFF'
  ) {
    return 'WO';
  }
  if (s === 'PH' || s === 'PUBLIC HOLIDAY' || s === 'PUBLICHOLIDAY') {
    return 'PH';
  }
  if (s === 'NH' || s === 'NATIONAL HOLIDAY' || s === 'NATIONALHOLIDAY') {
    return 'NH';
  }
  if (s === 'FH' || s === 'FESTIVAL HOLIDAY' || s === 'FESTIVALHOLIDAY') {
    return 'FH';
  }
  if (s === 'CHD' || s === 'COMPENSATORY HOLIDAY' || s === 'COMPENSATORYHOLIDAY') {
    return 'CHD';
  }
  if (s === 'H' || s === 'HOLIDAY') {
    return 'H';
  }
  if (s === 'HD' || s === 'HALF DAY' || s === 'HALFDAY' || s === 'HALF') return 'HD';
  if (s === 'L' || s === 'LEAVE' || s === 'GENERAL LEAVE' || s === 'GENERALLEAVE') return 'L';
  if (s === 'PL' || s === 'PAID LEAVE' || s === 'PAIDLEAVE') return 'PL';
  if (s === 'SL' || s === 'SICK LEAVE' || s === 'SICKLEAVE') return 'SL';
  if (s === 'CL' || s === 'CASUAL LEAVE' || s === 'CASUALLEAVE') return 'CL';
  if (s === 'LWP' || s === 'LOP' || s === 'LEAVE WITHOUT PAY') return 'LWP';
  if (s === 'CO' || s === 'COMP OFF' || s === 'COMPOFF') return 'CO';
  if (s === 'UNMARKED') return 'UNMARKED';

  return null;
}

/**
 * Extract attendance month and year from sheet name or top metadata rows
 */
export function extractMonthYearFromSheet(
  rawRows: any[][],
  sheetName?: string
): { year: number; month: number; label: string } | null {
  // 1. Try sheetName first
  if (sheetName) {
    const fromName = matchMonthYearText(sheetName);
    if (fromName) return fromName;
  }

  // 2. Scan top 15 rows in raw cells
  const scanLimit = Math.min(rawRows.length, 15);
  for (let r = 0; r < scanLimit; r++) {
    const row = rawRows[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (cell === undefined || cell === null || cell === '') continue;

      // If cell is an Excel Date object or serial number
      if (cell instanceof Date) {
        const y = cell.getFullYear();
        const m = cell.getMonth() + 1;
        if (y >= 2020 && y <= 2040) {
          return { year: y, month: m, label: `${MONTH_NAMES[m - 1]} ${y}` };
        }
      }

      const str = String(cell).trim();
      const matched = matchMonthYearText(str);
      if (matched) return matched;
    }
  }

  return null;
}

function matchMonthYearText(text: string): { year: number; month: number; label: string } | null {
  if (!text) return null;
  const clean = text.toLowerCase().replace(/[\t\r\n]+/g, ' ').trim();

  // Pattern A: "Month YYYY" e.g. "October 2026", "Nov-2026", "Attendance for October 2026"
  const monthNameRegex = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b[_\s\-]*(20\d{2})\b/i;
  const matchA = clean.match(monthNameRegex);
  if (matchA) {
    const mName = matchA[1].toLowerCase();
    const year = parseInt(matchA[2], 10);
    const month = MONTH_LOOKUP[mName];
    if (month && year >= 2020 && year <= 2040) {
      return { year, month, label: `${MONTH_NAMES[month - 1]} ${year}` };
    }
  }

  // Pattern B: "YYYY Month" e.g. "2026 October", "2026-Nov"
  const yearMonthRegex = /\b(20\d{2})[_\s\-]+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/i;
  const matchB = clean.match(yearMonthRegex);
  if (matchB) {
    const year = parseInt(matchB[1], 10);
    const mName = matchB[2].toLowerCase();
    const month = MONTH_LOOKUP[mName];
    if (month && year >= 2020 && year <= 2040) {
      return { year, month, label: `${MONTH_NAMES[month - 1]} ${year}` };
    }
  }

  // Pattern C: YYYY-MM e.g. "2026-10", "2026/10"
  const yyyyMmRegex = /\b(20\d{2})[\/\-_](0?[1-9]|1[0-2])\b/;
  const matchC = clean.match(yyyyMmRegex);
  if (matchC) {
    const year = parseInt(matchC[1], 10);
    const month = parseInt(matchC[2], 10);
    if (month >= 1 && month <= 12 && year >= 2020 && year <= 2040) {
      return { year, month, label: `${MONTH_NAMES[month - 1]} ${year}` };
    }
  }

  // Pattern D: MM-YYYY e.g. "10-2026", "11/2026"
  const mmYyyyRegex = /\b(0?[1-9]|1[0-2])[\/\-_](20\d{2})\b/;
  const matchD = clean.match(mmYyyyRegex);
  if (matchD) {
    const month = parseInt(matchD[1], 10);
    const year = parseInt(matchD[2], 10);
    if (month >= 1 && month <= 12 && year >= 2020 && year <= 2040) {
      return { year, month, label: `${MONTH_NAMES[month - 1]} ${year}` };
    }
  }

  return null;
}

export interface MatrixSheetDetection {
  format: 'matrix' | 'rowwise';
  headerRowIndex: number;
  empIdColIndex: number;
  nameColIndex: number;
  dayCols: Map<number, number>; // day number (1..31) -> column index
  summaryCols: Set<number>;
  totalWdColIndex: number;
  totalOtColIndex: number;
}

/**
 * Automatically inspect sheet rows to determine if file is Monthly Matrix or Row-Wise,
 * detecting the header row, EMP ID column, NAME column, and Day 1..31 columns.
 */
export function detectAttendanceSheetFormat(
  rawRows: any[][],
  forcedHeaderRowIndex?: number
): MatrixSheetDetection {
  const scanLimit = Math.min(rawRows.length, 25);
  const rowIndicesToCheck =
    forcedHeaderRowIndex !== undefined &&
    forcedHeaderRowIndex >= 0 &&
    forcedHeaderRowIndex < rawRows.length
      ? [forcedHeaderRowIndex]
      : Array.from({ length: scanLimit }, (_, i) => i);

  // Check for Monthly Matrix format first
  for (const r of rowIndicesToCheck) {
    const row = rawRows[r];
    if (!Array.isArray(row) || row.length === 0) continue;

    let empIdCol = -1;
    let nameCol = -1;
    let totalWdCol = -1;
    let totalOtCol = -1;
    const dayCols = new Map<number, number>();
    const summaryCols = new Set<number>();

    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (cell === undefined || cell === null) continue;
      const valStr = String(cell).replace(/[\r\n\t]+/g, ' ').trim();
      const cleanHeader = valStr.replace(/\./g, '').replace(/\s+/g, ' ').trim();

      // Check for S.No / Serial No
      if (/^(s\s*no|serial|sl\s*no|serial\s*no)$/i.test(cleanHeader)) {
        summaryCols.add(c);
        continue;
      }

      // Check for EMP ID column
      if (
        empIdCol === -1 &&
        /^(emp([_\s\-]?id|[_\s\-]?code|[_\s\-]?no)?|employee([_\s\-]?id|[_\s\-]?code|[_\s\-]?number)?|empid|staff([_\s\-]?id)?|old([_\s\-]?code)?|erp([_\s\-]?id)?|id|code)$/i.test(
          cleanHeader
        )
      ) {
        empIdCol = c;
        continue;
      }

      // Check for NAME column
      if (
        nameCol === -1 &&
        /^(name|emp([_\s\-]?name)?|employee([_\s\-]?name)?|staff([_\s\-]?name)?)$/i.test(cleanHeader)
      ) {
        nameCol = c;
        continue;
      }

      // Check for Total W/D / Worked Days summary
      if (/^(total\s*(working\s*days|w\/?d|wd|worked\s*days|present\s*days|days)|w\/?d)$/i.test(cleanHeader)) {
        totalWdCol = c;
        summaryCols.add(c);
        continue;
      }

      // Check for Total OT Hrs summary
      if (/^(total\s*(ot|overtime)(\s*(hrs|hours)?)?|(ot|overtime)(\s*(hrs|hours)?)?)$/i.test(cleanHeader)) {
        totalOtCol = c;
        summaryCols.add(c);
        continue;
      }

      // Check for day columns 1 to 31 (numeric, "Day 1", or date-based headers like 01-Oct, 2026-10-01, Excel serial date)
      let dayNum: number | null = null;
      if (cell instanceof Date && !isNaN(cell.getTime())) {
        dayNum = cell.getDate();
      } else if (typeof cell === 'number' && Number.isInteger(cell)) {
        if (cell >= 1 && cell <= 31) {
          dayNum = cell;
        } else if (cell > 40000 && cell < 60000) {
          const dt = new Date(Math.floor(cell - 25569) * 86400 * 1000);
          if (!isNaN(dt.getTime())) dayNum = dt.getUTCDate();
        }
      } else {
        const dayMatch = valStr.match(/^(?:day[\s\-_]*)?0?([1-9]|[12]\d|3[01])$/i);
        if (dayMatch) {
          dayNum = parseInt(dayMatch[1], 10);
        } else {
          const dateHeaderMatch = valStr.match(/^0?([1-9]|[12]\d|3[01])[\/\-](?:[a-z]{3,9}|\d{1,2})(?:[\/\-]\d{2,4})?$/i);
          if (dateHeaderMatch) {
            dayNum = parseInt(dateHeaderMatch[1], 10);
          } else if (/^\d{4}-\d{2}-\d{2}$/.test(valStr)) {
            const dPart = parseInt(valStr.slice(8, 10), 10);
            if (dPart >= 1 && dPart <= 31) dayNum = dPart;
          }
        }
      }

      if (dayNum !== null && dayNum >= 1 && dayNum <= 31) {
        dayCols.set(dayNum, c);
      }
    }

    // A valid monthly matrix requires at least 15 day columns identified
    if (dayCols.size >= 15 && (empIdCol !== -1 || forcedHeaderRowIndex !== undefined)) {
      if (empIdCol === -1) {
        const firstNonDay = row.findIndex(
          (cell, idx) => !summaryCols.has(idx) && !Array.from(dayCols.values()).includes(idx) && String(cell || '').trim() !== ''
        );
        empIdCol = firstNonDay !== -1 ? firstNonDay : 0;
      }
      return {
        format: 'matrix',
        headerRowIndex: r,
        empIdColIndex: empIdCol,
        nameColIndex: nameCol,
        dayCols,
        summaryCols,
        totalWdColIndex: totalWdCol,
        totalOtColIndex: totalOtCol,
      };
    }
  }

  // Next, check for Row-Wise format with header row detection
  for (const r of rowIndicesToCheck) {
    const row = rawRows[r];
    if (!Array.isArray(row) || row.length === 0) continue;

    let hasEmpId = false;
    let hasDate = false;
    let hasStatus = false;
    let empIdCol = -1;
    let nameCol = -1;

    for (let c = 0; c < row.length; c++) {
      const valStr = String(row[c] || '').replace(/[\r\n\t]+/g, ' ').replace(/\./g, '').trim().toLowerCase();
      if (/^(emp([_\s\-]?id|[_\s\-]?code|[_\s\-]?no)?|employee([_\s\-]?id|[_\s\-]?code|[_\s\-]?number)?|empid|staff([_\s\-]?id)?|old([_\s\-]?code)?|erp([_\s\-]?id)?|id|code)$/i.test(valStr)) {
        hasEmpId = true;
        empIdCol = c;
      }
      if (/^((attendance|work|duty)([_\s\-]?date)?|date|day)$/i.test(valStr)) {
        hasDate = true;
      }
      if (/^((attendance|day)([_\s\-]?(status|code))?|attendance|status)$/i.test(valStr)) {
        hasStatus = true;
      }
      if (/^(employee([_\s\-]?name)?|emp([_\s\-]?name)?|staff([_\s\-]?name)?|name)$/i.test(valStr)) {
        nameCol = c;
      }
    }

    if ((hasEmpId && (hasDate || hasStatus)) || forcedHeaderRowIndex !== undefined) {
      return {
        format: 'rowwise',
        headerRowIndex: r,
        empIdColIndex: empIdCol !== -1 ? empIdCol : 0,
        nameColIndex: nameCol,
        dayCols: new Map(),
        summaryCols: new Set(),
        totalWdColIndex: -1,
        totalOtColIndex: -1,
      };
    }
  }

  // Fallback default
  return {
    format: 'rowwise',
    headerRowIndex: 0,
    empIdColIndex: 0,
    nameColIndex: 1,
    dayCols: new Map(),
    summaryCols: new Set(),
    totalWdColIndex: -1,
    totalOtColIndex: -1,
  };
}

export type AttendanceEmployeeMatchBy = 'ERP Employee ID' | 'Old Employee Code' | 'Manual Match';

export type AttendanceEmployeeMatchResult<T = Employee> =
  | {
      status: 'matched';
      employee: T;
      matchedBy: AttendanceEmployeeMatchBy;
      mappingStatus: 'Matched (ERP ID)' | 'Matched (Old Code)' | 'Manual Match';
    }
  | {
      status: 'ambiguous';
      matchedBy: AttendanceEmployeeMatchBy;
      mappingStatus: 'Ambiguous';
      error: string;
    }
  | {
      status: 'cross_company';
      mappingStatus: 'Cross-Company';
      error: string;
    }
  | {
      status: 'unmatched';
      mappingStatus: 'Unmatched';
      error: string;
    };

/**
 * Shared, client-isolated employee matcher for Attendance Excel Import.
 * Priority within the selected client company:
 *   1. ERP Employee ID (exact, then alphanumeric-normalized, or internal ID)
 *   2. Old Employee Code (exact, then alphanumeric-normalized)
 * Never matches by employee name alone, never crosses company boundaries,
 * and reports ambiguous Old Employee Codes instead of guessing.
 */
export function createAttendanceEmployeeMatcher<T extends Record<string, any>>(
  employees: T[],
  selectedCompanyId?: string,
  selectedCompanyName?: string
) {
  const normalizeCode = (c: string) => c.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const getClientId = (emp: T): string =>
    String(emp.currentClientId || emp.clientId || emp.current_client_id || '').trim();
  const getClientName = (emp: T): string =>
    String(emp.currentClientName || emp.companyName || getClientId(emp) || '').trim();
  const getErpCode = (emp: T): string =>
    String(emp.employeeCode || emp.employee_code || emp.employeeId || '').trim().toUpperCase();
  const getOldCode = (emp: T): string =>
    String(emp.oldCode || emp.old_code || '').trim().toUpperCase();

  const hasCompanyScope = Boolean(selectedCompanyId && selectedCompanyId !== 'all');
  const scopedEmployees = hasCompanyScope
    ? employees.filter((e) => getClientId(e) === selectedCompanyId)
    : employees;
  const otherEmployees = hasCompanyScope
    ? employees.filter((e) => getClientId(e) !== selectedCompanyId)
    : [];

  const addToIndex = (map: Map<string, T[]>, key: string, emp: T) => {
    if (!key) return;
    const list = map.get(key);
    if (list) {
      if (!list.includes(emp)) list.push(emp);
    } else {
      map.set(key, [emp]);
    }
  };

  const erpExact = new Map<string, T[]>();
  const erpNorm = new Map<string, T[]>();
  const oldExact = new Map<string, T[]>();
  const oldNorm = new Map<string, T[]>();

  for (const emp of scopedEmployees) {
    const erpCode = getErpCode(emp);
    if (erpCode) {
      addToIndex(erpExact, erpCode, emp);
      addToIndex(erpNorm, normalizeCode(erpCode), emp);
    }
    if (emp.id) {
      const idUpper = String(emp.id).trim().toUpperCase();
      addToIndex(erpExact, idUpper, emp);
      addToIndex(erpNorm, normalizeCode(idUpper), emp);
    }
    const oldCode = getOldCode(emp);
    if (oldCode) {
      addToIndex(oldExact, oldCode, emp);
      addToIndex(oldNorm, normalizeCode(oldCode), emp);
    }
  }

  const otherIndex = new Map<string, T>();
  for (const emp of otherEmployees) {
    const erpCode = getErpCode(emp);
    const oldCode = getOldCode(emp);
    if (erpCode) {
      otherIndex.set(erpCode, emp);
      otherIndex.set(normalizeCode(erpCode), emp);
    }
    if (oldCode) {
      otherIndex.set(oldCode, emp);
      otherIndex.set(normalizeCode(oldCode), emp);
    }
  }

  const resolveCandidates = (
    candidates: T[] | undefined,
    matchedBy: AttendanceEmployeeMatchBy,
    rawCode: string
  ): AttendanceEmployeeMatchResult<T> | null => {
    if (!candidates || candidates.length === 0) return null;
    if (candidates.length === 1) {
      return {
        status: 'matched',
        employee: candidates[0],
        matchedBy,
        mappingStatus: matchedBy === 'ERP Employee ID' ? 'Matched (ERP ID)' : 'Matched (Old Code)',
      };
    }
    const erpList = candidates.map((c) => getErpCode(c) || String(c.id)).join(', ');
    return {
      status: 'ambiguous',
      matchedBy,
      mappingStatus: 'Ambiguous',
      error: `Ambiguous ${matchedBy} '${rawCode}' matches multiple employees in selected company (${erpList})`,
    };
  };

  return {
    scopedEmployees,
    match(rawCode: string, manualEmployeeOverrides?: Record<string, string>): AttendanceEmployeeMatchResult<T> {
      const key = String(rawCode || '').trim().toUpperCase();
      const normKey = normalizeCode(key);
      if (!key) {
        return {
          status: 'unmatched',
          mappingStatus: 'Unmatched',
          error: 'Employee ID / Old Code is missing',
        };
      }

      // 0. Manual override (strictly scoped to selected client company)
      const overrideEmpId = manualEmployeeOverrides?.[key] || manualEmployeeOverrides?.[String(rawCode || '').trim()];
      if (overrideEmpId) {
        const manualEmp = scopedEmployees.find((e) => e.id === overrideEmpId);
        if (manualEmp) {
          return {
            status: 'matched',
            employee: manualEmp,
            matchedBy: 'Manual Match',
            mappingStatus: 'Manual Match',
          };
        }
      }

      // 1. Priority: ERP Employee ID within selected company
      const erpHit =
        resolveCandidates(erpExact.get(key), 'ERP Employee ID', key) ||
        resolveCandidates(erpNorm.get(normKey), 'ERP Employee ID', key);
      if (erpHit) return erpHit;

      // 2. Fallback: Old Employee Code within selected company
      const oldHit =
        resolveCandidates(oldExact.get(key), 'Old Employee Code', key) ||
        resolveCandidates(oldNorm.get(normKey), 'Old Employee Code', key);
      if (oldHit) return oldHit;

      // 3. Check if code belongs to another company (report clearly without matching)
      const otherEmp = otherIndex.get(key) || otherIndex.get(normKey);
      if (otherEmp) {
        return {
          status: 'cross_company',
          mappingStatus: 'Cross-Company',
          error: `Cross-company restriction: Selected company is '${selectedCompanyName || selectedCompanyId}', but '${key}' belongs to '${getClientName(otherEmp)}'.`,
        };
      }

      return {
        status: 'unmatched',
        mappingStatus: 'Unmatched',
        error: `Employee code '${key}' not found in ${hasCompanyScope ? `'${selectedCompanyName || selectedCompanyId}'` : 'Employee Master'} (checked ERP Employee ID and Old Employee Code)`,
      };
    },
  };
}

export interface ParseAttendanceOptions {
  existingEmployees: Employee[];
  existingRecords: DailyAttendanceRecord[];
  allowInactive?: boolean;
  selectedCompanyId?: string;
  selectedCompanyName?: string;
  selectedDate?: string;
  selectedYear?: number;
  selectedMonth?: number; // 1 to 12
  selectedMonthYear?: string; // "YYYY-MM"
  blankCellPolicy?: 'skip' | 'error' | 'unmarked';
  sheetName?: string;
  headerRowIndex?: number;
  clearColumnMappings?: boolean;
  columnMapping?: Partial<
    Record<
      | 'employeeId'
      | 'employeeName'
      | 'date'
      | 'status'
      | 'inTime'
      | 'outTime'
      | 'breakDuration'
      | 'shift'
      | 'otHours'
      | 'incentiveHours'
      | 'remarks'
      | 'companyName',
      string
    >
  >;
  matrixDayOverrides?: Record<number, number>;
  manualEmployeeOverrides?: Record<string, string>;
  companyCodeMappings?: Record<string, AttendanceCode>;
}

export interface EmployeeMatchSummaryItem {
  excelCode: string;
  excelName: string;
  matchedEmployeeId?: string;
  matchedErpCode?: string;
  matchedName?: string;
  mappingStatus: string;
  matchedBy?: string;
}

export interface AttendanceImportReconciliation {
  sourceEmployeeRows: number;
  uniqueSourceEmployeeIds: number;
  matchedEmployeesCount: number;
  unmatchedEmployeesCount: number;
  duplicateIdsInFileCount: number;
  blankRowsSkipped: number;
  invalidAttendanceCodesCount: number;
  attendanceCodeTotals: Record<string, number>;
  totalSourceOtHours: number;
  totalMappedOtHours: number;
  otColumnDetected: boolean;
  otReconciled: boolean;
  totalPresentDays: number;
  totalActualWorkingDays: number;
  totalPayableDays: number;
  otWarnings: string[];
}

export function parseOtHoursValue(raw: unknown): { hours: number; isValid: boolean; hasValue: boolean } {
  if (raw === undefined || raw === null) {
    return { hours: 0, isValid: true, hasValue: false };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      return { hours: 0, isValid: false, hasValue: true };
    }
    return { hours: Math.round(raw * 100) / 100, isValid: true, hasValue: raw > 0 };
  }
  const str = String(raw).trim();
  if (!str || str === '-' || str === '--' || /^n\/?a$/i.test(str)) {
    return { hours: 0, isValid: true, hasValue: false };
  }
  const hhmmMatch = str.match(/^(\d{1,4}):([0-5]\d)$/);
  if (hhmmMatch) {
    const hrs = parseInt(hhmmMatch[1], 10);
    const mins = parseInt(hhmmMatch[2], 10);
    const val = Math.round((hrs + mins / 60) * 100) / 100;
    return { hours: val, isValid: true, hasValue: val > 0 };
  }
  let cleaned = str.replace(/\s*(hours?|hrs?|h)\s*$/i, '').trim();
  if (/^\d+,\d{1,2}$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return { hours: 0, isValid: false, hasValue: true };
  }
  return { hours: Math.round(num * 100) / 100, isValid: true, hasValue: num > 0 };
}

export interface AttendanceImportResult {
  formatDetected: 'matrix' | 'rowwise';
  sheetNames?: string[];
  selectedSheetName?: string;
  previewRawRows?: any[][];
  headerRowIndex?: number;
  detectedHeaders?: string[];
  sampleValuesByHeader?: Record<string, string[]>;
  columnMapping?: Record<string, string>;
  mappingConfidence?: 'high' | 'medium' | 'low';
  detectedStatusCodes?: string[];
  unknownCodes?: string[];
  employeeMatchSummary?: EmployeeMatchSummaryItem[];
  matrixDayMapping?: Array<{ day: number; colIndex: number; headerLabel: string }>;
  unmatchedEmployeesCount?: number;
  invalidDatesCount?: number;
  missingEmployeeIdsCount?: number;
  detectedMonthYear?: { year: number; month: number; label: string } | null;
  needsMonthYearSelection?: boolean;
  reconciliation?: AttendanceImportReconciliation;
  matrixMetadata?: {
    headerRowIndex: number;
    empIdColIndex: number;
    nameColIndex: number;
    daysCount: number;
    totalEmployees: number;
    daysProcessed: number;
  };
  totalRows: number;
  matchedEmployeesCount: number;
  validRows: ParsedAttendanceImportRow[];
  invalidRows: ParsedAttendanceImportRow[];
  duplicateCount: number;
  skippedCount: number;
}

function buildImportReconciliation(params: {
  companyId?: string;
  sourceEmployeeRows: number;
  uniqueSourceEmployeeIds: number;
  matchedEmployeesCount: number;
  unmatchedEmployeesCount: number;
  duplicateIdsInFileCount: number;
  blankRowsSkipped: number;
  unknownCodesCount: number;
  validRows: ParsedAttendanceImportRow[];
  totalSourceOtHours: number;
  otColumnDetected: boolean;
  otWarnings: string[];
}): AttendanceImportReconciliation {
  const attendanceCodeTotals: Record<string, number> = {};
  let totalMappedOtHours = 0;

  for (const r of params.validRows) {
    const code = r.status || 'UNMARKED';
    attendanceCodeTotals[code] = (attendanceCodeTotals[code] || 0) + 1;
    totalMappedOtHours += Number(r.otHours || 0);
  }

  const p = attendanceCodeTotals['P'] || 0;
  const ph = (attendanceCodeTotals['PH'] || 0) + (attendanceCodeTotals['H'] || 0);
  const nh = attendanceCodeTotals['NH'] || 0;
  const fh = attendanceCodeTotals['FH'] || 0;
  const chd = attendanceCodeTotals['CHD'] || 0;
  const co = attendanceCodeTotals['CO'] || 0;
  const cl = attendanceCodeTotals['CL'] || 0;
  const hd = attendanceCodeTotals['HD'] || 0;
  const calcInput = {
    presentDays: p,
    publicHolidays: ph,
    nationalHolidays: nh,
    festivalHolidays: fh,
    compensatoryHolidays: chd,
    compensatoryOffs: co,
    casualLeaves: cl,
    halfDays: hd,
  };
  const totalPresentDays = calculatePresentDays(calcInput);
  const totalActualWorkingDays = calculateTotalWorkingDays(calcInput);
  const totalPayableDays = calculatePayableDays(calcInput);

  const roundedSourceOt = Math.round(params.totalSourceOtHours * 100) / 100;
  const roundedMappedOt = Math.round(totalMappedOtHours * 100) / 100;
  const otReconciled = Math.abs(roundedSourceOt - roundedMappedOt) <= 0.01;
  const otWarnings = [...params.otWarnings];
  if (!otReconciled) {
    otWarnings.push(
      `OT mismatch: source Excel has ${roundedSourceOt}h, mapped valid records have ${roundedMappedOt}h.`
    );
  }
  const generalLeaveCount = attendanceCodeTotals['L'] || 0;
  const hasConfiguredGeneralLeave = Boolean(
    getCompanySalaryPolicyDefaults(params.companyId).customAttendanceCodes?.['L']
  );
  if (generalLeaveCount > 0 && !hasConfiguredGeneralLeave) {
    otWarnings.push(
      `General Leave (L) recorded for ${generalLeaveCount} day(s) — payroll paid/unpaid treatment is not configured and requires explicit policy configuration.`
    );
  }

  return {
    sourceEmployeeRows: params.sourceEmployeeRows,
    uniqueSourceEmployeeIds: params.uniqueSourceEmployeeIds,
    matchedEmployeesCount: params.matchedEmployeesCount,
    unmatchedEmployeesCount: params.unmatchedEmployeesCount,
    duplicateIdsInFileCount: params.duplicateIdsInFileCount,
    blankRowsSkipped: params.blankRowsSkipped,
    invalidAttendanceCodesCount: params.unknownCodesCount,
    attendanceCodeTotals,
    totalSourceOtHours: roundedSourceOt,
    totalMappedOtHours: roundedMappedOt,
    otColumnDetected: params.otColumnDetected,
    otReconciled,
    totalPresentDays,
    totalActualWorkingDays,
    totalPayableDays,
    otWarnings,
  };
}

/**
 * Parse Monthly Matrix Attendance Sheet into individual daily records
 */
function parseMonthlyMatrixSheet(
  rawRows: any[][],
  detection: MatrixSheetDetection,
  options: ParseAttendanceOptions,
  detectedMonthYear: { year: number; month: number; label: string } | null
): AttendanceImportResult {
  // Determine year and month
  let year = options.selectedYear;
  let month = options.selectedMonth;

  if ((!year || !month) && options.selectedMonthYear) {
    const parts = options.selectedMonthYear.split('-');
    if (parts.length === 2) {
      year = parseInt(parts[0], 10);
      month = parseInt(parts[1], 10);
    }
  }

  if ((!year || !month) && options.selectedDate) {
    const parts = options.selectedDate.split('-');
    if (parts.length >= 2) {
      year = parseInt(parts[0], 10);
      month = parseInt(parts[1], 10);
    }
  }

  if ((!year || !month) && detectedMonthYear) {
    year = detectedMonthYear.year;
    month = detectedMonthYear.month;
  }

  // If month and year are still unresolved, prompt the user before unrolling
  if (!year || !month || isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    return {
      formatDetected: 'matrix',
      detectedMonthYear: null,
      needsMonthYearSelection: true,
      totalRows: 0,
      matchedEmployeesCount: 0,
      validRows: [],
      invalidRows: [],
      duplicateCount: 0,
      skippedCount: 0,
    };
  }

  // Calculate actual days in the target month (e.g., 28 for Feb 2026, 30 for Apr/Nov, 31 for Oct)
  const daysInMonth = new Date(year, month, 0).getDate();

  // Pre-index existing employees using shared client-isolated matcher (ERP ID -> Old Employee Code)
  const employeeMatcher = createAttendanceEmployeeMatcher(
    options.existingEmployees,
    options.selectedCompanyId,
    options.selectedCompanyName
  );

  // Set of existing database keys: "employeeCode|date" and "employeeId|date"
  const existingDbKeys = new Set<string>();
  for (const rec of options.existingRecords) {
    if (rec.employeeCode) {
      existingDbKeys.add(`${rec.employeeCode.toUpperCase()}|${rec.date}`);
    }
    if (rec.employeeId) {
      existingDbKeys.add(`${rec.employeeId.toUpperCase()}|${rec.date}`);
    }
  }

  const seenInFile = new Set<string>();
  const seenEmpInFile = new Set<string>();
  const unknownCodesSet = new Set<string>();
  const detectedStatusCodesSet = new Set<string>();
  const unmatchedEmpKeys = new Set<string>();
  const employeeMatchMap = new Map<string, EmployeeMatchSummaryItem>();
  let missingEmployeeIdsCount = 0;

  const matrixHeaderRow = rawRows[detection.headerRowIndex] || [];
  const effectiveDayCols = new Map<number, number>(detection.dayCols);
  if (options.matrixDayOverrides) {
    for (const [dayStr, colIdx] of Object.entries(options.matrixDayOverrides)) {
      const d = Number(dayStr);
      if (d >= 1 && d <= 31) {
        if (colIdx >= 0) effectiveDayCols.set(d, colIdx);
        else effectiveDayCols.delete(d);
      }
    }
  }
  const matrixDayMapping = Array.from(effectiveDayCols.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([day, colIndex]) => ({
      day,
      colIndex,
      headerLabel: String(matrixHeaderRow[colIndex] ?? day),
    }));

  const validRows: ParsedAttendanceImportRow[] = [];
  const invalidRows: ParsedAttendanceImportRow[] = [];
  let duplicateCount = 0;
  let skippedCount = 0;
  let employeeCount = 0;
  let blankRowsSkipped = 0;
  let duplicateIdsInFileCount = 0;
  let totalSourceOtHours = 0;
  const uniqueSourceEmpIds = new Set<string>();
  const otWarnings: string[] = [];
  if (detection.totalOtColIndex === -1) {
    otWarnings.push('No OT Hours column detected in worksheet. If this sheet contains OT, verify the column header before importing.');
  }

  const blankPolicy = options.blankCellPolicy || 'skip';

  // Process rows starting right after the detected header row
  for (let r = detection.headerRowIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!Array.isArray(row) || row.length === 0) {
      blankRowsSkipped += 1;
      continue;
    }

    // Check if entire row is empty
    const hasAnyCell = row.some((cell) => cell !== undefined && cell !== null && String(cell).trim() !== '');
    if (!hasAnyCell) {
      blankRowsSkipped += 1;
      continue;
    }

    // Check for footer / summary row
    const firstCellStr = String(row[0] || '').trim().toUpperCase();
    const secondCellStr = String(row[1] || '').trim().toUpperCase();
    if (
      firstCellStr.includes('TOTAL') ||
      firstCellStr.includes('GRAND TOTAL') ||
      firstCellStr.includes('COUNT') ||
      firstCellStr.includes('SUMMARY') ||
      secondCellStr.includes('TOTAL') ||
      secondCellStr.includes('COUNT')
    ) {
      blankRowsSkipped += 1;
      continue;
    }

    const empIdRaw = row[detection.empIdColIndex];
    if (empIdRaw === undefined || empIdRaw === null || String(empIdRaw).trim() === '') {
      // Only flag missing Employee ID if actual day attendance cells or name column have meaningful data (ignore serial-only / summary-0 / blank rows)
      const hasDayAttendance = Array.from(effectiveDayCols.values()).some((colIdx) => {
        const v = String(row[colIdx] ?? '').trim();
        return v !== '' && v !== '-' && v !== '.';
      });
      const hasName = detection.nameColIndex !== -1 && String(row[detection.nameColIndex] ?? '').trim() !== '';
      if (hasDayAttendance || hasName) {
        missingEmployeeIdsCount += 1;
        invalidRows.push({
          rowNumber: r + 1,
          slNo: r - detection.headerRowIndex,
          employeeCode: '',
          oldCode: '',
          companyName: options.selectedCompanyName || '',
          employeeName: '',
          attendanceDate: `${year}-${String(month).padStart(2, '0')}-01`,
          status: 'UNMARKED' as any,
          otHours: 0,
          remarks: 'Missing Employee ID',
          isValid: false,
          errors: ['Employee ID is missing in monthly attendance matrix row'],
        });
        skippedCount += 1;
      }
      continue;
    }

    // Preserve raw Excel code and resolve via ERP Employee ID -> Old Employee Code
    const empCode = String(empIdRaw).trim().toUpperCase();
    const empNameRaw = detection.nameColIndex !== -1 ? row[detection.nameColIndex] : '';
    const empName = empNameRaw !== undefined && empNameRaw !== null ? String(empNameRaw).trim() : '';

    employeeCount += 1;
    uniqueSourceEmpIds.add(empCode);
    const employeeErrors: string[] = [];

    // Employee existence & isolation check
    const matchResult = employeeMatcher.match(empCode, options.manualEmployeeOverrides);
    const matchedEmp = matchResult.status === 'matched' ? matchResult.employee : undefined;
    const resolvedErpCode = matchedEmp ? (matchedEmp.employeeCode || matchedEmp.employeeId || empCode) : empCode;
    const dupEmpKey = matchedEmp ? matchedEmp.id : empCode;
    if (!employeeMatchMap.has(empCode)) {
      employeeMatchMap.set(empCode, {
        excelCode: empCode,
        excelName: empName,
        matchedEmployeeId: matchedEmp?.id,
        matchedErpCode: matchedEmp ? resolvedErpCode : undefined,
        matchedName: matchedEmp?.name,
        mappingStatus: matchResult.mappingStatus,
        matchedBy: matchResult.status === 'matched' ? matchResult.matchedBy : undefined,
      });
    }

    // In-file duplicate employee row check
    if (seenEmpInFile.has(dupEmpKey)) {
      employeeErrors.push(`Duplicate employee entry in file for Employee '${empCode}'`);
      duplicateCount += 1;
      duplicateIdsInFileCount += 1;
    } else {
      seenEmpInFile.add(dupEmpKey);
    }

    if (matchResult.status !== 'matched') {
      unmatchedEmpKeys.add(empCode);
      employeeErrors.push(matchResult.error);
    } else if (matchedEmp) {
      // Inactive/resigned restriction check
      if (
        ['resigned', 'relieved', 'inactive', 'archived'].includes(matchedEmp.status) &&
        !options.allowInactive
      ) {
        employeeErrors.push(
          `Employee is ${matchedEmp.status}. Attendance marking is restricted for inactive or relieved personnel.`
        );
      }
    }

    let markedDaysCount = 0;

    // Extract summary columns if present: Total W/D and Total OT Hrs from monthly matrix
    const totalWdRaw = detection.totalWdColIndex !== -1 ? row[detection.totalWdColIndex] : '';
    const parsedTotalWd = totalWdRaw !== undefined && totalWdRaw !== null && totalWdRaw !== '' ? Number(totalWdRaw) : 0;
    const totalWdDays = !isNaN(parsedTotalWd) && parsedTotalWd > 0 ? parsedTotalWd : 0;

    const totalOtRaw = detection.totalOtColIndex !== -1 ? row[detection.totalOtColIndex] : '';
    const parsedOt = parseOtHoursValue(totalOtRaw);
    if (!parsedOt.isValid) {
      employeeErrors.push(`Invalid OT hours value '${totalOtRaw}' for Employee '${empCode}'`);
    }
    const totalOtHrs = parsedOt.hours;
    totalSourceOtHours = Math.round((totalSourceOtHours + totalOtHrs) * 100) / 100;

    // Pass through valid days to find days marked as 'P' (and 'HD', or any marked day) for OT distribution
    const dayStatuses: Array<{ day: number; rawStr: string; statusNorm: AttendanceCode | null }> = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const colIndex = effectiveDayCols.get(day);
      if (colIndex === undefined) continue;
      const cellVal = row[colIndex];
      const rawStr = cellVal !== undefined && cellVal !== null ? String(cellVal).trim() : '';
      if (rawStr === '' || rawStr === '-' || rawStr === '.') {
        dayStatuses.push({ day, rawStr, statusNorm: null });
      } else {
        dayStatuses.push({ day, rawStr, statusNorm: normalizeMatrixStatusCode(rawStr) });
      }
    }

    const presentDays = dayStatuses.filter((d) => d.statusNorm === 'P');
    const halfDaysList = dayStatuses.filter((d) => d.statusNorm === 'HD');
    const anyMarkedDays = dayStatuses.filter((d) => d.statusNorm !== null);

    if (detection.totalWdColIndex !== -1 && totalWdDays > 0) {
      const empPresentDays = calculatePresentDays({
        presentDays: presentDays.length,
        halfDays: halfDaysList.length,
        compensatoryOffs: dayStatuses.filter((d) => d.statusNorm === 'CO').length,
        compensatoryHolidays: dayStatuses.filter((d) => d.statusNorm === 'CHD').length,
        nationalHolidays: dayStatuses.filter((d) => d.statusNorm === 'NH').length,
        festivalHolidays: dayStatuses.filter((d) => d.statusNorm === 'FH').length,
      });
      if (Math.abs(totalWdDays - empPresentDays) > 0.01) {
        const diff = Math.round((totalWdDays - empPresentDays) * 10) / 10;
        otWarnings.push(
          `W/D vs Present Days discrepancy for '${empCode}' (${empName}): Excel W/D = ${totalWdDays}, calculated Present Days = ${empPresentDays} (diff: ${diff}). Excel W/D is not treated as Present Days.`
        );
      }
    }
    const eligibleOtDays =
      presentDays.length > 0 ? presentDays : halfDaysList.length > 0 ? halfDaysList : anyMarkedDays;
    const otDayMap = new Map<number, number>();

    if (totalOtHrs > 0) {
      if (eligibleOtDays.length > 0) {
        const k = eligibleOtDays.length;
        const totalHundredths = Math.round(totalOtHrs * 100);
        const baseHundredths = Math.floor(totalHundredths / k);
        const remainderHundredths = totalHundredths - baseHundredths * k;

        for (let i = 0; i < k; i++) {
          const extra = i < remainderHundredths ? 1 : 0;
          const dayOt = (baseHundredths + extra) / 100;
          otDayMap.set(eligibleOtDays[i].day, dayOt);
        }
      } else {
        otWarnings.push(`Employee '${empCode}' has ${totalOtHrs} OT hours but no marked attendance days to attach OT.`);
      }
    }

    // Process valid days in this calendar month (1 to daysInMonth)
    // Days beyond daysInMonth (e.g. Day 31 in November or Day 29..31 in February) are strictly ignored
    for (let day = 1; day <= daysInMonth; day++) {
      const colIndex = effectiveDayCols.get(day);
      if (colIndex === undefined) continue;

      const cellVal = row[colIndex];
      const rawStr = cellVal !== undefined && cellVal !== null ? String(cellVal).trim() : '';

      // Handle blank cells
      if (rawStr === '' || rawStr === '-' || rawStr === '.') {
        if (blankPolicy === 'error') {
          // Flag error if policy requires all cells filled
          const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          invalidRows.push({
            rowNumber: r + 1,
            slNo: employeeCount,
            employeeCode: empCode,
            oldCode: matchedEmp?.oldCode || '',
            companyName: matchedEmp?.currentClientName || options.selectedCompanyName || '',
            employeeName: matchedEmp?.name || empName,
            attendanceDate: dateStr,
            status: 'UNMARKED' as any,
            otHours: 0,
            remarks: `Blank attendance cell on day ${day}`,
            matchedEmployeeId: matchedEmp?.id,
            matchedCompanyId: matchedEmp?.currentClientId,
            isValid: false,
            errors: [`Blank attendance cell on day ${day} (policy: error)`],
          });
          skippedCount += 1;
        }
        // Default policy 'skip': never silently convert blanks into Absent!
        continue;
      }

      markedDaysCount += 1;
      const codeResolved = resolveAttendanceStatusCode(rawStr, options.companyCodeMappings);
      if (codeResolved.originalCode) detectedStatusCodesSet.add(codeResolved.originalCode.toUpperCase());
      const statusNorm = codeResolved.code;
      const cellErrors = [...employeeErrors];

      if (!statusNorm) {
        if (codeResolved.originalCode) unknownCodesSet.add(codeResolved.originalCode.toUpperCase());
        cellErrors.push(
          `Unknown attendance code '${rawStr}' on day ${day}. Map this code to a standard ERP code (P, A, HD, WO, PH, PL, SL, CL, H, LWP) before importing.`
        );
      }

      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const rowKey = `${dupEmpKey}|${dateStr}`;

      if (seenInFile.has(rowKey)) {
        cellErrors.push(`Duplicate record for Employee ${empCode} on date ${dateStr}`);
        duplicateCount += 1;
      } else {
        seenInFile.add(rowKey);
      }

      if (
        existingDbKeys.has(`${resolvedErpCode.toUpperCase()}|${dateStr}`) ||
        existingDbKeys.has(`${empCode}|${dateStr}`) ||
        (matchedEmp && existingDbKeys.has(`${matchedEmp.id.toUpperCase()}|${dateStr}`))
      ) {
        duplicateCount += 1;
      }

      // Default in/out times, break, regular hours, and OT hours
      let inTime: string | undefined;
      let outTime: string | undefined;
      let workingHours = 0;
      let regularHours = 0;
      let otHours = 0;
      let approvedOtHours = 0;
      let breakMinutes = 0;

      const dayOt = otDayMap.get(day) || 0;
      if (statusNorm === 'P') {
        otHours = dayOt;
        approvedOtHours = dayOt;
        regularHours = 8.0;
        workingHours = 8.0 + dayOt;
        breakMinutes = 60;
        inTime = '09:00';
        outTime = formatMinutesToTime(9 * 60 + 60 + (8 + dayOt) * 60);
      } else if (statusNorm === 'HD') {
        otHours = dayOt;
        approvedOtHours = dayOt;
        regularHours = 4.0;
        workingHours = 4.0 + dayOt;
        breakMinutes = 30;
        inTime = '09:00';
        outTime = formatMinutesToTime(9 * 60 + 30 + (4 + dayOt) * 60);
      } else if (dayOt > 0) {
        otHours = dayOt;
        approvedOtHours = dayOt;
        workingHours = dayOt;
      }

      const parsedRow: ParsedAttendanceImportRow = {
        rowNumber: r + 1,
        slNo: employeeCount,
        employeeCode: resolvedErpCode,
        excelEmployeeCode: empCode,
        matchedEmployeeCode: matchedEmp ? resolvedErpCode : undefined,
        matchedBy: matchResult.status === 'matched' ? matchResult.matchedBy : undefined,
        mappingStatus: matchResult.mappingStatus,
        oldCode: matchedEmp?.oldCode || '',
        companyName: matchedEmp?.currentClientName || options.selectedCompanyName || '',
        employeeName: matchedEmp?.name || empName,
        attendanceDate: dateStr,
        status: statusNorm || ('UNMARKED' as any),
        originalStatusCode: codeResolved.originalCode,
        suggestedCorrection: !statusNorm && codeResolved.originalCode ? `Map '${codeResolved.originalCode}' to an ERP code` : undefined,
        inTime,
        outTime,
        breakMinutes,
        shift: 'General',
        workingHours,
        regularHours,
        otHours,
        approvedOtHours,
        remarks: totalOtHrs > 0
          ? `Monthly matrix import (Day ${day}: ${rawStr}, Total OT: ${totalOtHrs}h)`
          : `Monthly matrix import (Day ${day}: ${rawStr})`,
        matchedEmployeeId: matchedEmp?.id,
        matchedCompanyId: matchedEmp?.currentClientId,
        isValid: cellErrors.length === 0,
        errors: cellErrors,
      };

      if (parsedRow.isValid) {
        validRows.push(parsedRow);
      } else {
        invalidRows.push(parsedRow);
        skippedCount += 1;
      }
    }

    // If an employee had employee-level errors but markedDaysCount was 0 (or no days processed)
    if (markedDaysCount === 0 && employeeErrors.length > 0) {
      invalidRows.push({
        rowNumber: r + 1,
        slNo: employeeCount,
        employeeCode: resolvedErpCode,
        excelEmployeeCode: empCode,
        matchedEmployeeCode: matchedEmp ? resolvedErpCode : undefined,
        matchedBy: matchResult.status === 'matched' ? matchResult.matchedBy : undefined,
        mappingStatus: matchResult.mappingStatus,
        oldCode: matchedEmp?.oldCode || '',
        companyName: matchedEmp?.currentClientName || options.selectedCompanyName || '',
        employeeName: matchedEmp?.name || empName,
        attendanceDate: `${year}-${String(month).padStart(2, '0')}-01`,
        status: 'UNMARKED' as any,
        otHours: 0,
        remarks: 'Employee row validation failure',
        matchedEmployeeId: matchedEmp?.id,
        matchedCompanyId: matchedEmp?.currentClientId,
        isValid: false,
        errors: employeeErrors,
      });
      skippedCount += 1;
    }
  }

  const matchedEmployeesCount = seenEmpInFile.size - unmatchedEmpKeys.size;
  return {
    formatDetected: 'matrix',
    detectedMonthYear: {
      year,
      month,
      label: `${MONTH_NAMES[month - 1]} ${year}`,
    },
    needsMonthYearSelection: false,
    reconciliation: buildImportReconciliation({
      companyId: options.selectedCompanyId,
      sourceEmployeeRows: employeeCount,
      uniqueSourceEmployeeIds: uniqueSourceEmpIds.size,
      matchedEmployeesCount,
      unmatchedEmployeesCount: unmatchedEmpKeys.size,
      duplicateIdsInFileCount,
      blankRowsSkipped,
      unknownCodesCount: unknownCodesSet.size,
      validRows,
      totalSourceOtHours,
      otColumnDetected: detection.totalOtColIndex !== -1,
      otWarnings,
    }),
    matrixMetadata: {
      headerRowIndex: detection.headerRowIndex,
      empIdColIndex: detection.empIdColIndex,
      nameColIndex: detection.nameColIndex,
      daysCount: detection.dayCols.size,
      totalEmployees: employeeCount,
      daysProcessed: daysInMonth,
    },
    totalRows: validRows.length + invalidRows.length,
    matchedEmployeesCount,
    unmatchedEmployeesCount: unmatchedEmpKeys.size,
    missingEmployeeIdsCount,
    detectedStatusCodes: Array.from(detectedStatusCodesSet),
    unknownCodes: Array.from(unknownCodesSet),
    employeeMatchSummary: Array.from(employeeMatchMap.values()),
    matrixDayMapping,
    detectedHeaders: matrixHeaderRow.map((h: any) => String(h || '').trim()).filter(Boolean),
    validRows,
    invalidRows,
    duplicateCount,
    skippedCount,
  };
}

/**
 * Parse Row-Wise Attendance Sheet (existing 7-column and 11-column layouts)
 */
function parseRowWiseAttendanceSheet(
  rawRows: any[][],
  detection: MatrixSheetDetection,
  options: ParseAttendanceOptions
): AttendanceImportResult {
  // Pre-index existing employees using shared client-isolated matcher (ERP ID -> Old Employee Code)
  const employeeMatcher = createAttendanceEmployeeMatcher(
    options.existingEmployees,
    options.selectedCompanyId,
    options.selectedCompanyName
  );

  // Set of existing database keys: "employeeCode|date" and "employeeId|date"
  const existingDbKeys = new Set<string>();
  for (const rec of options.existingRecords) {
    existingDbKeys.add(`${(rec.employeeCode || rec.employeeId).toUpperCase()}|${rec.date}`);
    if (rec.employeeId) {
      existingDbKeys.add(`${rec.employeeId.toUpperCase()}|${rec.date}`);
    }
  }

  const seenInFile = new Set<string>();
  const matchedEmpIds = new Set<string>();
  const unknownCodesSet = new Set<string>();
  const detectedStatusCodesSet = new Set<string>();
  const unmatchedEmpKeys = new Set<string>();
  const employeeMatchMap = new Map<string, EmployeeMatchSummaryItem>();
  let invalidDatesCount = 0;
  let missingEmployeeIdsCount = 0;

  const validRows: ParsedAttendanceImportRow[] = [];
  const invalidRows: ParsedAttendanceImportRow[] = [];
  let duplicateCount = 0;
  let skippedCount = 0;
  let blankRowsSkipped = 0;
  let duplicateIdsInFileCount = 0;
  let sourceEmployeeRows = 0;
  let totalSourceOtHours = 0;
  const uniqueSourceEmpIds = new Set<string>();
  const otWarnings: string[] = [];

  // Build header map from detection.headerRowIndex
  const headerRow = rawRows[detection.headerRowIndex] || [];
  const detectedHeaders: string[] = [];
  const colIndexMap = new Map<string, number>();
  const sampleValuesByHeader: Record<string, string[]> = {};

  for (let c = 0; c < headerRow.length; c++) {
    const originalTitle = String(headerRow[c] || '').trim();
    const title = originalTitle.toLowerCase();
    if (originalTitle) {
      detectedHeaders.push(originalTitle);
      colIndexMap.set(title, c);
      sampleValuesByHeader[originalTitle] = [];
    }
  }

  for (let r = detection.headerRowIndex + 1; r < rawRows.length && Object.values(sampleValuesByHeader).some((arr) => arr.length < 3); r++) {
    const sampleRow = rawRows[r];
    if (!Array.isArray(sampleRow)) continue;
    for (let c = 0; c < headerRow.length; c++) {
      const originalTitle = String(headerRow[c] || '').trim();
      if (!originalTitle || !sampleValuesByHeader[originalTitle]) continue;
      if (sampleValuesByHeader[originalTitle].length < 3) {
        const val = sampleRow[c] !== undefined && sampleRow[c] !== null ? String(sampleRow[c]).trim() : '';
        if (val) sampleValuesByHeader[originalTitle].push(val);
      }
    }
  }

  const findHeaderName = (overrideKey: keyof NonNullable<ParseAttendanceOptions['columnMapping']>, ...aliases: string[]): string => {
    const override = options.columnMapping?.[overrideKey];
    if (override && colIndexMap.has(override.trim().toLowerCase())) {
      return override.trim();
    }
    if (options.clearColumnMappings) {
      return '';
    }
    for (const alias of aliases) {
      const idx = colIndexMap.get(alias.toLowerCase());
      if (idx !== undefined) {
        return String(headerRow[idx] || '').trim();
      }
    }
    return '';
  };

  const columnMapping: Record<string, string> = {
    employeeId: findHeaderName(
      'employeeId',
      'Employee ID',
      'Emp ID',
      'Employee Code',
      'Emp Code',
      'Emp No',
      'Employee Number',
      'Staff ID',
      'OLD CODE',
      'Old Code',
      'ERP ID',
      'employee_id',
      'emp_id',
      'empid',
      'id',
      'code',
      'staff_id'
    ),
    employeeName: findHeaderName('employeeName', 'Employee Name', 'Emp Name', 'Name', 'Staff Name', 'employee_name'),
    date: findHeaderName('date', 'Attendance Date', 'Date', 'Work Date', 'Duty Date', 'Day', 'attendance_date'),
    status: findHeaderName('status', 'Attendance Status', 'Status', 'Attendance', 'Attendance Code', 'Day Status', 'attendance_status'),
    inTime: findHeaderName('inTime', 'Check-in Time', 'Check-in', 'Check In', 'check_in', 'In Time', 'InTime', 'Punch In', 'In'),
    outTime: findHeaderName('outTime', 'Check-out Time', 'Check-out', 'Check Out', 'check_out', 'Out Time', 'OutTime', 'Punch Out', 'Out'),
    breakDuration: findHeaderName(
      'breakDuration',
      'Break Duration',
      'Break Duration (mins)',
      'Break Duration (min)',
      'Break',
      'Break Time',
      'Break Minutes',
      'Break (mins)',
      'Break (min)',
      'break_duration',
      'break_minutes'
    ),
    shift: findHeaderName('shift', 'Shift', 'Shift Name', 'Shift Code', 'Work Shift', 'shift_name'),
    otHours: findHeaderName('otHours', 'OT Hours', 'OT', 'OTHours', 'Overtime', 'ot_hours'),
    incentiveHours: findHeaderName('incentiveHours', 'Incentive Hours', 'Incentive Hrs', 'Inc Hours', 'Inc Hrs', 'incentive_hours'),
    remarks: findHeaderName('remarks', 'Remarks', 'Remark', 'Notes', 'Comment'),
    companyName: findHeaderName('companyName', 'Company Name', 'Company', 'Client Name', 'Client', 'company_name', 'client_name'),
  };

  const mappingConfidence: 'high' | 'medium' | 'low' =
    columnMapping.employeeId && columnMapping.date && (columnMapping.status || (columnMapping.inTime && columnMapping.outTime))
      ? 'high'
      : columnMapping.employeeId && columnMapping.date
      ? 'medium'
      : 'low';

  if (!columnMapping.otHours) {
    otWarnings.push('No OT Hours column mapped in row-wise worksheet. If OT is expected, map the OT Hours column.');
  }

  const getMappedCol = (row: any[], field: string, ...fallbackAliases: string[]): any => {
    const mappedHeader = columnMapping[field];
    if (mappedHeader) {
      const idx = colIndexMap.get(mappedHeader.toLowerCase());
      if (idx !== undefined && row[idx] !== undefined && row[idx] !== null) {
        return row[idx];
      }
    }
    for (const alias of fallbackAliases) {
      const idx = colIndexMap.get(alias.toLowerCase());
      if (idx !== undefined && row[idx] !== undefined && row[idx] !== null) {
        return row[idx];
      }
    }
    return '';
  };

  for (let i = detection.headerRowIndex + 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!Array.isArray(row) || row.length === 0) {
      blankRowsSkipped += 1;
      continue;
    }
    const hasAnyCell = row.some((cell) => cell !== undefined && cell !== null && String(cell).trim() !== '');
    if (!hasAnyCell) {
      blankRowsSkipped += 1;
      continue;
    }

    const rowNumber = i + 1;
    const errors: string[] = [];

    const empCodeRaw = getMappedCol(row, 'employeeId');
    const companyNameRaw = getMappedCol(row, 'companyName');
    const empNameRaw = getMappedCol(row, 'employeeName');
    const dateRaw = getMappedCol(row, 'date');
    const statusRaw = getMappedCol(row, 'status');
    const inTimeRaw = getMappedCol(row, 'inTime');
    const outTimeRaw = getMappedCol(row, 'outTime');
    const breakDurationRaw = getMappedCol(row, 'breakDuration');
    const shiftRaw = getMappedCol(row, 'shift');
    const otHoursRaw = getMappedCol(row, 'otHours');
    const incentiveHoursRaw = getMappedCol(row, 'incentiveHours');
    const remarksRaw = getMappedCol(row, 'remarks');
    const oldCodeRaw = getMappedCol(row, 'oldCode', 'Old Code', 'OLD CODE', 'old_code');
    const slNoRaw = getMappedCol(row, 'slNo', 'Sl No', 'Sl. No', 'S.No', 'SNo', 'Serial No');

    const empCode = String(empCodeRaw).trim().toUpperCase();
    const companyName = String(companyNameRaw).trim();
    const empName = String(empNameRaw).trim();
    const dateNorm = normalizeDate(dateRaw);
    const codeResolved = resolveAttendanceStatusCode(statusRaw, options.companyCodeMappings);

    // Ignore completely blank/placeholder rows (e.g., pre-numbered Sl No rows with no employee/date/status/punch)
    const hasCoreData =
      empCode !== '' ||
      empName !== '' ||
      String(dateRaw ?? '').trim() !== '' ||
      codeResolved.originalCode !== '' ||
      String(inTimeRaw ?? '').trim() !== '' ||
      String(outTimeRaw ?? '').trim() !== '';
    if (!hasCoreData) {
      blankRowsSkipped += 1;
      continue;
    }
    sourceEmployeeRows += 1;
    if (empCode) uniqueSourceEmpIds.add(empCode);
    if (codeResolved.originalCode) detectedStatusCodesSet.add(codeResolved.originalCode.toUpperCase());
    let statusNorm: AttendanceCode = (codeResolved.code || 'UNMARKED') as AttendanceCode;
    const inTimeNorm = normalizeTime(inTimeRaw);
    const outTimeNorm = normalizeTime(outTimeRaw);
    const parsedOt = parseOtHoursValue(otHoursRaw);
    if (!parsedOt.isValid) {
      errors.push(`Invalid OT hours value '${otHoursRaw}'`);
    }
    const otHoursNum = parsedOt.hours;
    totalSourceOtHours = Math.round((totalSourceOtHours + otHoursNum) * 100) / 100;
    const incentiveHoursNum = parseOtHoursValue(incentiveHoursRaw).hours;
    const shift = String(shiftRaw || '').trim() || 'General';
    const remarks = String(remarksRaw).trim();

    // 1. Employee code validation & 2. Employee existence check (ERP ID -> Old Employee Code)
    const matchResult = employeeMatcher.match(empCode, options.manualEmployeeOverrides);
    const matchedEmp = matchResult.status === 'matched' ? matchResult.employee : undefined;
    const resolvedErpCode = matchedEmp ? (matchedEmp.employeeCode || matchedEmp.employeeId || empCode) : empCode;
    if (empCode && !employeeMatchMap.has(empCode)) {
      employeeMatchMap.set(empCode, {
        excelCode: empCode,
        excelName: empName,
        matchedEmployeeId: matchedEmp?.id,
        matchedErpCode: matchedEmp ? resolvedErpCode : undefined,
        matchedName: matchedEmp?.name,
        mappingStatus: matchResult.mappingStatus,
        matchedBy: matchResult.status === 'matched' ? matchResult.matchedBy : undefined,
      });
    }

    if (!empCode) {
      missingEmployeeIdsCount += 1;
      errors.push('Employee ID is required');
    } else if (matchResult.status !== 'matched') {
      unmatchedEmpKeys.add(empCode);
      errors.push(matchResult.error);
    } else if (matchedEmp) {
      matchedEmpIds.add(matchedEmp.id);
    }

    // 3. Status restriction: inactive, resigned, relieved check
    if (matchedEmp) {
      if (
        ['resigned', 'relieved', 'inactive', 'archived'].includes(matchedEmp.status) &&
        !options.allowInactive
      ) {
        errors.push(
          `Employee is ${matchedEmp.status}. Attendance marking is restricted for inactive or relieved personnel.`
        );
      }
    }

    // 4. Company matching & Isolation (supports multiple companies in file when company filter is 'all')
    if (matchedEmp) {
      if (companyName) {
        const empClientName = matchedEmp.currentClientName || '';
        const matchComp =
          empClientName.toLowerCase().includes(companyName.toLowerCase()) ||
          companyName.toLowerCase().includes(empClientName.toLowerCase());
        if (empClientName && !matchComp) {
          errors.push(
            `Company mismatch: Employee belongs to '${empClientName}', file specified '${companyName}'`
          );
        }
      }
    }

    // 5. Date validation (strict calendar & month boundary check, no silent correction)
    const targetMonthPrefix =
      options.selectedMonthYear ||
      (options.selectedYear && options.selectedMonth
        ? `${options.selectedYear}-${String(options.selectedMonth).padStart(2, '0')}`
        : undefined);

    if (!dateNorm || !dateFormatRegex.test(dateNorm)) {
      invalidDatesCount += 1;
      errors.push(`Invalid Attendance Date '${dateRaw}'. Expected YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, or DD.MM.YYYY`);
    } else if (options.selectedDate && dateNorm !== options.selectedDate) {
      invalidDatesCount += 1;
      errors.push(
        `Date mismatch: Selected attendance date is '${options.selectedDate}', row specifies '${dateNorm}'`
      );
    } else if (targetMonthPrefix && !dateNorm.startsWith(`${targetMonthPrefix}-`)) {
      invalidDatesCount += 1;
      errors.push(
        `Date outside selected month: Selected month is '${targetMonthPrefix}', row specifies '${dateNorm}'`
      );
    }

    // 6. Time and Working Hours Calculation
    // Net Working Hours = Check-out Time - Check-in Time - Break Duration
    // Support AM/PM and 24-hr formats, handle overnight shifts, missing timestamps accurately.
    const hasInTime = Boolean(inTimeRaw !== undefined && inTimeRaw !== null && String(inTimeRaw).trim() !== '');
    const hasOutTime = Boolean(outTimeRaw !== undefined && outTimeRaw !== null && String(outTimeRaw).trim() !== '');

    if (hasInTime && !inTimeNorm) {
      errors.push(`Invalid Check-in Time '${inTimeRaw}'. Expected HH:mm or hh:mm AM/PM`);
    }
    if (hasOutTime && !outTimeNorm) {
      errors.push(`Invalid Check-out Time '${outTimeRaw}'. Expected HH:mm or hh:mm AM/PM`);
    }

    const hoursCalc = calculateAttendanceHours({
      inTime: inTimeRaw,
      outTime: outTimeRaw,
      breakDuration: breakDurationRaw,
      status: statusNorm,
      standardDailyHours: 8.0,
    });

    const workingHours = hoursCalc.netWorkingHours;
    const regularHours = hoursCalc.regularHours;
    const otHours = parsedOt.hasValue ? otHoursNum : hoursCalc.otHours;
    const isNextDay = hoursCalc.isNextDay;
    const breakMinutes = hoursCalc.breakMinutes;

    // 7. Attendance status validation / deduction
    if (codeResolved.originalCode && !codeResolved.code) {
      unknownCodesSet.add(codeResolved.originalCode.toUpperCase());
      errors.push(
        `Unknown attendance code '${codeResolved.originalCode}'. Map this code to a standard ERP code before importing.`
      );
    } else if (!codeResolved.originalCode) {
      if (workingHours >= 4.0) {
        statusNorm = 'P';
      } else if (workingHours > 0) {
        statusNorm = 'HD';
      } else if (!hasInTime && !hasOutTime) {
        statusNorm = 'A';
      } else {
        statusNorm = 'UNMARKED';
      }
    }

    // 8. In-file duplicate check
    const dupEmpKey = matchedEmp ? matchedEmp.id : empCode;
    const rowKey = `${dupEmpKey}|${dateNorm}`;
    if (empCode && dateNorm) {
      if (seenInFile.has(rowKey)) {
        errors.push(`Duplicate row in file for Employee ${empCode} on date ${dateNorm}`);
        duplicateCount += 1;
        duplicateIdsInFileCount += 1;
      } else {
        seenInFile.add(rowKey);
      }

      // Check existing database duplicate
      if (
        existingDbKeys.has(`${resolvedErpCode.toUpperCase()}|${dateNorm}`) ||
        existingDbKeys.has(`${empCode}|${dateNorm}`) ||
        (matchedEmp && existingDbKeys.has(`${matchedEmp.id.toUpperCase()}|${dateNorm}`))
      ) {
        duplicateCount += 1;
      }
    }

    const parsedRow: ParsedAttendanceImportRow = {
      rowNumber,
      slNo: Number(slNoRaw) || rowNumber - 1,
      employeeCode: resolvedErpCode,
      excelEmployeeCode: empCode,
      matchedEmployeeCode: matchedEmp ? resolvedErpCode : undefined,
      matchedBy: matchResult.status === 'matched' ? matchResult.matchedBy : undefined,
      mappingStatus: matchResult.mappingStatus,
      oldCode: oldCodeRaw ? String(oldCodeRaw).trim() : matchedEmp?.oldCode || '',
      companyName: companyName || matchedEmp?.currentClientName || '',
      employeeName: matchedEmp?.name || empName,
      attendanceDate: dateNorm,
      status: statusNorm,
      originalStatusCode: codeResolved.originalCode || undefined,
      suggestedCorrection:
        codeResolved.originalCode && !codeResolved.code
          ? `Map '${codeResolved.originalCode}' to an ERP code`
          : undefined,
      inTime: inTimeNorm || undefined,
      outTime: outTimeNorm || undefined,
      isNextDay,
      breakDuration: breakDurationRaw ? String(breakDurationRaw).trim() : undefined,
      breakMinutes,
      shift,
      workingHours,
      regularHours,
      otHours,
      approvedOtHours: otHours,
      incentiveHours: incentiveHoursNum,
      remarks,
      matchedEmployeeId: matchedEmp?.id,
      matchedCompanyId: matchedEmp?.currentClientId,
      isValid: errors.length === 0,
      errors,
    };

    if (parsedRow.isValid) {
      validRows.push(parsedRow);
    } else {
      invalidRows.push(parsedRow);
      skippedCount += 1;
    }
  }

  return {
    formatDetected: 'rowwise',
    detectedHeaders,
    sampleValuesByHeader,
    columnMapping,
    mappingConfidence,
    detectedStatusCodes: Array.from(detectedStatusCodesSet),
    unknownCodes: Array.from(unknownCodesSet),
    employeeMatchSummary: Array.from(employeeMatchMap.values()),
    unmatchedEmployeesCount: unmatchedEmpKeys.size,
    invalidDatesCount,
    missingEmployeeIdsCount,
    detectedMonthYear: null,
    needsMonthYearSelection: false,
    reconciliation: buildImportReconciliation({
      companyId: options.selectedCompanyId,
      sourceEmployeeRows,
      uniqueSourceEmployeeIds: uniqueSourceEmpIds.size,
      matchedEmployeesCount: matchedEmpIds.size,
      unmatchedEmployeesCount: unmatchedEmpKeys.size,
      duplicateIdsInFileCount,
      blankRowsSkipped,
      unknownCodesCount: unknownCodesSet.size,
      validRows,
      totalSourceOtHours,
      otColumnDetected: Boolean(columnMapping.otHours),
      otWarnings,
    }),
    totalRows: validRows.length + invalidRows.length,
    matchedEmployeesCount: matchedEmpIds.size,
    validRows,
    invalidRows,
    duplicateCount,
    skippedCount,
  };
}

/**
 * Parse and validate an attendance spreadsheet (.xlsx, .xls, .csv).
 * Automatically detects whether the sheet is:
 * 1. Official row-wise template (7-column or 11-column).
 * 2. Monthly attendance matrix (EMP ID, NAME, Day 1..31, Total W/D, Total OT Hrs).
 */
export async function parseAttendanceImportFile(
  file: File | ArrayBuffer,
  options: ParseAttendanceOptions
): Promise<AttendanceImportResult> {
  const XLSX = await import('xlsx');

  let arrayBuffer: ArrayBuffer;
  if (file instanceof File) {
    arrayBuffer = await file.arrayBuffer();
  } else {
    arrayBuffer = file;
  }

  const wb = XLSX.read(arrayBuffer, { type: 'array' });
  const sheetNames = wb.SheetNames || [];
  const firstSheetName = sheetNames[0];
  if (!firstSheetName) {
    throw new Error('Spreadsheet contains no sheets');
  }

  const targetSheetName =
    options.sheetName && sheetNames.includes(options.sheetName)
      ? options.sheetName
      : firstSheetName;

  const sheet = wb.Sheets[targetSheetName];
  const rawRows: any[][] = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: '',
  });

  if (rawRows.length === 0) {
    throw new Error(`Worksheet '${targetSheetName}' contains no data rows`);
  }

  // 1. Detect format and header structure (passing forcedHeaderRowIndex when user overrides header row)
  const forcedHeader =
    options.headerRowIndex !== undefined &&
    options.headerRowIndex >= 0 &&
    options.headerRowIndex < rawRows.length
      ? options.headerRowIndex
      : undefined;
  const detection = detectAttendanceSheetFormat(rawRows, forcedHeader);

  // 2. Extract Month and Year if Monthly Matrix
  const detectedMonthYear = extractMonthYearFromSheet(rawRows, targetSheetName);

  const result =
    detection.format === 'matrix'
      ? parseMonthlyMatrixSheet(rawRows, detection, options, detectedMonthYear)
      : parseRowWiseAttendanceSheet(rawRows, detection, options);

  return {
    ...result,
    sheetNames,
    selectedSheetName: targetSheetName,
    headerRowIndex: detection.headerRowIndex,
    previewRawRows: rawRows.slice(0, 6),
  };
}

/**
 * Generate a downloadable Excel attendance template (Row-wise layout with standard fields).
 */
export async function generateAttendanceTemplate(): Promise<Blob> {
  const XLSX = await import('xlsx');

  const headers = [...ATTENDANCE_TEMPLATE_STANDARD_COLUMNS];
  const sampleRows = [
    [
      'GE3P0007',
      'ROJA',
      '2026-11-01',
      '09:00 AM',
      '06:00 PM',
      '60',
      'General',
      'P',
      'Standard 8h working shift',
    ],
    [
      'GE3P0022',
      'B CHINNAKANU',
      '2026-11-01',
      '09:00 AM',
      '08:00 PM',
      '60',
      'General',
      'P',
      '10 net hours (8 reg + 2 OT)',
    ],
    [
      'GE3P0194',
      'Y BHAGYALAKSHMI',
      '2026-11-01',
      '10:00 PM',
      '07:00 AM',
      '60',
      'Night',
      'P',
      'Overnight shift duty',
    ],
    [
      'GE3P0220',
      'ASHOK SINGH',
      '2026-11-01',
      '09:00 AM',
      '01:30 PM',
      '0',
      'General',
      'HD',
      'Half day shift',
    ],
    [
      'GE3P0240',
      'PACHA KIRAN KUMAR',
      '2026-11-01',
      '',
      '',
      '0',
      'General',
      'WO',
      'Weekly off',
    ],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);

  ws['!cols'] = [
    { wch: 16 }, // Employee ID
    { wch: 24 }, // Employee Name
    { wch: 16 }, // Attendance Date
    { wch: 16 }, // Check-in Time
    { wch: 16 }, // Check-out Time
    { wch: 16 }, // Break Duration
    { wch: 14 }, // Shift
    { wch: 10 }, // Status
    { wch: 30 }, // Remarks
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Attendance_Template');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * Generate a downloadable Monthly Matrix Attendance Template (1..31 days)
 */
export async function generateMonthlyMatrixTemplate(
  year: number,
  month: number
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const daysInMonth = new Date(year, month, 0).getDate();
  const monthName = MONTH_NAMES[month - 1];

  const titleRow = [`GOWTHAM ENTERPRISES - ATTENDANCE SHEET FOR THE MONTH OF ${monthName.toUpperCase()} ${year}`];
  const emptyRow: string[] = [];

  const headers = ['S.No', 'EMP ID', 'NAME'];
  for (let d = 1; d <= 31; d++) {
    headers.push(String(d));
  }
  headers.push('Total W/D', 'Total OT Hrs');

  const sampleRow1 = [1, 'GE3P0007', 'ROJA'];
  const sampleRow2 = [2, 'GE3P0022', 'B CHINNAKANU'];

  for (let d = 1; d <= 31; d++) {
    if (d > daysInMonth) {
      sampleRow1.push('-');
      sampleRow2.push('-');
    } else if (d % 7 === 0) {
      sampleRow1.push('WO');
      sampleRow2.push('WO');
    } else {
      sampleRow1.push('P');
      sampleRow2.push(d === 15 ? 'HD' : 'P');
    }
  }
  sampleRow1.push(daysInMonth - 4, 0);
  sampleRow2.push(daysInMonth - 4, 2);

  const ws = XLSX.utils.aoa_to_sheet([
    titleRow,
    emptyRow,
    headers,
    sampleRow1,
    sampleRow2,
  ]);

  const colWidths = [{ wch: 6 }, { wch: 16 }, { wch: 24 }];
  for (let d = 1; d <= 31; d++) {
    colWidths.push({ wch: 5 });
  }
  colWidths.push({ wch: 12 }, { wch: 14 });
  ws['!cols'] = colWidths;

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `${monthName}_${year}`);

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * Generate an Excel file containing all failed rows and error reasons for download
 */
export async function generateImportErrorReport(
  invalidRows: ParsedAttendanceImportRow[]
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const headers = [
    'Row Number',
    'Employee ID',
    'Employee Name',
    'Company Name',
    'Attendance Date',
    'Status',
    'Check-in Time',
    'Check-out Time',
    'Break Duration',
    'Shift',
    'Working Hours',
    'OT Hours',
    'Error Details',
  ];

  const data = invalidRows.map((r) => [
    r.rowNumber,
    r.employeeCode,
    r.employeeName,
    r.companyName,
    r.attendanceDate,
    r.status,
    r.inTime || '',
    r.outTime || '',
    r.breakDuration || r.breakMinutes || '',
    r.shift || '',
    r.workingHours || 0,
    r.otHours || 0,
    r.errors.join(' | '),
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
  ws['!cols'] = [
    { wch: 12 },
    { wch: 16 },
    { wch: 22 },
    { wch: 28 },
    { wch: 16 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 10 },
    { wch: 60 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Attendance_Import_Errors');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
