import type {
  ClientRef,
  ColumnMappingEntry,
  DuplicateConflictRow,
  ErpImportFieldKey,
  ParsedImportRow,
  RowImportError,
  RowImportWarning,
} from '@/lib/validations/import';
import {
  CLIENT_MASTER_COLUMNS,
  ERP_IMPORT_FIELDS,
  STANDARD_EMPLOYEE_TEMPLATE_COLUMNS,
  importRowSchema,
  normalizeHeaderKey,
  resolveClientCompany,
} from '@/lib/validations/import';
import {
  deriveClientPrefix,
  extractSequenceForPrefix,
  formatErpEmployeeId,
} from '@/lib/employees/idGenerator';

export { CLIENT_MASTER_COLUMNS, STANDARD_EMPLOYEE_TEMPLATE_COLUMNS, ERP_IMPORT_FIELDS };

export const EMPLOYEE_IMPORT_COLUMNS = STANDARD_EMPLOYEE_TEMPLATE_COLUMNS;

/** Known normalized header aliases built dynamically from ERP_IMPORT_FIELDS */
const RECOGNIZED_HEADER_ALIASES = new Set<string>(
  ERP_IMPORT_FIELDS.flatMap((f) => [normalizeHeaderKey(f.label), ...f.aliases.map((a) => normalizeHeaderKey(a))])
);

/**
 * Automatically detect ERP field mappings for each Excel column with confidence scoring and sample values.
 */
export function detectColumnMappings(
  colIndices: Array<{ index: number; header: string }>,
  dataRows2D: unknown[][]
): ColumnMappingEntry[] {
  const claimedFields = new Set<ErpImportFieldKey>();

  const candidates = colIndices.map(({ index, header }) => {
    const normH = normalizeHeaderKey(header);
    const samples: string[] = [];
    for (let r = 0; r < dataRows2D.length && samples.length < 3; r++) {
      const val = dataRows2D[r]?.[index];
      const s = val !== null && val !== undefined ? String(val).replace(/\s+/g, ' ').trim() : '';
      if (s && !samples.includes(s)) samples.push(s);
    }

    if (!normH) {
      return { index, header, erpField: '' as ErpImportFieldKey | '', confidence: 'none' as const, score: 0, samples };
    }

    // 1. Exact alias match (High confidence)
    for (const f of ERP_IMPORT_FIELDS) {
      const aliasNorms = [normalizeHeaderKey(f.label), ...f.aliases.map((a) => normalizeHeaderKey(a))];
      if (aliasNorms.includes(normH)) {
        return { index, header, erpField: f.key, confidence: 'high' as const, score: 1.0, samples };
      }
    }

    // 2. Unambiguous partial/token match (Medium confidence)
    const partialMatches: ErpImportFieldKey[] = [];
    for (const f of ERP_IMPORT_FIELDS) {
      const aliasNorms = f.aliases.map((a) => normalizeHeaderKey(a)).filter((a) => a.length >= 4);
      if (aliasNorms.some((a) => normH.includes(a) || a.includes(normH))) {
        partialMatches.push(f.key);
      }
    }

    if (partialMatches.length === 1) {
      return { index, header, erpField: partialMatches[0], confidence: 'medium' as const, score: 0.7, samples };
    }

    return { index, header, erpField: '' as ErpImportFieldKey | '', confidence: 'none' as const, score: 0, samples };
  });

  // Assign highest-confidence match first so two columns never silently map to the same ERP field
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const resolvedByIndex = new Map<number, ColumnMappingEntry>();

  for (const c of sorted) {
    let assignedField = c.erpField;
    let confidence = c.confidence;
    if (assignedField) {
      if (claimedFields.has(assignedField)) {
        assignedField = '';
        confidence = 'none';
      } else {
        claimedFields.add(assignedField);
      }
    }
    const status: ColumnMappingEntry['status'] =
      confidence === 'high' ? 'mapped' : confidence === 'medium' ? 'needs_review' : 'unmapped';

    resolvedByIndex.set(c.index, {
      excelColumnIndex: c.index,
      excelHeader: c.header,
      erpField: assignedField,
      confidence,
      status,
      sampleValues: c.samples,
    });
  }

  return colIndices.map(({ index }) => resolvedByIndex.get(index)!);
}

