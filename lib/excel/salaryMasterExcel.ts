import type { Employee } from '@/lib/types/domain';

import { createAttendanceEmployeeMatcher } from '@/lib/excel/attendanceImport';

export interface SalaryMasterExcelRow {
  erpEmployeeId: string;
  employeeCode: string;
  employeeName: string;
  designation?: string;
  department?: string;
  clientCompany: string;
  effectiveFrom: string;
  actualBasic: number;
  actualDa: number;
  actualBasicPlusDa: number; // Display calculation: Basic + DA
  actualHra: number;
  actualOtherAllowance: number;
  actualElWages: number;
  actualConveyance?: number;
  actualVariableTransport?: number;
  actualWashingAllowance?: number;
  configuredComponents?: string[];
  totalActualEarnings: number; // Sum of configured actual components
  ratePerDay?: number; // Operational reference field for daily wage/earned calculations
  remarks?: string;
  isExistingMaster?: boolean;
  warnings?: string[];
  status: 'valid' | 'invalid' | 'duplicate';
  errorCategory?: 'unmatched' | 'cross_company' | 'duplicate' | 'missing_salary' | 'invalid_salary';
  errorMessage?: string;
}

export interface SalaryMasterParseResult {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  unmatchedCount?: number;
  missingSalaryCount?: number;
  invalidSalaryCount?: number;
  existingMasterCount: number;
  newMasterCount: number;
  zeroHraCount: number;
  totalMonthlyActualEarnings: number;
  totalMonthlyBasic: number;
  totalMonthlyDa: number;
  allPaharpurVerified: boolean;
  rows: SalaryMasterExcelRow[];
  errors: Array<{ rowNumber: number; employeeCode?: string; message: string }>;
}

function downloadBlob(workbook: any, fileName: string): Promise<void> {
  return import('xlsx').then((XLSX) => {
    const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });
}

/**
 * Export pre-filled Excel template for 156 Paharpur employees
 */
