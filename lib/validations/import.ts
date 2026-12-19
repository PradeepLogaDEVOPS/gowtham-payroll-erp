import { z } from 'zod';
import type { ClientCompany } from '@/lib/types/domain';

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const MOBILE_REGEX = /^[6-9]\d{9}$/;
const UAN_REGEX = /^\d{12}$/;
const ESI_REGEX = /^(\d{10}|\d{17})$/;
const AADHAAR_REGEX = /^\d{12}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Standardized Employee Import Template Columns (37 columns).
 * Includes both Client Code and Company Name for unambiguous multi-client mapping.
 */
export const STANDARD_EMPLOYEE_TEMPLATE_COLUMNS = [
  'Sl No',
  'ERP Employee ID',
  'Old Employee Code',
  'Client Code',
  'Company Name',
  'Employee Name',
  'Gender',
  'Date of Birth',
  'Date of Joining',
  'Father Name',
  'Husband Name',
  'Designation',
  'Department',
  'Location',
  'Employment Status',
  'Actual Gross Salary / Rate',
  'Notice Given Date',
  'Spot Resignation Letter Date',
  'Relieving Date',
  'Year And Month Completed',
  'Reason For Leaving',
  'Qualification',
  'Mobile Number',
  'Email',
  'PAN No',
  'AADHAR CARD',
  'Blood Group',
  'Bank Account No',
  'IFSC Code',
  'Bank Name',
  'ESI No',
  'UAN No',
  'PF No',
  'Present Address',
  'Permanent Address',
  'Reporting Head',
  'Remarks',
] as const;

/** Legacy 36-column list preserved for backward compatibility */
export const CLIENT_MASTER_COLUMNS = [
  'Sl No',
  'Employee ID',
  'OLD CODE',
  'Company Name',
  'Employee Name',
  'Gender',
  'DOB',
  'DOJ',
  'Father Name',
  'Husband Name',
  'Designation',
  'Department',
  'Location',
  'Status',
  'Actual Gross Salary / Rate',
  'Notice Given Date',
  'Spot Resignation Letter Date',
  'Relieving Date',
  'Year And Month Completed',
  'Reason For Leaving',
  'Qualification',
  'Mobile',
  'Email',
  'PAN No',
  'AADHAR CARD',
  'Blood Group',
  'Bank Account No',
  'IFSC Code',
  'Bank Name',
  'ESI No',
  'UAN No',
  'PF No',
  'Present Address',
  'Permanent Address',
  'Reporting Head',
  'Remarks',
] as const;

/**
 * Normalize a header string for flexible matching:
 * strips newlines, punctuation, dots, spaces, and lowercases.
 */