/**
 * Generate a downloadable standardized Excel template Blob matching the importer schema.
 */
export async function generateEmployeeTemplate(options?: {
  clientCode?: string;
  companyName?: string;
}): Promise<Blob> {
  const XLSX = await import('xlsx');

  const sampleClientCode = options?.clientCode || 'CC-001';
  const sampleCompanyName = options?.companyName || 'Sample Client Company';

  const sampleRow = [
    1,                                // Sl No
    'GE-EMP-0001',                    // ERP Employee ID
    'OLD-101',                        // Old Employee Code
    sampleClientCode,                 // Client Code
    sampleCompanyName,                // Company Name
    'M. Rajesh Kumar',                // Employee Name
    'Male',                           // Gender
    '1992-05-14',                     // Date of Birth
    '2025-01-05',                     // Date of Joining
    'Madhavan K',                     // Father Name
    '',                               // Husband Name
    'Facility Supervisor',            // Designation
    'Operations',                     // Department
    'Chennai Guindy',                 // Location
    'Active',                         // Employment Status
    '25000',                          // Actual Gross Salary / Rate
    '',                               // Notice Given Date
    '',                               // Spot Resignation Letter Date
    '',                               // Relieving Date
    '1 Year 3 Months',                // Year And Month Completed
    '',                               // Reason For Leaving
    'Diploma in Electrical',          // Qualification
    '9840123456',                     // Mobile Number
    'rajesh.kumar@example.com',       // Email
    'ABCDE1234F',                     // PAN No
    '987654321012',                   // AADHAR CARD
    'O+',                             // Blood Group
    '918273645012',                   // Bank Account No
    'HDFC0001234',                    // IFSC Code
    'HDFC Bank',                      // Bank Name
    '31009876540001001',              // ESI No
    '100987654321',                   // UAN No
    'TN/MAS/1009876/0001',            // PF No
    '12, South Usman Rd, T. Nagar, Chennai 600017', // Present Address
    '45, Native Street, Madurai 625001',            // Permanent Address
    'K. Sundaram (Operations Manager)',             // Reporting Head
    'Initial master data migration',                // Remarks
  ];

  const ws = XLSX.utils.aoa_to_sheet([
    [...STANDARD_EMPLOYEE_TEMPLATE_COLUMNS],
    sampleRow,
  ]);

  ws['!cols'] = STANDARD_EMPLOYEE_TEMPLATE_COLUMNS.map((h) => ({
    wch: Math.max(h.length + 4, 18),
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Employee Master');

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function getSuggestionForColumn(column: string): string {
  switch (column) {
    case 'Employee Name':
      return 'Enter full employee name (minimum 2 characters).';
    case 'Date of Joining':
      return 'Enter a valid date (e.g. 2025-01-05, 05-01-2025, or 05-Jan-2025).';
    case 'Date of Birth':
      return 'Enter a valid date (YYYY-MM-DD or DD-MM-YYYY), or leave blank.';
    case 'Designation':
      return 'Enter the employee job designation (e.g. Technician, Supervisor).';
    case 'Department':
      return 'Enter the employee department / area of work (e.g. Operations, Maintenance).';
    case 'Mobile Number':
      return 'Enter a 10-digit Indian mobile number starting with 6–9 (e.g. 9840123456).';
    case 'Gender':
      return 'Use Male, Female, Other (or M/F/O), or leave blank.';
    case 'Email':
      return 'Enter a valid email address or leave blank.';
    case 'PAN No':
      return 'Enter a valid 10-character PAN (e.g. ABCDE1234F) or leave blank.';
    case 'AADHAR CARD':
      return 'Enter a 12-digit Aadhaar number or leave blank.';
    case 'IFSC Code':
      return 'Enter an 11-character IFSC code (e.g. HDFC0001234) or leave blank.';
    case 'UAN No':
      return 'Enter a 12-digit UAN number or leave blank.';
    case 'ESI No':
      return 'Enter a 10- or 17-digit ESI number or leave blank.';
    default:
      return 'Check the field format and correct the value.';
  }
}

function isRowBlank(cells: unknown[]): boolean {
  return cells.every((c) => c === null || c === undefined || String(c).trim() === '');
}

function isSummaryOrTotalRow(rowObj: Record<string, unknown>): boolean {
  const firstVals = Object.values(rowObj)
    .slice(0, 6)
    .map((v) => String(v ?? '').trim().toLowerCase());
  return firstVals.some((v) => v === 'total' || v === 'grand total' || v === 'subtotal');
}

function detectBestSheetAndHeaderRow(XLSX: any, wb: any): {
  sheetName: string;
  rows2D: unknown[][];
  headerRowIndex: number;
  headers: string[];
} {
  let best = {
    sheetName: wb.SheetNames[0] || '',
    rows2D: [] as unknown[][],
    headerRowIndex: 0,
    headers: [] as string[],
    score: -1,
  };

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rows2D: unknown[][] = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      raw: true,
    });

    const scanLimit = Math.min(rows2D.length, 20);
    for (let r = 0; r < scanLimit; r++) {
      const row = rows2D[r] || [];
      let score = 0;
      const seenKeys = new Set<string>();
      for (const cell of row) {
        const norm = normalizeHeaderKey(String(cell ?? ''));
        if (norm && RECOGNIZED_HEADER_ALIASES.has(norm) && !seenKeys.has(norm)) {
          seenKeys.add(norm);
          score++;
        }
      }
      if (score > best.score) {
        best = {
          sheetName,
          rows2D,
          headerRowIndex: r,
          headers: row.map((c) => String(c ?? '').replace(/\s+/g, ' ').trim()),
          score,
        };
      }
    }
  }

  return {
    sheetName: best.sheetName,
    rows2D: best.rows2D,
    headerRowIndex: best.headerRowIndex,
    headers: best.headers,
  };
}

export interface ExistingEmployeeIdentity {
  id?: string;
  employee_code: string;
  old_code?: string | null;
  name?: string;
  current_client_id?: string | null;
  current_client_name?: string | null;
}

export interface ParseEmployeeImportResult {
  valid: ParsedImportRow[];
  errors: RowImportError[];
  warnings: RowImportWarning[];
  duplicates: DuplicateConflictRow[];
  columnMappings: ColumnMappingEntry[];
  totalRows: number;
  detectedHeaderRow: number;
  detectedSheetName: string;
  detectedCompanyNames: string[];
  hasCompanyMismatch: boolean;
  mappedClients: Array<{ id: string; code: string; name: string; count: number }>;
}

/**
 * Universal Employee Excel Parser:
 * - Dynamic sheet & header-row detection
 * - Automatic column mapping with confidence scoring & manual override support
 * - Multi-client resolution & mismatch warning detection
 * - Date, mobile, and identifier normalization
 */
export async function parseEmployeeImportFile(
  fileOrBuffer: File | ArrayBuffer | Uint8Array,
  options?: {
    clients?: ClientRef[];
    defaultClientId?: string;
    existingEmployees?: ExistingEmployeeIdentity[];
    customColumnMapping?: Record<string, ErpImportFieldKey | ''>;
    confirmCompanyMismatch?: boolean;
  }
): Promise<ParseEmployeeImportResult> {
  const XLSX = await import('xlsx');

  let arrayBuffer: ArrayBuffer;
  if (fileOrBuffer instanceof ArrayBuffer) {
    arrayBuffer = fileOrBuffer;
  } else if (ArrayBuffer.isView(fileOrBuffer)) {
    arrayBuffer = fileOrBuffer.buffer.slice(
      fileOrBuffer.byteOffset,
      fileOrBuffer.byteOffset + fileOrBuffer.byteLength
    ) as ArrayBuffer;
  } else {
    arrayBuffer = await fileOrBuffer.arrayBuffer();
  }

  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: false });
  const { sheetName, rows2D, headerRowIndex, headers } = detectBestSheetAndHeaderRow(XLSX, wb);

  if (rows2D.length === 0 || headers.length === 0) {
    return {
      valid: [],
      errors: [
        {
          rowNumber: 1,
          column: 'Worksheet',
          actualValue: '',
          message: 'The uploaded file appears to be empty or has no recognizable column headers.',
          suggestion: 'Download the standard Employee Import Template and populate employee rows.',
        },
      ],
      warnings: [],
      duplicates: [],
      columnMappings: [],
      totalRows: 0,
      detectedHeaderRow: 1,
      detectedSheetName: sheetName,
      detectedCompanyNames: [],
      hasCompanyMismatch: false,
      mappedClients: [],
    };
  }

  const colIndices: Array<{ index: number; header: string }> = [];
  const usedHeaderNames = new Set<string>();
  for (let c = 0; c < headers.length; c++) {
    const h = headers[c];
    if (!h) continue;
    let uniqueH = h;
    let suffix = 2;
    while (usedHeaderNames.has(uniqueH)) {
      uniqueH = `${h} (${suffix++})`;
    }
    usedHeaderNames.add(uniqueH);
    colIndices.push({ index: c, header: uniqueH });
  }

  const dataSlice = rows2D.slice(headerRowIndex + 1).filter((r) => !isRowBlank(r));
  let columnMappings = detectColumnMappings(colIndices, dataSlice);

  // Apply manual column mapping overrides if administrator corrected any mapping
  if (options?.customColumnMapping) {
    columnMappings = columnMappings.map((m) => {
      if (Object.prototype.hasOwnProperty.call(options.customColumnMapping!, m.excelHeader)) {
        const overrideField = options.customColumnMapping![m.excelHeader];
        return {
          ...m,
          erpField: overrideField,
          confidence: overrideField ? 'high' : 'none',
          status: overrideField ? 'mapped' : 'unmapped',
        };
      }
      return m;
    });
  }

  const headerToErpField = new Map<string, ErpImportFieldKey>();
  for (const m of columnMappings) {
    if (m.erpField) headerToErpField.set(m.excelHeader, m.erpField);
  }

  const clients = options?.clients || [];
  const selectedTargetClient =
    options?.defaultClientId && options.defaultClientId !== 'all'
      ? clients.find((c) => c.id === options.defaultClientId)
      : undefined;

  const existingByClientOldCode = new Map<string, ExistingEmployeeIdentity>();
  const existingByErpCode = new Map<string, ExistingEmployeeIdentity>();
  const globalUsedErpCodes = new Set<string>();
  const clientMaxSeqMap = new Map<string, number>();

  for (const emp of options?.existingEmployees || []) {
    if (emp.employee_code) {
      const codeUpper = emp.employee_code.trim().toUpperCase();
      existingByErpCode.set(codeUpper, emp);
      globalUsedErpCodes.add(codeUpper);
    }
    if (emp.old_code && emp.current_client_id) {
      existingByClientOldCode.set(
        `${emp.current_client_id}::${emp.old_code.trim().toUpperCase()}`,
        emp
      );
    }
  }

  const getNextPreviewErpId = (client: { id: string; code: string; name: string; employeeIdPrefix?: string | null }) => {
    const prefix = deriveClientPrefix(client.name, client.employeeIdPrefix, client.code);
    let maxSeq = clientMaxSeqMap.get(client.id);
    if (maxSeq === undefined) {
      maxSeq = 0;
      for (const emp of options?.existingEmployees || []) {
        if (emp.employee_code) {
          const seq = extractSequenceForPrefix(emp.employee_code, prefix);
          if (seq > maxSeq) maxSeq = seq;
        }
      }
    }
    let nextSeq = maxSeq + 1;
    let candidate = formatErpEmployeeId(prefix, nextSeq);
    while (globalUsedErpCodes.has(candidate)) {
      nextSeq++;
      candidate = formatErpEmployeeId(prefix, nextSeq);
    }
    clientMaxSeqMap.set(client.id, nextSeq);
    globalUsedErpCodes.add(candidate);
    return candidate;
  };

  const valid: ParsedImportRow[] = [];
  const errors: RowImportError[] = [];
  const warnings: RowImportWarning[] = [];
  const duplicates: DuplicateConflictRow[] = [];
  const seenFileIds = new Set<string>();
  const detectedCompanySet = new Set<string>();
  const clientCounts = new Map<string, { id: string; code: string; name: string; count: number }>();
  let hasCompanyMismatch = false;
  let dataRowCount = 0;

  for (let r = headerRowIndex + 1; r < rows2D.length; r++) {
    const rawCells = rows2D[r] || [];
    if (isRowBlank(rawCells)) continue;

    const rowNum = r + 1;
    const rawRowObj: Record<string, unknown> = {};
    const mappedRowObj: Record<string, unknown> = {};

    for (const { index, header } of colIndices) {
      const cellVal = rawCells[index] ?? '';
      rawRowObj[header] = cellVal;
      const erpField = headerToErpField.get(header);
      if (erpField) {
        mappedRowObj[erpField] = cellVal;
      } else {
        mappedRowObj[header] = cellVal;
      }
    }

    if (isSummaryOrTotalRow(rawRowObj)) continue;
    dataRowCount++;

    const result = importRowSchema.safeParse(mappedRowObj);
    if (!result.success) {
      const fallbackName = String(mappedRowObj['name'] || rawRowObj['Employee Name'] || rawRowObj['Emp Name'] || rawRowObj['Name'] || '').trim();
      const fallbackId = String(mappedRowObj['employeeId'] || rawRowObj['Employee ID'] || rawRowObj['Emp.No'] || '').trim();

      for (const issue of result.error.issues) {
        const col = String(issue.path[0] ?? 'Field');
        const colToKey: Record<string, string> = {
          'Date of Joining': 'doj',
          'Date of Birth': 'dob',
          'Mobile Number': 'mobile',
          'Employee Name': 'name',
          'Gender': 'gender',
          'Email': 'email',
          'PAN No': 'pan',
          'AADHAR CARD': 'aadharCard',
          'IFSC Code': 'ifscCode',
          'UAN No': 'uanNo',
          'ESI No': 'esiNo',
          'Designation': 'designation',
          'Department': 'department',
        };
        const mappedKey = colToKey[col];
        const actualVal = mappedKey ? String(mappedRowObj[mappedKey] ?? '').trim() : '';

        errors.push({
          rowNumber: rowNum,
          employeeId: fallbackId || undefined,
          employeeName: fallbackName || undefined,
          column: col,
          actualValue: actualVal,
          message: issue.message,
          suggestion: getSuggestionForColumn(col),
          rawRow: rawRowObj,
        });
      }
      continue;
    }

    const parsedData = result.data;
    const empId = parsedData.employeeId;
    const externalCode = (empId || parsedData.oldCode || '').trim().toUpperCase();
    if (parsedData.companyName) detectedCompanySet.add(parsedData.companyName);
    if (parsedData.clientCode) detectedCompanySet.add(parsedData.clientCode);

    // 1. Multi-client company resolution & mismatch check
    let resolvedClient: ParsedImportRow['resolvedClient'];
    if (clients.length > 0) {
      const hasRowCompany = Boolean(parsedData.clientCode || parsedData.companyName);
      if (selectedTargetClient && hasRowCompany) {
        const rowCompanyMatchesTarget =
          (parsedData.clientCode && parsedData.clientCode.toUpperCase() === selectedTargetClient.code.toUpperCase()) ||
          (parsedData.companyName && parsedData.companyName.toLowerCase() === selectedTargetClient.name.toLowerCase());

        if (!rowCompanyMatchesTarget) {
          hasCompanyMismatch = true;
          const rowCompanyDisplay = parsedData.clientCode || parsedData.companyName;
          warnings.push({
            rowNumber: rowNum,
            employeeId: empId || undefined,
            employeeName: parsedData.name,
            column: parsedData.clientCode ? 'Client Code' : 'Company Name',
            actualValue: rowCompanyDisplay,
            type: 'company_mismatch',
            message: `Workbook specifies "${rowCompanyDisplay}", which differs from selected target client "${selectedTargetClient.name}" (${selectedTargetClient.code}).`,
          });

          resolvedClient = {
            id: selectedTargetClient.id,
            code: selectedTargetClient.code,
            name: selectedTargetClient.name,
            employeeIdPrefix: selectedTargetClient.employeeIdPrefix,
            source: 'selected_default',
          };
        }
      }

      if (!resolvedClient) {
        const clientRes = resolveClientCompany(
          {
            clientCode: parsedData.clientCode,
            companyName: parsedData.companyName,
          },
          clients,
          options?.defaultClientId
        );

        if (!clientRes.ok || !clientRes.client) {
          errors.push({
            rowNumber: rowNum,
            employeeId: empId || undefined,
            employeeName: parsedData.name,
            column: parsedData.clientCode ? 'Client Code' : 'Company Name',
            actualValue: parsedData.clientCode || parsedData.companyName || '',
            message: clientRes.error || 'Could not resolve valid active Client Company.',
            suggestion: clientRes.suggestion,
            rawRow: rawRowObj,
          });
          continue;
        }

        resolvedClient = {
          id: clientRes.client.id,
          code: clientRes.client.code,
          name: clientRes.client.name,
          employeeIdPrefix: clientRes.client.employeeIdPrefix,
          source: clientRes.source || 'company_name',
        };
      }
    } else if (!parsedData.clientCode && !parsedData.companyName && !options?.defaultClientId) {
      errors.push({
        rowNumber: rowNum,
        employeeId: empId || undefined,
        employeeName: parsedData.name,
        column: 'Client Company',
        actualValue: '',
        message: 'Target Client Company is required.',
        suggestion: 'Select a target client company or include Client Code / Company Name in the workbook.',
        rawRow: rawRowObj,
      });
      continue;
    }

    const targetClientId = resolvedClient?.id || options?.defaultClientId || 'default';

    // Generate client-specific preview ERP ID ONLY after all validations succeed.
    // Note: Excel Employee ID is treated strictly as an optional external/source ID (old_code);
    // blank or duplicate source IDs in Excel never prevent valid imports.
    const previewErpId = resolvedClient
      ? getNextPreviewErpId(resolvedClient)
      : undefined;

    if (resolvedClient) {
      const existingCount = clientCounts.get(resolvedClient.id);
      if (existingCount) {
        existingCount.count++;
      } else {
        clientCounts.set(resolvedClient.id, {
          id: resolvedClient.id,
          code: resolvedClient.code,
          name: resolvedClient.name,
          count: 1,
        });
      }
    }

    valid.push({
      rowNumber: rowNum,
      data: parsedData,
      externalEmployeeId: externalCode || undefined,
      previewErpId,
      resolvedClient,
      rawRow: rawRowObj,
    });
  }

  return {
    valid,
    errors,
    warnings,
    duplicates,
    columnMappings,
    totalRows: dataRowCount,
    detectedHeaderRow: headerRowIndex + 1,
    detectedSheetName: sheetName,
    detectedCompanyNames: Array.from(detectedCompanySet),
    hasCompanyMismatch,
    mappedClients: Array.from(clientCounts.values()),
  };
}