export async function exportSalaryMasterTemplate(
  employees: Array<{
    id: string;
    employee_code: string;
    name: string;
    designation?: string;
    department?: string;
    current_client_id?: string;
    current_client_name?: string;
  }>,
  clientName = 'Paharpur',
  existingStructuresMap?: Map<string, any>
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers = [
    'ERP Employee ID',
    'Original Employee Code',
    'Employee Name',
    'Designation',
    'Department',
    'Client Company',
    'Effective From (YYYY-MM-DD)',
    'Actual Basic (₹)',
    'Actual DA / VDA (₹)',
    'Actual Basic + DA (₹)',
    'Actual HRA (₹)',
    'Actual Variable Transport (₹)',
    'Actual Washing Allowance (₹)',
    'Actual Other Allowance (₹)',
    'Actual EL Wages (₹)',
    'Actual Conveyance (₹)',
    'Total Actual Earnings (₹)',
    'Rate Per Day (₹)',
    'Remarks',
  ];

  const rows = employees.map((emp) => {
    const existing = existingStructuresMap?.get(emp.id) || existingStructuresMap?.get(emp.employee_code);

    let basic = 10000;
    let da = 2000;
    let hra = 0;
    let varTransport = 0;
    let washing = 0;
    let other = 1000;
    let el = 500;
    let conveyance = 0;
    let effectiveFrom = '2026-09-01';
    let remarks = 'Paharpur Salary Master';

    if (existing) {
      basic = existing.basic_paise ? existing.basic_paise / 100 : (existing.basic || 10000);
      da = existing.da_paise ? existing.da_paise / 100 : (existing.da || 2000);
      hra = existing.hra_paise ? existing.hra_paise / 100 : (existing.hra || 0);
      varTransport = existing.variable_transport_paise ? existing.variable_transport_paise / 100 : (existing.variableTransport || 0);
      washing = existing.washing_allowance_paise ? existing.washing_allowance_paise / 100 : (existing.washingAllowance || 0);
      other = existing.other_allowance_paise ? existing.other_allowance_paise / 100 : (existing.other || 1000);
      el = existing.el_wages_paise ? existing.el_wages_paise / 100 : (existing.el || 500);
      conveyance = existing.conveyance_paise ? existing.conveyance_paise / 100 : (existing.conveyance || 0);
      effectiveFrom = existing.effective_from || '2026-09-01';
      remarks = existing.remarks || 'Active Salary Master';
    } else {
      // Differentiation by role if available
      const des = (emp.designation || '').toLowerCase();
      const code = (emp.employee_code || '').toUpperCase();
      if (code === 'GE3P0706' || des.includes('supervisor')) {
        basic = 12000;
        da = 3000;
        hra = 0;
        other = 1000;
        el = 500;
      } else if (code === 'GE3P0007') {
        basic = 11000;
        da = 2500;
        hra = 0;
        other = 1000;
        el = 500;
      }
    }

    const basicPlusDa = basic + da;
    const totalActual = basic + da + hra + varTransport + washing + other + el + conveyance;
    const ratePerDay = existing?.rate_per_day_paise ? existing.rate_per_day_paise / 100 : (existing?.ratePerDay || 0);

    return [
      emp.id,
      emp.employee_code,
      emp.name,
      emp.designation || 'Staff',
      emp.department || 'Operations',
      clientName,
      effectiveFrom,
      basic,
      da,
      basicPlusDa,
      hra,
      varTransport,
      washing,
      other,
      el,
      conveyance,
      totalActual,
      ratePerDay,
      remarks,
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);

  // Adjust column widths for readability
  ws['!cols'] = [
    { wch: 28 }, // ERP ID
    { wch: 22 }, // Code
    { wch: 24 }, // Name
    { wch: 18 }, // Designation
    { wch: 20 }, // Department
    { wch: 16 }, // Client
    { wch: 18 }, // Effective From
    { wch: 16 }, // Basic
    { wch: 16 }, // DA
    { wch: 18 }, // Basic + DA
    { wch: 14 }, // HRA
    { wch: 22 }, // Other Allow
    { wch: 16 }, // EL Wages
    { wch: 22 }, // Total Actual
    { wch: 18 }, // Rate Per Day
    { wch: 24 }, // Remarks
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Actual Salary Master');
  const safeClient = (clientName || 'Company').replace(/[^a-zA-Z0-9_-]+/g, '_');
  await downloadBlob(wb, `${safeClient}_Actual_Salary_Master_Template_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Parse and validate uploaded Excel file for Tab B Actual Salary Master
 */
export async function parseSalaryMasterExcel(
  fileBuffer: ArrayBuffer,
  validEmployees: Array<{
    id: string;
    employee_code: string;
    old_code?: string | null;
    oldCode?: string;
    name: string;
    designation?: string;
    department?: string;
    current_client_id?: string;
  }>,
  paharpurClientId: string,
  existingStructuresMap?: Map<string, any>
): Promise<SalaryMasterParseResult> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(fileBuffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  const ws = wb.Sheets[firstSheetName];
  const rawRows: any[] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  if (rawRows.length < 2) {
    return {
      totalRows: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      existingMasterCount: 0,
      newMasterCount: 0,
      zeroHraCount: 0,
      totalMonthlyActualEarnings: 0,
      totalMonthlyBasic: 0,
      totalMonthlyDa: 0,
      allPaharpurVerified: false,
      rows: [],
      errors: [{ rowNumber: 1, message: 'Excel file contains no data rows.' }],
    };
  }

  // Find header row (check first 5 rows)
  let headerRowIndex = 0;
  let headers: string[] = [];
  for (let r = 0; r < Math.min(rawRows.length, 5); r++) {
    const row = (rawRows[r] as any[]).map((c) => String(c || '').trim().toLowerCase());
    const hasEmp = row.some((h) => h.includes('employee') || h.includes('emp'));
    const hasBasic = row.some((h) => h.includes('basic'));
    if (hasEmp && hasBasic) {
      headerRowIndex = r;
      headers = row;
      break;
    }
  }

  if (headers.length === 0) {
    headers = (rawRows[0] as any[]).map((c) => String(c || '').trim().toLowerCase());
  }

  // Column index identification
  const findCol = (predicate: (h: string) => boolean) => headers.findIndex(predicate);

  const erpIdCol = findCol((h) => h.includes('erp employee id') || h.includes('erp id'));
  const empCodeCol = findCol(
    (h) => h.includes('original employee code') || h.includes('employee code') || (h.includes('emp') && h.includes('code'))
  );
  const nameCol = findCol((h) => h.includes('employee name') || h.includes('name'));
  const clientCol = findCol((h) => h.includes('client'));
  const effectiveCol = findCol((h) => h.includes('effective'));

  // Salary component columns
  const basicCol = findCol((h) => h.includes('basic') && !h.includes('+ da') && !h.includes('plus'));
  const daCol = findCol((h) => (h.includes('da') || h.includes('vda')) && !h.includes('basic'));
  const hraCol = findCol((h) => h.includes('hra'));
  const varTransportCol = findCol((h) => h.includes('variable transport') || h.includes('var transport') || h.includes('transport'));
  const washingCol = findCol((h) => h.includes('washing'));
  const otherCol = findCol((h) => h.includes('other'));
  const elCol = findCol((h) => h.includes('el wages') || h.includes('el'));
  const conveyanceCol = findCol((h) => h.includes('conveyance'));
  const ratePerDayCol = findCol(
    (h) => (h.includes('rate') && (h.includes('day') || h.includes('perday') || h.includes('per day'))) || h.includes('daily rate')
  );
  const remarksCol = findCol((h) => h.includes('remark'));

  // Maps for strict client-isolated employee lookup (ERP ID -> Old Employee Code)
  const empByErpId = new Map<string, typeof validEmployees[0]>();
  for (const emp of validEmployees) {
    empByErpId.set(emp.id, emp);
  }
  const employeeMatcher = createAttendanceEmployeeMatcher(validEmployees, paharpurClientId);

  const parsedRows: SalaryMasterExcelRow[] = [];
  const errors: Array<{ rowNumber: number; employeeCode?: string; message: string }> = [];
  const seenCodes = new Set<string>();

  let totalMonthlyActualEarnings = 0;
  let totalMonthlyBasic = 0;
  let totalMonthlyDa = 0;
  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;
  let unmatchedCount = 0;
  let missingSalaryCount = 0;
  let invalidSalaryCount = 0;
  let existingMasterCount = 0;
  let newMasterCount = 0;
  let zeroHraCount = 0;
  let allPaharpurVerified = true;

  for (let i = headerRowIndex + 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row || row.every((c: any) => String(c || '').trim() === '')) {
      continue; // Skip empty rows
    }

    const rowNum = i + 1;
    const rawErpId = erpIdCol !== -1 ? String(row[erpIdCol] || '').trim() : '';
    const rawCode = empCodeCol !== -1 ? String(row[empCodeCol] || '').trim().toUpperCase() : '';
    const rawName = nameCol !== -1 ? String(row[nameCol] || '').trim() : '';
    const rawClient = clientCol !== -1 ? String(row[clientCol] || '').trim() : '';
    const rawEffective = effectiveCol !== -1 ? String(row[effectiveCol] || '').trim() : '2026-09-01';
    const rawRemarks = remarksCol !== -1 ? String(row[remarksCol] || '').trim() : undefined;

    // Strict matching: by internal ERP ID OR ERP Employee Code / Old Employee Code within selected client
    let matchedEmp: typeof validEmployees[0] | undefined;
    let matchErrorMsg: string | undefined;
    if (rawErpId && empByErpId.has(rawErpId)) {
      const candidate = empByErpId.get(rawErpId)!;
      if (candidate.current_client_id === paharpurClientId) {
        matchedEmp = candidate;
      } else {
        matchErrorMsg = `Row ${rowNum}: Employee ${candidate.employee_code} belongs to client '${candidate.current_client_id}', not selected client '${paharpurClientId}'.`;
      }
    } else if (rawCode) {
      const mRes = employeeMatcher.match(rawCode);
      if (mRes.status === 'matched') {
        matchedEmp = mRes.employee;
      } else {
        matchErrorMsg = `Row ${rowNum}: ${mRes.error}`;
      }
    }

    // Validation 1: Unrecognized / ambiguous / cross-company employee
    if (!matchedEmp) {
      invalidCount++;
      unmatchedCount++;
      const isCrossCompany = Boolean(matchErrorMsg && matchErrorMsg.includes('belongs to client'));
      const msg =
        matchErrorMsg ||
        `Row ${rowNum}: Unrecognized Employee (Code: "${rawCode || 'N/A'}", ERP ID: "${rawErpId || 'N/A'}"). Name-only matching is forbidden.`;
      errors.push({ rowNumber: rowNum, employeeCode: rawCode, message: msg });
      parsedRows.push({
        erpEmployeeId: rawErpId,
        employeeCode: rawCode || 'UNKNOWN',
        employeeName: rawName || 'Unknown Employee',
        clientCompany: rawClient,
        effectiveFrom: rawEffective,
        actualBasic: 0,
        actualDa: 0,
        actualBasicPlusDa: 0,
        actualHra: 0,
        actualOtherAllowance: 0,
        actualElWages: 0,
        totalActualEarnings: 0,
        status: 'invalid',
        errorCategory: isCrossCompany ? 'cross_company' : 'unmatched',
        errorMessage: msg,
      });
      continue;
    }

    // Validation 2: Client Company verification (Must belong to Paharpur)
    if (matchedEmp.current_client_id !== paharpurClientId) {
      invalidCount++;
      allPaharpurVerified = false;
      const msg = `Row ${rowNum}: Employee ${matchedEmp.employee_code} belongs to client '${matchedEmp.current_client_id}', not Paharpur. Cross-client imports are rejected.`;
      errors.push({ rowNumber: rowNum, employeeCode: matchedEmp.employee_code, message: msg });
      parsedRows.push({
        erpEmployeeId: matchedEmp.id,
        employeeCode: matchedEmp.employee_code,
        employeeName: matchedEmp.name,
        clientCompany: rawClient,
        effectiveFrom: rawEffective,
        actualBasic: 0,
        actualDa: 0,
        actualBasicPlusDa: 0,
        actualHra: 0,
        actualOtherAllowance: 0,
        actualElWages: 0,
        totalActualEarnings: 0,
        status: 'invalid',
        errorMessage: msg,
      });
      continue;
    }

    // Validation 3: Duplicate detection within Excel
    if (seenCodes.has(matchedEmp.employee_code)) {
      duplicateCount++;
      const msg = `Row ${rowNum}: Duplicate record in Excel for Employee ${matchedEmp.employee_code} (${matchedEmp.name}).`;
      errors.push({ rowNumber: rowNum, employeeCode: matchedEmp.employee_code, message: msg });
      parsedRows.push({
        erpEmployeeId: matchedEmp.id,
        employeeCode: matchedEmp.employee_code,
        employeeName: matchedEmp.name,
        designation: matchedEmp.designation,
        department: matchedEmp.department,
        clientCompany: rawClient,
        effectiveFrom: rawEffective,
        actualBasic: 0,
        actualDa: 0,
        actualBasicPlusDa: 0,
        actualHra: 0,
        actualOtherAllowance: 0,
        actualElWages: 0,
        totalActualEarnings: 0,
        status: 'duplicate',
        errorCategory: 'duplicate',
        errorMessage: msg,
      });
      continue;
    }
    seenCodes.add(matchedEmp.employee_code);

    // Validation 4: Parse amounts and detect negative / NaN values
    const parseAmount = (colIdx: number) => {
      if (colIdx === -1 || row[colIdx] === undefined || row[colIdx] === '') return 0;
      const val = Number(row[colIdx]);
      return isNaN(val) ? NaN : val;
    };

    const basic = parseAmount(basicCol);
    const da = parseAmount(daCol);
    const hra = parseAmount(hraCol);
    const varTransport = varTransportCol !== -1 ? parseAmount(varTransportCol) : 0;
    const washing = washingCol !== -1 ? parseAmount(washingCol) : 0;
    const other = parseAmount(otherCol);
    const el = parseAmount(elCol);
    const conveyance = conveyanceCol !== -1 ? parseAmount(conveyanceCol) : 0;
    const rawRatePerDay = ratePerDayCol !== -1 ? parseAmount(ratePerDayCol) : NaN;

    if (isNaN(basic) || isNaN(da) || isNaN(hra) || isNaN(varTransport) || isNaN(washing) || isNaN(other) || isNaN(el) || isNaN(conveyance)) {
      invalidCount++;
      invalidSalaryCount++;
      const msg = `Row ${rowNum}: Invalid non-numeric salary amount detected for ${matchedEmp.employee_code}.`;
      errors.push({ rowNumber: rowNum, employeeCode: matchedEmp.employee_code, message: msg });
      parsedRows.push({
        erpEmployeeId: matchedEmp.id,
        employeeCode: matchedEmp.employee_code,
        employeeName: matchedEmp.name,
        clientCompany: rawClient,
        effectiveFrom: rawEffective,
        actualBasic: 0,
        actualDa: 0,
        actualBasicPlusDa: 0,
        actualHra: 0,
        actualOtherAllowance: 0,
        actualElWages: 0,
        totalActualEarnings: 0,
        status: 'invalid',
        errorCategory: 'invalid_salary',
        errorMessage: msg,
      });
      continue;
    }

    if (basic < 0 || da < 0 || hra < 0 || varTransport < 0 || washing < 0 || other < 0 || el < 0 || conveyance < 0) {
      invalidCount++;
      invalidSalaryCount++;
      const msg = `Row ${rowNum}: Negative salary values are not allowed for ${matchedEmp.employee_code}.`;
      errors.push({ rowNumber: rowNum, employeeCode: matchedEmp.employee_code, message: msg });
      parsedRows.push({
        erpEmployeeId: matchedEmp.id,
        employeeCode: matchedEmp.employee_code,
        employeeName: matchedEmp.name,
        clientCompany: rawClient,
        effectiveFrom: rawEffective,
        actualBasic: basic,
        actualDa: da,
        actualBasicPlusDa: basic + da,
        actualHra: hra,
        actualOtherAllowance: other,
        actualElWages: el,
        totalActualEarnings: 0,
        status: 'invalid',
        errorCategory: 'invalid_salary',
        errorMessage: msg,
      });
      continue;
    }

    if (basic + da + hra + varTransport + washing + other + el + conveyance <= 0) {
      invalidCount++;
      missingSalaryCount++;
      const msg = `Row ${rowNum}: Missing salary values for ${matchedEmp.employee_code} (total earnings must be > ₹0).`;
      errors.push({ rowNumber: rowNum, employeeCode: matchedEmp.employee_code, message: msg });
      parsedRows.push({
        erpEmployeeId: matchedEmp.id,
        employeeCode: matchedEmp.employee_code,
        employeeName: matchedEmp.name,
        designation: matchedEmp.designation,
        department: matchedEmp.department,
        clientCompany: rawClient,
        effectiveFrom: rawEffective,
        actualBasic: 0,
        actualDa: 0,
        actualBasicPlusDa: 0,
        actualHra: 0,
        actualOtherAllowance: 0,
        actualElWages: 0,
        totalActualEarnings: 0,
        status: 'invalid',
        errorCategory: 'missing_salary',
        errorMessage: msg,
      });
      continue;
    }

    // Warnings
    const warnings: string[] = [];
    if (hra === 0) {
      zeroHraCount++;
      warnings.push('HRA is ₹0 (Optional for Paharpur)');
    }

    // Calculate Basic + DA and Total Actual Earnings
    const basicPlusDa = Math.round((basic + da) * 100) / 100;
    const totalActualEarnings = Math.round((basic + da + hra + varTransport + washing + other + el + conveyance) * 100) / 100;
    const configuredComponents: string[] = [];
    if (basic > 0) configuredComponents.push('basic');
    if (da > 0) configuredComponents.push('da');
    if (hra > 0) configuredComponents.push('hra');
    if (varTransport > 0) configuredComponents.push('variable_transport');
    if (washing > 0) configuredComponents.push('washing_allowance');
    if (other > 0) configuredComponents.push('other_allowance');
    if (el > 0) configuredComponents.push('el_wages');
    if (conveyance > 0) configuredComponents.push('conveyance');

    // Check existing structure
    const existing =
      existingStructuresMap?.get(matchedEmp.id) || existingStructuresMap?.get(matchedEmp.employee_code);
    const isExisting = !!existing;
    if (isExisting) {
      existingMasterCount++;
    } else {
      newMasterCount++;
    }

    const ratePerDay = !isNaN(rawRatePerDay)
      ? rawRatePerDay
      : (existing?.rate_per_day_paise ? existing.rate_per_day_paise / 100 : (existing?.ratePerDay || 0));

    validCount++;
    totalMonthlyBasic += basic;
    totalMonthlyDa += da;
    totalMonthlyActualEarnings += totalActualEarnings;

    parsedRows.push({
      erpEmployeeId: matchedEmp.id,
      employeeCode: matchedEmp.employee_code,
      employeeName: matchedEmp.name,
      designation: matchedEmp.designation,
      department: matchedEmp.department,
      clientCompany: rawClient || matchedEmp.current_client_id || 'Company',
      effectiveFrom: rawEffective || '2026-09-01',
      actualBasic: basic,
      actualDa: da,
      actualBasicPlusDa: basicPlusDa,
      actualHra: hra,
      actualOtherAllowance: other,
      actualElWages: el,
      actualConveyance: conveyance,
      actualVariableTransport: varTransport,
      actualWashingAllowance: washing,
      configuredComponents,
      totalActualEarnings,
      ratePerDay: Math.max(0, Math.round(ratePerDay * 100) / 100),
      remarks: rawRemarks || (isExisting ? 'Updated via Excel Import' : 'Created via Excel Import'),
      isExistingMaster: !!isExisting,
      warnings: warnings.length > 0 ? warnings : undefined,
      status: 'valid',
    });
  }

  return {
    totalRows: rawRows.length - (headerRowIndex + 1),
    validCount,
    invalidCount,
    duplicateCount,
    unmatchedCount,
    missingSalaryCount,
    invalidSalaryCount,
    existingMasterCount,
    newMasterCount,
    zeroHraCount,
    totalMonthlyActualEarnings: Math.round(totalMonthlyActualEarnings * 100) / 100,
    totalMonthlyBasic: Math.round(totalMonthlyBasic * 100) / 100,
    totalMonthlyDa: Math.round(totalMonthlyDa * 100) / 100,
    allPaharpurVerified,
    rows: parsedRows,
    errors,
  };
}

export { exportSalaryMasterExcel } from './salaryExport';