export function normalizeHeaderKey(header: string): string {
  return String(header || '')
    .toLowerCase()
    .replace(/[\r\n]+/g, ' ')
    .replace(/[^a-z0-9]/g, '');
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Normalize Excel date serials, Date objects, and common string date formats into YYYY-MM-DD.
 * Returns { value, valid } so callers can distinguish empty vs malformed dates.
 */
export function normalizeExcelDate(raw: unknown): { value: string; valid: boolean } {
  if (raw === null || raw === undefined) return { value: '', valid: true };

  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return { value: '', valid: false };
    // Use local components to avoid UTC midnight day-shift in IST (+05:30)
    const y = raw.getFullYear();
    const m = raw.getMonth() + 1;
    const d = raw.getDate();
    if (!isValidCalendarDate(y, m, d)) return { value: '', valid: false };
    return { value: formatYmd(y, m, d), valid: true };
  }

  if (typeof raw === 'number') {
    if (!isFinite(raw) || raw < 1 || raw > 2958465) return { value: String(raw), valid: false };
    // Excel epoch: 1899-12-30 (accounts for Excel's 1900 leap-year bug)
    const excelEpochMs = Date.UTC(1899, 11, 30);
    const wholeDays = Math.floor(raw);
    const dt = new Date(excelEpochMs + wholeDays * 86400000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    if (!isValidCalendarDate(y, m, d)) return { value: String(raw), valid: false };
    return { value: formatYmd(y, m, d), valid: true };
  }

  const str = String(raw).trim();
  if (!str) return { value: '', valid: true };

  // Numeric string Excel serial (e.g. "42950")
  if (/^\d{5}$/.test(str)) {
    const num = parseInt(str, 10);
    if (num >= 10000 && num <= 80000) {
      return normalizeExcelDate(num);
    }
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD
  let match = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (match) {
    const y = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const d = parseInt(match[3], 10);
    if (isValidCalendarDate(y, m, d)) return { value: formatYmd(y, m, d), valid: true };
    return { value: str, valid: false };
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
  match = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (match) {
    const d = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    let y = parseInt(match[3], 10);
    if (y < 100) y += y >= 50 ? 1900 : 2000;
    if (isValidCalendarDate(y, m, d)) return { value: formatYmd(y, m, d), valid: true };
    return { value: str, valid: false };
  }

  // DD-MMM-YYYY or DD MMM YYYY (e.g. 15-Aug-2017, 05 Jan 2025)
  match = str.match(/^(\d{1,2})[-\s./]+([A-Za-z]{3,9})[-\s./]+(\d{2,4})$/);
  if (match) {
    const d = parseInt(match[1], 10);
    const m = MONTH_MAP[match[2].toLowerCase()];
    let y = parseInt(match[3], 10);
    if (y < 100) y += y >= 50 ? 1900 : 2000;
    if (m && isValidCalendarDate(y, m, d)) return { value: formatYmd(y, m, d), valid: true };
    return { value: str, valid: false };
  }

  // MMM DD, YYYY
  match = str.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (match) {
    const m = MONTH_MAP[match[1].toLowerCase()];
    const d = parseInt(match[2], 10);
    const y = parseInt(match[3], 10);
    if (m && isValidCalendarDate(y, m, d)) return { value: formatYmd(y, m, d), valid: true };
    return { value: str, valid: false };
  }

  return { value: str, valid: false };
}

/**
 * Normalize Indian mobile numbers stored as Excel text, numeric, or +91/0 prefixed values.
 */
export function normalizeIndianMobile(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let str = '';
  if (typeof raw === 'number') {
    if (!isFinite(raw)) return '';
    str = Math.round(raw).toString();
  } else {
    str = String(raw).trim();
    // Handle scientific notation strings like "9.84012E+09"
    if (/^\d+(\.\d+)?[eE]\+?\d+$/.test(str)) {
      const num = Number(str);
      if (isFinite(num)) str = Math.round(num).toString();
    }
  }
  let digits = str.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

/**
 * Normalize gender strings. Blank remains '' (optional per employeeFormSchema).
 */
export function normalizeGenderValue(raw: string): { value: 'male' | 'female' | 'other' | ''; valid: boolean } {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return { value: '', valid: true };
  if (clean === 'm' || clean === 'male' || clean === 'man') return { value: 'male', valid: true };
  if (clean === 'f' || clean === 'female' || clean === 'woman') return { value: 'female', valid: true };
  if (clean === 'o' || clean === 'other' || clean === 'others') return { value: 'other', valid: true };
  return { value: '', valid: false };
}

export interface ClientResolutionResult {
  ok: boolean;
  client?: ClientRef;
  error?: string;
  suggestion?: string;
  source?: 'client_code' | 'company_name' | 'selected_default';
}

export interface ClientRef {
  id: string;
  code: string;
  name: string;
  employeeIdPrefix?: string | null;
  status: string;
}

/**
 * Strict, unambiguous multi-client company resolution.
 * Never silently defaults unmatched rows to clients[0].
 */
export function resolveClientCompany(
  params: {
    clientCode?: string;
    companyName?: string;
  },
  clients: ClientRef[],
  defaultSelectedClientId?: string
): ClientResolutionResult {
  const codeRaw = String(params.clientCode || '').trim();
  const nameRaw = String(params.companyName || '').trim();

  const byId = new Map<string, ClientRef>();
  const byCode = new Map<string, ClientRef[]>();
  const byName = new Map<string, ClientRef[]>();

  for (const c of clients) {
    if (c.id) byId.set(c.id.trim().toLowerCase(), c);
    if (c.code) {
      const k = c.code.trim().toUpperCase();
      byCode.set(k, [...(byCode.get(k) || []), c]);
    }
    if (c.name) {
      const k = c.name.trim().toLowerCase();
      byName.set(k, [...(byName.get(k) || []), c]);
    }
  }

  let matchedByCode: ClientRef | undefined;
  let matchedByName: ClientRef | undefined;

  // 1. Resolve by Client Code if provided
  if (codeRaw) {
    const codeMatches = byCode.get(codeRaw.toUpperCase()) || [];
    if (codeMatches.length === 0) {
      // Also check if user put a client ID in the Client Code column
      const idMatch = byId.get(codeRaw.toLowerCase());
      if (idMatch) {
        matchedByCode = idMatch;
      } else {
        return {
          ok: false,
          error: `Unknown Client Code "${codeRaw}". No client company matches this code.`,
          suggestion: `Check Client Code in Clients Master (available: ${clients.map((c) => `${c.code} (${c.name})`).join(', ') || 'none'}).`,
        };
      }
    } else if (codeMatches.length > 1) {
      return {
        ok: false,
        error: `Ambiguous Client Code "${codeRaw}" matches multiple clients.`,
        suggestion: 'Ensure each client company has a unique Client Code.',
      };
    } else {
      matchedByCode = codeMatches[0];
    }
  }

  // 2. Resolve by Company Name if provided
  if (nameRaw) {
    const nameMatches = byName.get(nameRaw.toLowerCase()) || [];
    if (nameMatches.length === 0) {
      // If Client Code was NOT provided, also check if Company Name column actually holds a Client Code
      const asCode = !codeRaw ? (byCode.get(nameRaw.toUpperCase()) || []) : [];
      if (asCode.length === 1) {
        matchedByName = asCode[0];
      } else if (!matchedByCode) {
        return {
          ok: false,
          error: `Unknown Company Name "${nameRaw}". No matching client company found.`,
          suggestion: `Use an exact active Client Code or Company Name (e.g. ${clients.filter((c) => c.status === 'active').map((c) => `${c.code} / ${c.name}`).join(', ') || 'create client first'}).`,
        };
      }
    } else if (nameMatches.length > 1) {
      if (!matchedByCode) {
        return {
          ok: false,
          error: `Ambiguous Company Name "${nameRaw}" matches ${nameMatches.length} clients.`,
          suggestion: 'Provide the exact Client Code column to disambiguate.',
        };
      }
    } else {
      matchedByName = nameMatches[0];
    }
  }

  // 3. Conflict check if both Client Code and Company Name were provided
  if (matchedByCode && matchedByName && matchedByCode.id !== matchedByName.id) {
    return {
      ok: false,
      error: `Conflicting company values: Client Code "${codeRaw}" (${matchedByCode.name}) does not match Company Name "${nameRaw}" (${matchedByName.name}).`,
      suggestion: `Use matching Client Code "${matchedByCode.code}" and Company Name "${matchedByCode.name}".`,
    };
  }

  // 4. Conflict check if import was initiated for a specific selected client
  const resolved = matchedByCode || matchedByName;
  if (resolved) {
    if (defaultSelectedClientId && defaultSelectedClientId !== 'all' && resolved.id !== defaultSelectedClientId) {
      const selectedClient = byId.get(defaultSelectedClientId.toLowerCase());
      if (selectedClient) {
        return {
          ok: false,
          error: `Client mismatch: Row specifies "${resolved.name}" (${resolved.code}), which conflicts with selected import target "${selectedClient.name}" (${selectedClient.code}).`,
          suggestion: `Switch import target to "Auto-detect from Excel" or change the row's Client Code to "${selectedClient.code}".`,
        };
      }
    }

    if (resolved.status !== 'active') {
      return {
        ok: false,
        error: `Client "${resolved.name}" (${resolved.code}) is currently ${resolved.status}.`,
        suggestion: `Activate "${resolved.name}" in Clients Master before importing employees into it.`,
      };
    }

    return {
      ok: true,
      client: resolved,
      source: matchedByCode ? 'client_code' : 'company_name',
    };
  }

  // 5. Fallback ONLY to explicitly selected default client when row has neither Client Code nor Company Name
  if (defaultSelectedClientId && defaultSelectedClientId !== 'all') {
    const selectedClient = byId.get(defaultSelectedClientId.toLowerCase());
    if (!selectedClient) {
      return {
        ok: false,
        error: 'Selected default client company could not be found.',
        suggestion: 'Select a valid active client company.',
      };
    }
    if (selectedClient.status !== 'active') {
      return {
        ok: false,
        error: `Selected client "${selectedClient.name}" (${selectedClient.code}) is ${selectedClient.status}.`,
        suggestion: 'Activate the client company first.',
      };
    }
    return {
      ok: true,
      client: selectedClient,
      source: 'selected_default',
    };
  }

  return {
    ok: false,
    error: 'Client Code or Company Name is required.',
    suggestion: 'Fill in Client Code (e.g. CC-001) or Company Name, or select a target client company before importing.',
  };
}

/**
 * Build a normalized lookup helper for an object representing one Excel row.
 */
function createRowReader(raw: Record<string, unknown>) {
  const exactMap = new Map<string, unknown>();
  const normMap = new Map<string, unknown>();

  for (const [k, v] of Object.entries(raw)) {
    const trimmedKey = k.trim();
    if (!exactMap.has(trimmedKey)) exactMap.set(trimmedKey, v);
    const nk = normalizeHeaderKey(trimmedKey);
    if (nk && !normMap.has(nk)) normMap.set(nk, v);
  }

  const getRaw = (...aliases: string[]): unknown => {
    for (const a of aliases) {
      const direct = exactMap.get(a);
      if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
        return direct;
      }
      const norm = normMap.get(normalizeHeaderKey(a));
      if (norm !== undefined && norm !== null && String(norm).trim() !== '') {
        return norm;
      }
    }
    return '';
  };

  const getStr = (...aliases: string[]): string => {
    const v = getRaw(...aliases);
    if (v === null || v === undefined) return '';
    return String(v).replace(/\s+/g, ' ').trim();
  };

  return { getRaw, getStr };
}

function normalizeIdentifierString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!isFinite(raw)) return '';
    return Math.round(raw).toString();
  }
  const str = String(raw).trim();
  if (/^\d+(\.\d+)?[eE]\+?\d+$/.test(str)) {
    const num = Number(str);
    if (isFinite(num)) return Math.round(num).toString();
  }
  return str.replace(/\s+/g, ' ').trim();
}