/**
 * Generate a downloadable Excel report containing all invalid rows,
 * their original column values, exact cell values, validation errors, and suggested corrections.
 */
export async function generateImportErrorsExcel(errors: RowImportError[]): Promise<Blob> {
  const XLSX = await import('xlsx');

  const reportRows = errors.map((e) => ({
    'Original Row #': e.rowNumber,
    'Employee ID': e.employeeId || '',
    'Employee Name': e.employeeName || '',
    'Column Name': e.column,
    'Actual Cell Value': e.actualValue ?? '',
    'Error Description': e.message,
    'Suggested Correction': e.suggestion || '',
    ...(e.rawRow || {}),
  }));

  const ws = XLSX.utils.json_to_sheet(reportRows);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 16 },
    { wch: 24 },
    { wch: 20 },
    { wch: 24 },
    { wch: 48 },
    { wch: 48 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Import Errors');

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * Export a list of employees to an Excel file with standardized headers including Client Code.
 */
export async function exportEmployeesToExcel(
  employees: Array<Record<string, any>>,
  filename = 'Employee_Master_Export.xlsx'
): Promise<void> {
  const XLSX = await import('xlsx');

  const rows = employees.map((e, index) => {
    const slNo = e.slNo || index + 1;
    const employeeId = e.employeeId || e.employeeCode || '';
    const clientCode = e.clientCode || '';
    const companyName = e.currentClientName || e.companyName || '';
    const location = e.location || e.workLocation || '';
    const pan = e.panNo || e.pan || '';
    const aadhar = e.aadharCard || '';
    const bankAccount = e.bankAccountNo || e.bank?.accountNumberLast4 || '';
    const ifsc = e.ifscCode || e.bank?.ifsc || '';
    const bankName = e.bankName || e.bank?.bankName || '';
    const esi = e.esiNo || e.esiNumber || '';
    const uan = e.uanNo || e.uan || '';
    const pf = e.pfNo || '';
    const presentAddr = e.presentAddress || e.address || '';
    const permanentAddr = e.permanentAddress || e.address || '';

    return {
      'Sl No': slNo,
      'ERP Employee ID': employeeId,
      'Old Employee Code': e.oldCode || '',
      'Client Code': clientCode,
      'Company Name': companyName,
      'Employee Name': e.name || '',
      Gender: e.gender ? (String(e.gender).charAt(0).toUpperCase() + String(e.gender).slice(1)) : '',
      'Date of Birth': e.dob || e.dateOfBirth || '',
      'Date of Joining': e.doj || e.dateOfJoining || '',
      'Father Name': e.fatherName || '',
      'Husband Name': e.husbandName || '',
      Designation: e.designation || '',
      Department: e.department || '',
      Location: location,
      'Employment Status': e.status ? (String(e.status).charAt(0).toUpperCase() + String(e.status).slice(1)) : 'Active',
      'Actual Gross Salary / Rate': e.actualGrossSalary || '',
      'Notice Given Date': e.noticeGivenDate || '',
      'Spot Resignation Letter Date': e.spotResignationDate || '',
      'Relieving Date': e.relievingDate || '',
      'Year And Month Completed': e.yearAndMonthCompleted || '',
      'Reason For Leaving': e.reasonForLeaving || '',
      Qualification: e.qualification || '',
      'Mobile Number': e.mobile || '',
      Email: e.email || '',
      'PAN No': pan,
      'AADHAR CARD': aadhar,
      'Blood Group': e.bloodGroup || '',
      'Bank Account No': bankAccount,
      'IFSC Code': ifsc,
      'Bank Name': bankName,
      'ESI No': esi,
      'UAN No': uan,
      'PF No': pf,
      'Present Address': presentAddr,
      'Permanent Address': permanentAddr,
      'Reporting Head': e.reportingHead || '',
      Remarks: e.remarks || '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows, { header: [...STANDARD_EMPLOYEE_TEMPLATE_COLUMNS] });
  ws['!cols'] = STANDARD_EMPLOYEE_TEMPLATE_COLUMNS.map(() => ({ wch: 22 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Employee Master');
  XLSX.writeFile(wb, filename);
}
