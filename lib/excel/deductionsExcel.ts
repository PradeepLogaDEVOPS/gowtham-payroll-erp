import * as XLSX from 'xlsx';

export const DEDUCTION_IMPORT_FIELDS = [
  { key: 'canteen', label: 'Canteen', dbCol: 'canteen_paise' },
  { key: 'uniform', label: 'Uniform', dbCol: 'uniform_paise' },
  { key: 'advance', label: 'Advance', dbCol: 'advance_paise' },
  { key: 'room', label: 'Room', dbCol: 'room_paise' },
  { key: 'lwf', label: 'Employee LWF', dbCol: 'lwf_paise' },
  { key: 'employerLwf', label: 'Employer LWF', dbCol: 'employer_lwf_paise' },
  { key: 'serviceCharge', label: 'Service Charge', dbCol: 'service_charge_paise' },
  { key: 'employerUniform', label: 'Employer Uniform', dbCol: 'empr_uniform_paise' },
] as const;

export type DeductionImportFieldKey = (typeof DEDUCTION_IMPORT_FIELDS)[number]['key'];

export interface DeductionsTemplateEmployeeRow {
  employeeCode: string;
  employeeName: string;
  canteen?: number | null;
  uniform?: number | null;
  advance?: number | null;
  room?: number | null;
  lwf?: number | null;
  employerLwf?: number | null;
  serviceCharge?: number | null;
  employerUniform?: number | null;
}

export interface ParsedDeductionExcelRow {
  rowNumber: number;
  employeeCode: string;
  excelEmployeeName: string;
  canteen: number | null;
  uniform: number | null;
  advance: number | null;
  room: number | null;
  lwf: number | null;
  employerLwf: number | null;
  serviceCharge: number | null;
  employerUniform: number | null;
  parseErrors: string[];
}