export const importRowSchema = z
  .record(z.any())
  .transform((raw) => {
    const { getRaw, getStr } = createRowReader(raw);

    const slNoRaw = getStr('slNo', 'Sl No', 'SlNo', 'Serial No', 'S.No', 'S No', 'Sr No', 'Sr. No.');
    const slNo = slNoRaw ? parseInt(slNoRaw, 10) : undefined;

    const employeeId = getStr(
      'employeeId', 'ERP Employee ID', 'Employee ID', 'Emp.No', 'Emp No', 'Emp. No.',
      'Employee Code', 'Emp Code', 'Staff ID', 'EmployeeId', 'Emp ID', 'ERP ID', 'Emp. ID', 'Emp. Code', 'Worker ID'
    ).toUpperCase();

    const oldCode = getStr(
      'oldCode', 'Old Employee Code', 'OLD CODE', 'Old Code', 'OldCode', 'Legacy Code', 'Old Emp Code'
    );

    const clientCode = getStr(
      'clientCode', 'Client Code', 'ClientCode', 'Client ID', 'Company Code', 'Site Code'
    );

    const companyName = getStr(
      'companyName', 'Company Name', 'Organization Name', 'Organisation Name', 'Client Name', 'Company', 'Client', 'Unit Name', 'Unit', 'Site Name'
    );

    const name = getStr(
      'name', 'Employee Name', 'Emp Name', 'Emp. Name', 'Name', 'Employee', 'Worker Name', 'Full Name', 'Workman Name', 'Contractor Name', 'Staff Name', 'Name of Employee'
    );

    const genderRaw = getStr('gender', 'Gender', 'Sex');
    const genderNorm = normalizeGenderValue(genderRaw);

    const dobRaw = getRaw('dob', 'Date of Birth', 'DOB', 'D.O.B', 'D.O.B.', 'Birth Date');
    const dobNorm = normalizeExcelDate(dobRaw);

    const dojRaw = getRaw('doj', 'Date of Joining', 'DOJ', 'D.O.J', 'D.O.J.', 'Joining Date', 'Date Joined', 'Join Date');
    const dojNorm = normalizeExcelDate(dojRaw);

    const fatherName = getStr('fatherName', 'Father Name', "Father's Name", 'Fathers Name', 'Father');
    const husbandName = getStr('husbandName', 'Husband Name', "Husband's Name", 'Spouse Name');
    const designation = getStr('designation', 'Designation', 'Designation (if any)', 'Desig', 'Desig.', 'Role', 'Job Title', 'Position', 'Trade', 'Category');
    const department = getStr('department', 'Department', 'Area of Work', 'Work Area', 'Section', 'Dept', 'Dept.', 'Division');
    const location = getStr('location', 'Location', 'Work Location', 'Site', 'Place', 'Work Site');
    const statusRaw = getStr('status', 'Employment Status', 'Status', 'Emp Status');
    const actualGrossSalary = getStr('actualGrossSalary', 'Actual Gross Salary / Rate', 'Gross Salary', 'GrossSalary', 'Salary', 'Rate', 'Wages');

    const noticeGivenDateNorm = normalizeExcelDate(getRaw('noticeGivenDate', 'Notice Given Date'));
    const spotResignationDateNorm = normalizeExcelDate(getRaw('spotResignationDate', 'Spot Resignation Letter Date', 'Resignation Date'));
    const relievingDateNorm = normalizeExcelDate(getRaw('relievingDate', 'Relieving Date', 'Date of Leaving', 'DOL'));

    const yearAndMonthCompleted = getStr('yearAndMonthCompleted', 'Year And Month Completed', 'Tenure');
    const reasonForLeaving = getStr('reasonForLeaving', 'Reason For Leaving', 'Leaving Reason');
    const qualification = getStr('qualification', 'Qualification', 'Education');

    const mobile = normalizeIndianMobile(
      getRaw('mobile', 'Mobile Number', 'Mobile', 'Mobile No', 'Mob No', 'Mob. No.', 'Phone', 'Phone No', 'Phone Number', 'Contact No', 'Contact Number', 'Emergency Contact')
    );

    const email = getStr('email', 'Email', 'Email Address', 'Email ID', 'Mail ID').toLowerCase();
    const pan = getStr('pan', 'PAN No', 'PAN', 'Pan Number', 'PAN Number', 'PAN Card').toUpperCase();
    const aadharCard = normalizeIdentifierString(
      getRaw('aadharCard', 'AADHAR CARD', 'Aadhar Card', 'Aadhaar', 'Aadhar', 'Adhar No', 'Aadhaar Number', 'Aadhaar No', 'Aadhar No')
    ).replace(/\s+/g, '');
    const bloodGroup = getStr('bloodGroup', 'Blood Group', 'BloodGroup');
    const bankAccountNo = normalizeIdentifierString(getRaw('bankAccountNo', 'Bank Account No', 'Bank Ac no', 'Bank A/C No', 'Bank Acct No', 'Bank Account', 'Account Number', 'Account No', 'A/C No'));
    const ifscCode = getStr('ifscCode', 'IFSC Code', 'IFSC', 'IFSC CODE').toUpperCase();
    const bankName = getStr('bankName', 'Bank Name', 'Bank');
    const esiNo = normalizeIdentifierString(getRaw('esiNo', 'ESI No', 'ESI .no', 'ESI Number', 'ESIC Number', 'ESI', 'ESIC', 'ESIC No'));
    const uanNo = normalizeIdentifierString(getRaw('uanNo', 'UAN No', 'UAN', 'UAN Number'));
    const pfNo = normalizeIdentifierString(getRaw('pfNo', 'PF No', 'PF.No', 'PF .No', 'Provident Fund Number', 'PF Number', 'PF', 'EPF No'));
    const presentAddress = getStr('presentAddress', 'Present Address', 'Residential Address', 'Current Address', 'Address', 'Communication Address');
    const permanentAddress = getStr('permanentAddress', 'Permanent Address', 'Native Address');
    const reportingHead = getStr('Reporting Head', 'Reporting Manager', 'Manager', 'Supervisor');
    const remarks = getStr('Remarks', 'Remark', 'Notes', 'Comment');

    return {
      slNo: isNaN(slNo as number) ? undefined : slNo,
      employeeId,
      oldCode,
      clientCode,
      companyName,
      name,
      gender: genderNorm.value,
      _genderValid: genderNorm.valid,
      _genderRaw: genderRaw,
      dob: dobNorm.value,
      _dobValid: dobNorm.valid,
      doj: dojNorm.value,
      _dojValid: dojNorm.valid,
      _dojRaw: dojRaw ? String(dojRaw) : '',
      fatherName,
      husbandName,
      designation,
      department,
      location,
      status: statusRaw || 'Active',
      actualGrossSalary,
      noticeGivenDate: noticeGivenDateNorm.value,
      spotResignationDate: spotResignationDateNorm.value,
      relievingDate: relievingDateNorm.value,
      yearAndMonthCompleted,
      reasonForLeaving,
      qualification,
      mobile,
      email,
      pan,
      aadharCard,
      bloodGroup,
      bankAccountNo,
      ifscCode,
      bankName,
      esiNo,
      uanNo,
      pfNo,
      presentAddress,
      permanentAddress,
      address: presentAddress || permanentAddress,
      reportingHead,
      remarks,

      // Backward-compatible keys
      'Employee Code': employeeId,
      Name: name,
      Gender: genderNorm.value,
      DOB: dobNorm.value,
      DOJ: dojNorm.value,
      'Father Name': fatherName,
      Designation: designation,
      Department: department,
      'Client Code': clientCode || companyName,
      'Company Name': companyName,
      'Work Location': location,
      Mobile: mobile,
      Address: presentAddress || permanentAddress,
      PAN: pan,
      UAN: uanNo,
      'ESI Number': esiNo,
    };
  })
  .superRefine((val, ctx) => {
    if (!val.name || val.name.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Employee Name'],
        message: 'Employee Name is required and must be at least 2 characters.',
      });
    }

    if (!val._genderValid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Gender'],
        message: `Invalid Gender "${val._genderRaw}". Allowed values: Male, Female, Other (or leave blank).`,
      });
    }

    if (!val._dobValid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Date of Birth'],
        message: `Invalid Date of Birth "${val.dob}". Use YYYY-MM-DD or DD-MM-YYYY format.`,
      });
    }

    if (!val.doj) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Date of Joining'],
        message: 'Date of Joining (DOJ) is required.',
      });
    } else if (!val._dojValid || !ISO_DATE_REGEX.test(val.doj)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Date of Joining'],
        message: `Invalid Date of Joining "${val._dojRaw || val.doj}". Use YYYY-MM-DD, DD-MM-YYYY, or Excel Date format.`,
      });
    }

    if (!val.designation) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Designation'],
        message: 'Designation is required.',
      });
    }

    if (!val.department) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Department'],
        message: 'Department is required.',
      });
    }

    if (val.mobile && !MOBILE_REGEX.test(val.mobile)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Mobile Number'],
        message: `Invalid Mobile Number "${val.mobile}". Must be a 10-digit Indian mobile number starting with 6–9, or leave blank.`,
      });
    }

    if (val.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.email)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Email'],
        message: `Invalid email address format "${val.email}".`,
      });
    }

    if (val.pan && !PAN_REGEX.test(val.pan)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PAN No'],
        message: `Invalid PAN "${val.pan}". Expected 10-character format (e.g. ABCDE1234F).`,
      });
    }

    if (val.aadharCard && !AADHAAR_REGEX.test(val.aadharCard)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AADHAR CARD'],
        message: 'Aadhaar must be a 12-digit number.',
      });
    }

    if (val.ifscCode && !IFSC_REGEX.test(val.ifscCode)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['IFSC Code'],
        message: `Invalid IFSC code "${val.ifscCode}". Expected 11-character format (e.g. HDFC0001234).`,
      });
    }

    if (val.uanNo && !UAN_REGEX.test(val.uanNo)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['UAN No'],
        message: 'UAN must be a 12-digit number.',
      });
    }

    if (val.esiNo && !ESI_REGEX.test(val.esiNo)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ESI No'],
        message: 'ESI number must be 10 or 17 digits.',
      });
    }
  });

