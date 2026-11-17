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
} from '@/lib/attendance/calculations';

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
 * Normalize date string from various common formats (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or Excel date number).
 */
export function normalizeDate(val: any): string {
  if (!val) return '';
  if (typeof val === 'number') {
    // Excel serial date to JS Date
    const utc_days = Math.floor(val - 25569);
    const utc_value = utc_days * 86400;
    const date_info = new Date(utc_value * 1000);
    const y = date_info.getUTCFullYear();
    const m = String(date_info.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date_info.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const str = String(val).trim();
  if (dateFormatRegex.test(str)) {
    return str;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    return `${y}-${m}-${d}`;
  }

  return str;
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
  if (s === 'PH' || s === 'PUBLIC HOLIDAY' || s === 'PUBLICHOLIDAY' || s === 'H' || s === 'HOLIDAY' || s === 'NH') {
    return 'H';
  }
  if (s === 'HD' || s === 'HALF DAY' || s === 'HALFDAY' || s === 'HALF') return 'HD';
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
export function detectAttendanceSheetFormat(rawRows: any[][]): MatrixSheetDetection {
  const scanLimit = Math.min(rawRows.length, 25);

  // Check for Monthly Matrix format first
  for (let r = 0; r < scanLimit; r++) {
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
      const valStr = String(cell).trim();
      const lower = valStr.toLowerCase();

      // Check for S.No / Serial No
      if (/^(s\.?no|serial|sl\.?no|sl\s+no)$/i.test(valStr)) {
        summaryCols.add(c);
        continue;
      }

      // Check for EMP ID column
      if (
        empIdCol === -1 &&
        /^(emp([_\s\-]?id|[_\s\-]?code)?|employee([_\s\-]?id|[_\s\-]?code)?|empid|staff([_\s\-]?id)?|id|code)$/i.test(
          valStr
        )
      ) {
        empIdCol = c;
        continue;
      }

      // Check for NAME column
      if (
        nameCol === -1 &&
        /^(name|emp([_\s\-]?name)?|employee([_\s\-]?name)?|staff([_\s\-]?name)?)$/i.test(valStr)
      ) {
        nameCol = c;
        continue;
      }

      // Check for Total W/D / Worked Days summary
      const normalizedHeader = valStr.replace(/[\r\n\t]+/g, ' ').replace(/\./g, '').trim();
      if (/^(total\s*(working\s*days|w\/?d|wd|worked\s*days|present\s*days|days)|w\/?d)$/i.test(normalizedHeader)) {
        totalWdCol = c;
        summaryCols.add(c);
        continue;
      }

      // Check for Total OT Hrs summary
      if (/^(total\s*(ot|overtime)(\s*(hrs|hours)?)?|(ot|overtime)(\s*(hrs|hours)?)?)$/i.test(normalizedHeader)) {
        totalOtCol = c;
        summaryCols.add(c);
        continue;
      }

      // Check for day columns 1 to 31
      let dayNum: number | null = null;
      if (typeof cell === 'number' && Number.isInteger(cell) && cell >= 1 && cell <= 31) {
        dayNum = cell;
      } else {
        const dayMatch = valStr.match(/^(?:day[\s\-_]*)?0?([1-9]|[12]\d|3[01])$/i);
        if (dayMatch) {
          dayNum = parseInt(dayMatch[1], 10);
        }
      }

      if (dayNum !== null && dayNum >= 1 && dayNum <= 31) {
        dayCols.set(dayNum, c);
      }
    }

    // A valid monthly matrix requires:
    // 1. An EMP ID column identified
    // 2. At least 15 day columns identified (e.g. 1..28 or 1..31)
    if (empIdCol !== -1 && dayCols.size >= 15) {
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
  for (let r = 0; r < scanLimit; r++) {
    const row = rawRows[r];
    if (!Array.isArray(row) || row.length === 0) continue;

    let hasEmpId = false;
    let hasDate = false;
    let hasStatus = false;
    let empIdCol = -1;
    let nameCol = -1;

    for (let c = 0; c < row.length; c++) {
      const valStr = String(row[c] || '').trim().toLowerCase();
      if (/^(emp([_\s\-]?id|[_\s\-]?code)?|employee([_\s\-]?id|[_\s\-]?code)?|empid)$/i.test(valStr)) {
        hasEmpId = true;
        empIdCol = c;
      }
      if (/^(attendance([_\s\-]?date)?|date)$/i.test(valStr)) {
        hasDate = true;
      }
      if (/^(attendance([_\s\-]?status)?|status)$/i.test(valStr)) {
        hasStatus = true;
      }
      if (/^(employee([_\s\-]?name)?|emp([_\s\-]?name)?|name)$/i.test(valStr)) {
        nameCol = c;
      }
    }

    if (hasEmpId && (hasDate || hasStatus)) {
      return {
        format: 'rowwise',
        headerRowIndex: r,
        empIdColIndex: empIdCol,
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
}

export interface AttendanceImportResult {
  formatDetected: 'matrix' | 'rowwise';
  detectedMonthYear?: { year: number; month: number; label: string } | null;
  needsMonthYearSelection?: boolean;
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

  // Pre-index existing employees by code and ID
  const empByCode = new Map<string, Employee>();
  for (const emp of options.existingEmployees) {
    const code = (emp.employeeCode || emp.employeeId || '').trim().toUpperCase();
    if (code) empByCode.set(code, emp);
    empByCode.set(emp.id, emp);
  }

  // Set of existing database keys: "employeeCode|date"
  const existingDbKeys = new Set<string>();
  for (const rec of options.existingRecords) {
    existingDbKeys.add(`${rec.employeeCode.toUpperCase()}|${rec.date}`);
  }

  const seenInFile = new Set<string>();
  const seenEmpInFile = new Set<string>();

  const validRows: ParsedAttendanceImportRow[] = [];
  const invalidRows: ParsedAttendanceImportRow[] = [];
  let duplicateCount = 0;
  let skippedCount = 0;
  let employeeCount = 0;

  const blankPolicy = options.blankCellPolicy || 'skip';

  // Process rows starting right after the detected header row
  for (let r = detection.headerRowIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!Array.isArray(row) || row.length === 0) continue;

    // Check if entire row is empty
    const hasAnyCell = row.some((cell) => cell !== undefined && cell !== null && String(cell).trim() !== '');
    if (!hasAnyCell) continue;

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
      continue;
    }

    const empIdRaw = row[detection.empIdColIndex];
    if (empIdRaw === undefined || empIdRaw === null || String(empIdRaw).trim() === '') {
      // Missing employee ID in a row that has data
      const hasOtherData = row.some((c, idx) => idx !== detection.empIdColIndex && c !== undefined && c !== null && String(c).trim() !== '');
      if (hasOtherData) {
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

    // Preserve employee ID exactly
    const empCode = String(empIdRaw).trim().toUpperCase();
    const empNameRaw = detection.nameColIndex !== -1 ? row[detection.nameColIndex] : '';
    const empName = empNameRaw !== undefined && empNameRaw !== null ? String(empNameRaw).trim() : '';

    employeeCount += 1;
    const employeeErrors: string[] = [];

    // In-file duplicate employee row check
    if (seenEmpInFile.has(empCode)) {
      employeeErrors.push(`Duplicate employee entry in file for Employee ID '${empCode}'`);
      duplicateCount += 1;
    } else {
      seenEmpInFile.add(empCode);
    }

    // Employee existence check
    const matchedEmp = empByCode.get(empCode);
    if (!matchedEmp) {
      employeeErrors.push(`Employee ID '${empCode}' not found in Employee Master`);
    } else {
      // Inactive/resigned restriction check
      if (
        ['resigned', 'relieved', 'inactive', 'archived'].includes(matchedEmp.status) &&
        !options.allowInactive
      ) {
        employeeErrors.push(
          `Employee is ${matchedEmp.status}. Attendance marking is restricted for inactive or relieved personnel.`
        );
      }

      // Cross-company validation
      if (options.selectedCompanyId && options.selectedCompanyId !== 'all') {
        const empCompId = matchedEmp.currentClientId || (matchedEmp as any).clientId;
        const empCompName = matchedEmp.currentClientName || (matchedEmp as any).companyName || empCompId;
        if (empCompId && empCompId !== options.selectedCompanyId) {
          employeeErrors.push(
            `Cross-company restriction: Selected company is '${options.selectedCompanyName || options.selectedCompanyId}', but Employee ${empCode} is assigned to '${empCompName}'. Never import an employee from another company into the selected company.`
          );
        }
      }
    }

    let markedDaysCount = 0;

    // Extract summary columns if present: Total W/D and Total OT Hrs from monthly matrix
    const totalWdRaw = detection.totalWdColIndex !== -1 ? row[detection.totalWdColIndex] : '';
    const parsedTotalWd = totalWdRaw !== undefined && totalWdRaw !== null && totalWdRaw !== '' ? Number(totalWdRaw) : 0;
    const totalWdDays = !isNaN(parsedTotalWd) && parsedTotalWd > 0 ? parsedTotalWd : 0;

    const totalOtRaw = detection.totalOtColIndex !== -1 ? row[detection.totalOtColIndex] : '';
    const parsedTotalOt = totalOtRaw !== undefined && totalOtRaw !== null && totalOtRaw !== '' ? Number(totalOtRaw) : 0;
    const totalOtHrs = !isNaN(parsedTotalOt) && parsedTotalOt > 0 ? parsedTotalOt : 0;

    // Pass through valid days to find days marked as 'P' (and 'HD') for OT distribution
    const dayStatuses: Array<{ day: number; rawStr: string; statusNorm: AttendanceCode | null }> = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const colIndex = detection.dayCols.get(day);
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
    const eligibleOtDays = presentDays.length > 0 ? presentDays : dayStatuses.filter((d) => d.statusNorm === 'HD');
    const otDayMap = new Map<number, number>();

    if (totalOtHrs > 0 && eligibleOtDays.length > 0) {
      const k = eligibleOtDays.length;
      const baseMinutes = Math.floor((totalOtHrs * 60) / k);
      const remainderMinutes = Math.round(totalOtHrs * 60) - (baseMinutes * k);

      for (let i = 0; i < k; i++) {
        const extraMin = i < remainderMinutes ? 1 : 0;
        const dayMinutes = baseMinutes + extraMin;
        const dayOt = Math.round((dayMinutes / 60) * 100) / 100;
        otDayMap.set(eligibleOtDays[i].day, dayOt);
      }
    }

    // Process valid days in this calendar month (1 to daysInMonth)
    // Days beyond daysInMonth (e.g. Day 31 in November or Day 29..31 in February) are strictly ignored
    for (let day = 1; day <= daysInMonth; day++) {
      const colIndex = detection.dayCols.get(day);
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
      const statusNorm = normalizeMatrixStatusCode(rawStr);
      const cellErrors = [...employeeErrors];

      if (!statusNorm) {
        cellErrors.push(
          `Invalid attendance code '${rawStr}' on day ${day}. Allowed: P, A, WO, PH, H, HD, PL, SL, CL, LWP`
        );
      }

      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const rowKey = `${empCode}|${dateStr}`;

      if (seenInFile.has(rowKey)) {
        cellErrors.push(`Duplicate record for Employee ${empCode} on date ${dateStr}`);
        duplicateCount += 1;
      } else {
        seenInFile.add(rowKey);
      }

      if (existingDbKeys.has(rowKey)) {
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

      if (statusNorm === 'P') {
        const dayOt = otDayMap.get(day) || 0;
        otHours = dayOt;
        approvedOtHours = dayOt;
        regularHours = 8.0;
        workingHours = 8.0 + dayOt;
        breakMinutes = 60;
        inTime = '09:00';
        outTime = formatMinutesToTime(9 * 60 + 60 + (8 + dayOt) * 60);
      } else if (statusNorm === 'HD') {
        const dayOt = otDayMap.get(day) || 0;
        otHours = dayOt;
        approvedOtHours = dayOt;
        regularHours = 4.0;
        workingHours = 4.0 + dayOt;
        breakMinutes = 30;
        inTime = '09:00';
        outTime = formatMinutesToTime(9 * 60 + 30 + (4 + dayOt) * 60);
      }

      const parsedRow: ParsedAttendanceImportRow = {
        rowNumber: r + 1,
        slNo: employeeCount,
        employeeCode: empCode,
        oldCode: matchedEmp?.oldCode || '',
        companyName: matchedEmp?.currentClientName || options.selectedCompanyName || '',
        employeeName: matchedEmp?.name || empName,
        attendanceDate: dateStr,
        status: statusNorm || ('UNMARKED' as any),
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
        employeeCode: empCode,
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

  return {
    formatDetected: 'matrix',
    detectedMonthYear: {
      year,
      month,
      label: `${MONTH_NAMES[month - 1]} ${year}`,
    },
    needsMonthYearSelection: false,
    matrixMetadata: {
      headerRowIndex: detection.headerRowIndex,
      empIdColIndex: detection.empIdColIndex,
      nameColIndex: detection.nameColIndex,
      daysCount: detection.dayCols.size,
      totalEmployees: employeeCount,
      daysProcessed: daysInMonth,
    },
    totalRows: validRows.length + invalidRows.length,
    matchedEmployeesCount: seenEmpInFile.size,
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
  // Pre-index existing employees by code, id, oldCode, and normalized alphanumeric code
  const empByCode = new Map<string, Employee>();
  const normalizeCode = (c: string) => c.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  for (const emp of options.existingEmployees) {
    const code = (emp.employeeCode || emp.employeeId || '').trim().toUpperCase();
    if (code) {
      empByCode.set(code, emp);
      empByCode.set(normalizeCode(code), emp);
    }
    if (emp.id) {
      empByCode.set(emp.id.trim().toUpperCase(), emp);
      empByCode.set(normalizeCode(emp.id), emp);
    }
    if (emp.oldCode) {
      empByCode.set(emp.oldCode.trim().toUpperCase(), emp);
      empByCode.set(normalizeCode(emp.oldCode), emp);
    }
  }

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

  const validRows: ParsedAttendanceImportRow[] = [];
  const invalidRows: ParsedAttendanceImportRow[] = [];
  let duplicateCount = 0;
  let skippedCount = 0;

  // Build header map from detection.headerRowIndex
  const headerRow = rawRows[detection.headerRowIndex] || [];
  const colIndexMap = new Map<string, number>();
  for (let c = 0; c < headerRow.length; c++) {
    const title = String(headerRow[c] || '').trim().toLowerCase();
    if (title) colIndexMap.set(title, c);
  }

  const getCol = (row: any[], ...aliases: string[]): any => {
    for (const alias of aliases) {
      const idx = colIndexMap.get(alias.toLowerCase());
      if (idx !== undefined && row[idx] !== undefined && row[idx] !== null) {
        return row[idx];
      }
    }
    return '';
  };

  for (let i = detection.headerRowIndex + 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!Array.isArray(row) || row.length === 0) continue;
    const hasAnyCell = row.some((cell) => cell !== undefined && cell !== null && String(cell).trim() !== '');
    if (!hasAnyCell) continue;

    const rowNumber = i + 1;
    const errors: string[] = [];

    const empCodeRaw = getCol(
      row,
      'Employee ID',
      'Employee Code',
      'employee_id',
      'emp_id',
      'emp id',
      'empid',
      'id',
      'code',
      'staff id',
      'staff_id'
    );
    const companyNameRaw = getCol(row, 'Company Name', 'Company', 'Client Name', 'Client', 'company_name', 'client_name');
    const empNameRaw = getCol(row, 'Employee Name', 'Name', 'Staff Name', 'Emp Name', 'employee_name');
    const dateRaw = getCol(row, 'Attendance Date', 'Date', 'Day', 'attendance_date');
    const statusRaw = getCol(row, 'Attendance Status', 'Status', 'attendance_status');
    const inTimeRaw = getCol(row, 'Check-in Time', 'Check-in', 'Check In', 'check_in', 'In Time', 'InTime', 'Punch In', 'In');
    const outTimeRaw = getCol(row, 'Check-out Time', 'Check-out', 'Check Out', 'check_out', 'Out Time', 'OutTime', 'Punch Out', 'Out');
    const breakDurationRaw = getCol(
      row,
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
    );
    const shiftRaw = getCol(row, 'Shift', 'Shift Name', 'Shift Code', 'Work Shift', 'shift_name');
    const otHoursRaw = getCol(row, 'OT Hours', 'OT', 'OTHours', 'Overtime', 'ot_hours');
    const remarksRaw = getCol(row, 'Remarks', 'Remark', 'Notes', 'Comment');
    const oldCodeRaw = getCol(row, 'Old Code', 'OLD CODE', 'old_code');
    const slNoRaw = getCol(row, 'Sl No', 'Sl. No', 'S.No', 'SNo', 'Serial No');

    const empCode = String(empCodeRaw).trim().toUpperCase();
    const companyName = String(companyNameRaw).trim();
    const empName = String(empNameRaw).trim();
    const dateNorm = normalizeDate(dateRaw);
    let statusNorm = normalizeMatrixStatusCode(statusRaw) || (String(statusRaw).trim().toUpperCase() as AttendanceCode);
    const inTimeNorm = normalizeTime(inTimeRaw);
    const outTimeNorm = normalizeTime(outTimeRaw);
    const otHoursNum = Number(otHoursRaw) || 0;
    const shift = String(shiftRaw || '').trim() || 'General';
    const remarks = String(remarksRaw).trim();

    // 1. Employee code validation
    if (!empCode) {
      errors.push('Employee ID is required');
    }

    // 2. Employee existence check
    const matchedEmp = empCode ? (empByCode.get(empCode) || empByCode.get(normalizeCode(empCode))) : undefined;
    if (empCode && !matchedEmp) {
      errors.push(`Employee ID '${empCode}' not found in Employee Master`);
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
      if (options.selectedCompanyId && options.selectedCompanyId !== 'all') {
        const empCompId = matchedEmp.currentClientId || (matchedEmp as any).clientId;
        const empCompName = matchedEmp.currentClientName || (matchedEmp as any).companyName || empCompId;
        if (empCompId && empCompId !== options.selectedCompanyId) {
          errors.push(
            `Cross-company restriction: Selected company is '${options.selectedCompanyName || options.selectedCompanyId}', but Employee ${empCode} is assigned to '${empCompName}'.`
          );
        }
      }

      if (companyName) {
        const matchComp =
          matchedEmp.currentClientName.toLowerCase().includes(companyName.toLowerCase()) ||
          companyName.toLowerCase().includes(matchedEmp.currentClientName.toLowerCase());
        if (!matchComp) {
          errors.push(
            `Company mismatch: Employee belongs to '${matchedEmp.currentClientName}', file specified '${companyName}'`
          );
        }
      }
    }

    // 5. Date validation
    if (!dateNorm || !dateFormatRegex.test(dateNorm)) {
      errors.push(`Invalid Attendance Date '${dateRaw}'. Expected YYYY-MM-DD`);
    } else if (options.selectedDate && dateNorm !== options.selectedDate) {
      errors.push(
        `Date mismatch: Selected attendance date is '${options.selectedDate}', row specifies '${dateNorm}'`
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
    const otHours = (!hasInTime && !hasOutTime && otHoursNum > 0) ? otHoursNum : hoursCalc.otHours;
    const isNextDay = hoursCalc.isNextDay;
    const breakMinutes = hoursCalc.breakMinutes;

    // 7. Attendance status validation / deduction
    if (!statusNorm || statusNorm === 'UNMARKED') {
      if (workingHours >= 4.0) {
        statusNorm = 'P';
      } else if (workingHours > 0) {
        statusNorm = 'HD';
      } else if (!hasInTime && !hasOutTime) {
        statusNorm = 'A';
      } else {
        statusNorm = 'UNMARKED';
      }
    } else if (!ATTENDANCE_CODE_ENUM.includes(statusNorm)) {
      errors.push(
        `Invalid status '${statusNorm}'. Allowed: P, A, HD, WO, PL, SL, CL, H, LWP`
      );
    }

    // 8. In-file duplicate check
    const rowKey = `${empCode}|${dateNorm}`;
    if (empCode && dateNorm) {
      if (seenInFile.has(rowKey)) {
        errors.push(`Duplicate row in file for Employee ${empCode} on date ${dateNorm}`);
        duplicateCount += 1;
      } else {
        seenInFile.add(rowKey);
      }

      // Check existing database duplicate
      if (existingDbKeys.has(rowKey) || (matchedEmp && existingDbKeys.has(`${matchedEmp.id.toUpperCase()}|${dateNorm}`))) {
        duplicateCount += 1;
      }
    }

    const parsedRow: ParsedAttendanceImportRow = {
      rowNumber,
      slNo: Number(slNoRaw) || rowNumber - 1,
      employeeCode: empCode,
      oldCode: oldCodeRaw ? String(oldCodeRaw).trim() : matchedEmp?.oldCode || '',
      companyName: companyName || matchedEmp?.currentClientName || '',
      employeeName: empName || matchedEmp?.name || '',
      attendanceDate: dateNorm,
      status: statusNorm,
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
    detectedMonthYear: null,
    needsMonthYearSelection: false,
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
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Spreadsheet contains no sheets');
  }

  const sheet = wb.Sheets[firstSheetName];
  const rawRows: any[][] = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: '',
  });

  if (rawRows.length === 0) {
    throw new Error('Spreadsheet contains no data rows');
  }

  // 1. Detect format and header structure
  const detection = detectAttendanceSheetFormat(rawRows);

  // 2. Extract Month and Year if Monthly Matrix
  const detectedMonthYear = extractMonthYearFromSheet(rawRows, firstSheetName);

  if (detection.format === 'matrix') {
    return parseMonthlyMatrixSheet(rawRows, detection, options, detectedMonthYear);
  }

  // 3. Fallback to Row-Wise parser
  return parseRowWiseAttendanceSheet(rawRows, detection, options);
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