export function buildDeductionsTemplateWorkbook(params: {
  companyName: string;
  companyCode?: string;
  period: string;
  employees: DeductionsTemplateEmployeeRow[];
}): XLSX.WorkBook {
  const headers = [
    'Employee ID',
    'Employee Name',
    'Canteen',
    'Uniform',
    'Advance',
    'Room',
    'Employee LWF',
    'Employer LWF',
    'Service Charge',
    'Employer Uniform',
  ];

  const rows = params.employees.map((e) => [
    e.employeeCode,
    e.employeeName,
    e.canteen ?? '',
    e.uniform ?? '',
    e.advance ?? '',
    e.room ?? '',
    e.lwf ?? '',
    e.employerLwf ?? '',
    e.serviceCharge ?? '',
    e.employerUniform ?? '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 15 },
    { wch: 17 },
  ];

  const infoRows = [
    ['Gowtham Enterprises Payroll ERP — Bulk Deductions Import Template'],
    ['Company', params.companyCode ? `${params.companyCode} — ${params.companyName}` : params.companyName],
    ['Payroll Period', params.period],
    ['Generated At', new Date().toISOString()],
    [],
    ['IMPORTANT RULES:'],
    ['1. Employee ID is the mandatory unique matching key. Do not alter Employee IDs.'],
    ['2. Employee Name is informational only (name mismatches show a warning, not rejection).'],
    ['3. Blank cell = leave the existing ERP deduction value unchanged.'],
    ['4. Explicit 0 = update the deduction to ₹0.'],
    ['5. Positive number = update the deduction to the entered amount.'],
    ['6. Professional Tax (PT) is NOT included here; PT is calculated automatically by the active PT policy.'],
  ];
  const wsInfo = XLSX.utils.aoa_to_sheet(infoRows);
  wsInfo['!cols'] = [{ wch: 24 }, { wch: 70 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Deductions');
  XLSX.utils.book_append_sheet(wb, wsInfo, 'Instructions');
  return wb;
}

export function downloadDeductionsTemplate(params: {
  companyName: string;
  companyCode?: string;
  period: string;
  employees: DeductionsTemplateEmployeeRow[];
}): void {
  const wb = buildDeductionsTemplateWorkbook(params);
  const safeCode = (params.companyCode || params.companyName || 'company').replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `Deductions_Template_${safeCode}_${params.period}.xlsx`);
}

function parseCellAmount(raw: unknown, fieldLabel: string, errors: string[]): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const cleaned = trimmed.replace(/,/g, '');
    const num = Number(cleaned);
    if (!Number.isFinite(num) || isNaN(num)) {
      errors.push(`${fieldLabel}: invalid numeric value "${trimmed}"`);
      return null;
    }
    if (num < 0) {
      errors.push(`${fieldLabel}: negative amount (${num}) is not allowed`);
      return null;
    }
    return Math.round(num * 100) / 100;
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || isNaN(raw)) {
      errors.push(`${fieldLabel}: invalid number`);
      return null;
    }
    if (raw < 0) {
      errors.push(`${fieldLabel}: negative amount (${raw}) is not allowed`);
      return null;
    }
    return Math.round(raw * 100) / 100;
  }
  errors.push(`${fieldLabel}: unsupported cell value`);
  return null;
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseDeductionsWorkbookBuffer(buffer: ArrayBuffer | Uint8Array): ParsedDeductionExcelRow[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames.find((n) => n.toLowerCase() === 'deductions') || wb.SheetNames[0];
  if (!sheetName) return [];
  const ws = wb.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
  if (aoa.length < 2) return [];

  const headerRow = aoa[0].map((c) => normalizeHeader(String(c || '')));
  const findCol = (candidates: string[]) => headerRow.findIndex((h) => candidates.includes(h));

  const idxId = findCol(['employee id', 'emp id', 'erp id', 'employee code']);
  const idxName = findCol(['employee name', 'name', 'emp name']);
  const idxCanteen = findCol(['canteen']);
  const idxUniform = findCol(['uniform']);
  const idxAdvance = findCol(['advance']);
  const idxRoom = findCol(['room']);
  const idxLwf = findCol(['employee lwf', 'emp lwf', 'lwf']);
  const idxEmprLwf = findCol(['employer lwf', 'empr lwf']);
  const idxService = findCol(['service charge', 'service']);
  const idxEmprUniform = findCol(['employer uniform', 'empr uniform']);

  if (idxId === -1) {
    throw new Error('Missing required "Employee ID" column in Excel sheet.');
  }

  const parsed: ParsedDeductionExcelRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const row = aoa[i];
    if (!row || row.every((cell) => String(cell ?? '').trim() === '')) continue;

    const employeeCode = String(row[idxId] ?? '').trim();
    const excelEmployeeName = idxName >= 0 ? String(row[idxName] ?? '').trim() : '';
    const parseErrors: string[] = [];

    if (!employeeCode) {
      parseErrors.push('Employee ID is required');
    }

    const canteen = idxCanteen >= 0 ? parseCellAmount(row[idxCanteen], 'Canteen', parseErrors) : null;
    const uniform = idxUniform >= 0 ? parseCellAmount(row[idxUniform], 'Uniform', parseErrors) : null;
    const advance = idxAdvance >= 0 ? parseCellAmount(row[idxAdvance], 'Advance', parseErrors) : null;
    const room = idxRoom >= 0 ? parseCellAmount(row[idxRoom], 'Room', parseErrors) : null;
    const lwf = idxLwf >= 0 ? parseCellAmount(row[idxLwf], 'Employee LWF', parseErrors) : null;
    const employerLwf = idxEmprLwf >= 0 ? parseCellAmount(row[idxEmprLwf], 'Employer LWF', parseErrors) : null;
    const serviceCharge = idxService >= 0 ? parseCellAmount(row[idxService], 'Service Charge', parseErrors) : null;
    const employerUniform = idxEmprUniform >= 0 ? parseCellAmount(row[idxEmprUniform], 'Employer Uniform', parseErrors) : null;

    parsed.push({
      rowNumber: i + 1,
      employeeCode,
      excelEmployeeName,
      canteen,
      uniform,
      advance,
      room,
      lwf,
      employerLwf,
      serviceCharge,
      employerUniform,
      parseErrors,
    });
  }

  return parsed;
}

export function downloadDeductionsErrorReport(
  rejectedRows: Array<{
    rowNumber: number;
    employeeCode: string;
    excelEmployeeName: string;
    status: string;
    errors: string[];
  }>,
  period: string
): void {
  const headers = ['Row #', 'Employee ID', 'Employee Name', 'Status', 'Error Reason'];
  const data = rejectedRows.map((r) => [
    r.rowNumber,
    r.employeeCode,
    r.excelEmployeeName,
    r.status,
    r.errors.join('; '),
  ]);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
  ws['!cols'] = [{ wch: 10 }, { wch: 18 }, { wch: 28 }, { wch: 16 }, { wch: 60 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rejected Rows');
  XLSX.writeFile(wb, `Deductions_Import_Errors_${period}.xlsx`);
}