export type ImportRowInput = z.input<typeof importRowSchema>;
export type ImportRowOutput = z.output<typeof importRowSchema>;

export interface ParsedImportRow {
  rowNumber: number;
  data: ImportRowOutput;
  externalEmployeeId?: string;
  previewErpId?: string;
  resolvedClient?: {
    id: string;
    code: string;
    name: string;
    employeeIdPrefix?: string | null;
    source: 'client_code' | 'company_name' | 'selected_default';
  };
  rawRow?: Record<string, unknown>;
}

export interface DuplicateConflictRow {
  rowNumber: number;
  employeeId: string;
  existingErpId?: string;
  employeeName: string;
  clientId: string;
  clientName: string;
  existingClientId: string;
  existingClientName: string;
  sameClient: boolean;
  message: string;
  parsedRow: ParsedImportRow;
}

export type ErpImportFieldKey =
  | 'slNo'
  | 'employeeId'
  | 'oldCode'
  | 'clientCode'
  | 'companyName'
  | 'name'
  | 'gender'
  | 'dob'
  | 'doj'
  | 'fatherName'
  | 'husbandName'
  | 'designation'
  | 'department'
  | 'location'
  | 'status'
  | 'actualGrossSalary'
  | 'noticeGivenDate'
  | 'spotResignationDate'
  | 'relievingDate'
  | 'yearAndMonthCompleted'
  | 'reasonForLeaving'
  | 'qualification'
  | 'mobile'
  | 'email'
  | 'pan'
  | 'aadharCard'
  | 'bloodGroup'
  | 'bankAccountNo'
  | 'ifscCode'
  | 'bankName'
  | 'esiNo'
  | 'uanNo'
  | 'pfNo'
  | 'presentAddress'
  | 'permanentAddress'
  | 'reportingHead'
  | 'remarks';

export interface ErpImportFieldDef {
  key: ErpImportFieldKey;
  label: string;
  required: boolean;
  aliases: string[];
}

export const ERP_IMPORT_FIELDS: ErpImportFieldDef[] = [
  { key: 'slNo', label: 'Sl No', required: false, aliases: ['Sl No', 'SlNo', 'Serial No', 'S.No', 'S No', 'Sr No', 'Sr. No.'] },
  { key: 'employeeId', label: 'Employee ID', required: false, aliases: ['ERP Employee ID', 'Employee ID', 'Emp.No', 'Emp No', 'Emp. No.', 'Employee Code', 'Emp Code', 'Staff ID', 'EmployeeId', 'Emp ID', 'ERP ID', 'Worker ID'] },
  { key: 'oldCode', label: 'Old Employee Code', required: false, aliases: ['Old Employee Code', 'OLD CODE', 'Old Code', 'OldCode', 'Legacy Code', 'Old Emp Code'] },
  { key: 'clientCode', label: 'Client Code', required: false, aliases: ['Client Code', 'ClientCode', 'Client ID', 'Company Code', 'Site Code'] },
  { key: 'companyName', label: 'Company Name', required: false, aliases: ['Company Name', 'Organization Name', 'Organisation Name', 'Client Name', 'Company', 'Client', 'Unit Name', 'Unit', 'Site Name'] },
  { key: 'name', label: 'Employee Name', required: true, aliases: ['Employee Name', 'Emp Name', 'Emp. Name', 'Name', 'Employee', 'Worker Name', 'Full Name', 'Workman Name', 'Contractor Name', 'Staff Name', 'Name of Employee'] },
  { key: 'gender', label: 'Gender', required: false, aliases: ['Gender', 'Sex'] },
  { key: 'dob', label: 'Date of Birth (DOB)', required: false, aliases: ['DOB', 'Date of Birth', 'Birth Date', 'D.O.B', 'D.O.B.'] },
  { key: 'doj', label: 'Date of Joining (DOJ)', required: true, aliases: ['DOJ', 'Date of Joining', 'Joining Date', 'Date Joined', 'D.O.J', 'D.O.J.', 'Join Date'] },
  { key: 'fatherName', label: 'Father Name', required: false, aliases: ['Father Name', "Father's Name", 'Fathers Name', 'Father'] },
  { key: 'husbandName', label: 'Husband Name', required: false, aliases: ['Husband Name', "Husband's Name", 'Spouse Name'] },
  { key: 'designation', label: 'Designation', required: true, aliases: ['Designation', 'Designation (if any)', 'Desig', 'Desig.', 'Job Title', 'Position', 'Role', 'Trade', 'Category'] },
  { key: 'department', label: 'Department', required: true, aliases: ['Department', 'Area of Work', 'Work Area', 'Section', 'Dept', 'Dept.', 'Division'] },
  { key: 'location', label: 'Work Location', required: false, aliases: ['Location', 'Work Location', 'Site', 'Place', 'Work Site'] },
  { key: 'status', label: 'Employment Status', required: false, aliases: ['Employment Status', 'Status', 'Emp Status'] },
  { key: 'actualGrossSalary', label: 'Actual Gross Salary / Rate', required: false, aliases: ['Actual Gross Salary / Rate', 'Gross Salary', 'GrossSalary', 'Salary', 'Rate', 'Wages'] },
  { key: 'noticeGivenDate', label: 'Notice Given Date', required: false, aliases: ['Notice Given Date'] },
  { key: 'spotResignationDate', label: 'Spot Resignation Date', required: false, aliases: ['Spot Resignation Letter Date', 'Resignation Date'] },
  { key: 'relievingDate', label: 'Relieving Date', required: false, aliases: ['Relieving Date', 'Date of Leaving', 'DOL'] },
  { key: 'yearAndMonthCompleted', label: 'Year & Month Completed', required: false, aliases: ['Year And Month Completed', 'Tenure'] },
  { key: 'reasonForLeaving', label: 'Reason For Leaving', required: false, aliases: ['Reason For Leaving', 'Leaving Reason'] },
  { key: 'qualification', label: 'Qualification', required: false, aliases: ['Qualification', 'Education'] },
  { key: 'mobile', label: 'Mobile Number', required: false, aliases: ['Mobile', 'Mobile No', 'Mobile Number', 'Phone', 'Contact Number', 'Mob No', 'Mob. No.', 'Phone No', 'Phone Number', 'Contact No', 'Emergency Contact'] },
  { key: 'email', label: 'Email', required: false, aliases: ['Email', 'Email Address', 'Email ID', 'Mail ID'] },
  { key: 'pan', label: 'PAN No', required: false, aliases: ['PAN', 'PAN No', 'Pan Number', 'PAN Number', 'PAN Card'] },
  { key: 'aadharCard', label: 'Aadhaar Number', required: false, aliases: ['Aadhaar', 'Aadhar', 'Adhar No', 'Aadhaar Number', 'AADHAR CARD', 'Aadhar Card', 'Aadhar No', 'Aadhaar No'] },
  { key: 'bloodGroup', label: 'Blood Group', required: false, aliases: ['Blood Group', 'BloodGroup'] },
  { key: 'bankAccountNo', label: 'Bank Account No', required: false, aliases: ['Bank Account No', 'Bank Ac no', 'Bank A/C No', 'Bank Acct No', 'Bank Account', 'Account Number', 'Account No', 'A/C No'] },
  { key: 'ifscCode', label: 'IFSC Code', required: false, aliases: ['IFSC Code', 'IFSC'] },
  { key: 'bankName', label: 'Bank Name', required: false, aliases: ['Bank Name', 'Bank'] },
  { key: 'esiNo', label: 'ESI No', required: false, aliases: ['ESI No', 'ESI .no', 'ESIC Number', 'ESI Number', 'ESIC No', 'ESI', 'ESIC'] },
  { key: 'uanNo', label: 'UAN No', required: false, aliases: ['UAN No', 'UAN', 'UAN Number'] },
  { key: 'pfNo', label: 'PF No', required: false, aliases: ['PF No', 'PF.No', 'PF .No', 'Provident Fund Number', 'PF Number', 'PF', 'EPF No'] },
  { key: 'presentAddress', label: 'Present Address', required: false, aliases: ['Address', 'Present Address', 'Residential Address', 'Current Address', 'Communication Address'] },
  { key: 'permanentAddress', label: 'Permanent Address', required: false, aliases: ['Permanent Address', 'Native Address'] },
  { key: 'reportingHead', label: 'Reporting Head', required: false, aliases: ['Reporting Head', 'Reporting Manager', 'Manager', 'Supervisor'] },
  { key: 'remarks', label: 'Remarks', required: false, aliases: ['Remarks', 'Remark', 'Notes', 'Comment'] },
];

export interface ColumnMappingEntry {
  excelColumnIndex: number;
  excelHeader: string;
  erpField: ErpImportFieldKey | '';
  confidence: 'high' | 'medium' | 'none';
  status: 'mapped' | 'needs_review' | 'unmapped';
  sampleValues: string[];
}

export interface RowImportWarning {
  rowNumber: number;
  employeeId?: string;
  employeeName?: string;
  column: string;
  actualValue?: string;
  message: string;
  type: 'company_mismatch' | 'general';
}

export interface RowImportError {
  rowNumber: number;
  employeeId?: string;
  employeeName?: string;
  column: string;
  actualValue?: string;
  message: string;
  suggestion?: string;
  rawRow?: Record<string, unknown>;
}
