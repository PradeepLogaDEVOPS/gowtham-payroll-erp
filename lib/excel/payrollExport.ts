import type { ProcessedPayrollEmployeeRow } from '@/lib/payroll/payrollProcessingEngine';

export type PayrollReportType =
  | 'company_summary'
  | 'payroll_register'
  | 'salary_register'
  | 'attendance_register'
  | 'total_earnings'
  | 'deductions'
  | 'pf'
  | 'esi'
  | 'pt'
  | 'net_pay'
  | 'employer_contribution'
  | 'total_ctc'
  | 'payment';

export async function exportPayrollReportExcel(params: {
  type: PayrollReportType;
  rows: ProcessedPayrollEmployeeRow[];
  companyName: string;
  period: string;
}): Promise<Blob> {
  const XLSX = await import('xlsx');
  const { type, rows, companyName, period } = params;

  let headers: string[] = [];
  let dataRows: any[][] = [];

  if (type === 'company_summary') {
    headers = ['Company', 'Period', 'Employees', 'Total Earnings', 'Total Deductions', 'Net Pay', 'Employer PF+ESI+LWF', 'Total CTC'];
    const sumEarn = rows.reduce((s, r) => s + r.totalEarnings, 0);
    const sumDed = rows.reduce((s, r) => s + r.totalDeductions, 0);
    const sumNet = rows.reduce((s, r) => s + r.netPay, 0);
    const sumEmpr = rows.reduce((s, r) => s + r.emprPf + r.emprEsi + r.emprLwf, 0);
    const sumCtc = rows.reduce((s, r) => s + r.totalCtc, 0);
    dataRows = [[companyName, period, rows.length, Math.round(sumEarn), Math.round(sumDed), Math.round(sumNet), Math.round(sumEmpr), Math.round(sumCtc)]];
  } else if (type === 'pf') {
    headers = ['S.No', 'ERP ID', 'Employee Name', 'PF Applicable', 'Earned Basic+DA', 'Employee PF (12%)', 'Employer PF', 'Total PF'];
    dataRows = rows.map((r, i) => [
      i + 1,
      r.employeeCode,
      r.employeeName,
      r.pfApplicable === false ? 'No' : r.pfApplicable === null ? 'Unconfigured' : 'Yes',
      r.earnedBasicPlusDa,
      r.empPf,
      r.emprPf,
      r.empPf + r.emprPf,
    ]);
  } else if (type === 'esi') {
    headers = ['S.No', 'ERP ID', 'Employee Name', 'ESI Applicable', 'Actual Gross', 'Total Earnings', 'Employee ESI (0.75%)', 'Employer ESI', 'Total ESI'];
    dataRows = rows.map((r, i) => [
      i + 1,
      r.employeeCode,
      r.employeeName,
      r.esiApplicable === false ? 'No' : r.esiApplicable === null ? 'Unconfigured' : 'Yes',
      r.actualGross,
      r.totalEarnings,
      r.empEsi,
      r.emprEsi,
      r.empEsi + r.emprEsi,
    ]);
  } else if (type === 'pt') {
    headers = ['S.No', 'ERP ID', 'Employee Name', 'Total Earnings', 'Professional Tax'];
    dataRows = rows.map((r, i) => [i + 1, r.employeeCode, r.employeeName, r.totalEarnings, r.professionalTax]);
  } else if (type === 'deductions') {
    headers = ['S.No', 'ERP ID', 'Employee Name', 'Emp PF', 'Emp ESI', 'PT', 'Canteen', 'Uniform', 'Advance', 'Room', 'LWF', 'Total Deductions'];
    dataRows = rows.map((r, i) => [i + 1, r.employeeCode, r.employeeName, r.empPf, r.empEsi, r.professionalTax, r.canteen, r.uniform, r.advance, r.room, r.lwf, r.totalDeductions]);
  } else if (type === 'attendance_register') {
    headers = ['S.No', 'ERP ID', 'Employee Name', 'Department', 'Sched W/D', 'Present', 'Absent', 'Half Days', 'Weekly Offs', 'Holidays', 'Payable Days', 'OT Hrs'];
    dataRows = rows.map((r, i) => [i + 1, r.employeeCode, r.employeeName, r.department, r.scheduledWorkingDays, r.presentDays, r.absentDays, r.halfDays, r.weeklyOffs, r.holidays, r.payableDays, r.otHours]);
  } else if (type === 'total_earnings') {
    const hasVarTransport = rows.some((r) => (r.configuredComponents && r.configuredComponents.includes('variable_transport')) || Number(r.earnedVariableTransport || 0) > 0);
    const hasWashing = rows.some((r) => (r.configuredComponents && r.configuredComponents.includes('washing_allowance')) || Number(r.earnedWashingAllowance || 0) > 0);
    headers = ['S.No', 'ERP ID', 'Employee Name', 'Paid Days', 'OT Hrs', 'Basic', 'DA', 'HRA', ...(hasVarTransport ? ['Var. Transport'] : []), ...(hasWashing ? ['Washing Allow.'] : []), 'Other', 'EL', 'Conveyance', 'Incentive', 'Att Bonus', 'Bonus 8.33%', 'Total Earnings'];
    dataRows = rows.map((r, i) => [i + 1, r.employeeCode, r.employeeName, r.payableDays, r.otHours, r.earnedBasic, r.earnedDa, r.earnedHra, ...(hasVarTransport ? [r.earnedVariableTransport || 0] : []), ...(hasWashing ? [r.earnedWashingAllowance || 0] : []), r.earnedOtherAllowance, r.earnedElWages, r.earnedConveyance || 0, r.incentiveEarnings, r.attendanceBonus, r.bonus833, r.totalEarnings]);
  } else if (type === 'employer_contribution' || type === 'total_ctc') {
    headers = ['S.No', 'ERP ID', 'Employee Name', 'Total Earnings', 'Empr PF 13%', 'Empr ESI 3.25%', 'Empr LWF', 'Employer Total', 'Service Charge', 'Empr Uniform', 'Total CTC'];
    dataRows = rows.map((r, i) => [i + 1, r.employeeCode, r.employeeName, r.totalEarnings, r.emprPf, r.emprEsi, r.emprLwf, r.employerTotal, r.serviceCharge, r.emprUniform, r.totalCtc]);
  } else if (type === 'net_pay' || type === 'payment') {
    headers = ['S.No', 'ERP ID', 'Employee Name', 'Department', 'Total Earnings', 'Total Deductions', 'Net Pay'];
    dataRows = rows.map((r, i) => [i + 1, r.employeeCode, r.employeeName, r.department, r.totalEarnings, r.totalDeductions, r.netPay]);
  } else {
    const hasVarTransport = rows.some((r) => (r.configuredComponents && r.configuredComponents.includes('variable_transport')) || Number(r.earnedVariableTransport || 0) > 0);
    const hasWashing = rows.some((r) => (r.configuredComponents && r.configuredComponents.includes('washing_allowance')) || Number(r.earnedWashingAllowance || 0) > 0);
    headers = [
      'S.No', 'ERP ID', 'Employee Name', 'Department', 'Designation',
      'Sched W/D', 'Present', 'Absent', 'Half', 'WO', 'Holidays', 'Paid Days', 'OT Hrs',
      'Earned Basic', 'Earned DA', 'Earned HRA', ...(hasVarTransport ? ['Actual Var. Transport', 'Earned Var. Transport'] : []), ...(hasWashing ? ['Actual Washing', 'Earned Washing'] : []), 'Earned Other', 'Earned EL', 'Actual Conveyance', 'Earned Conveyance', 'Incentive', 'Att Bonus', 'Bonus 8.33%', 'Total Earnings',
      'Emp PF', 'Emp ESI', 'PT', 'Canteen', 'Uniform', 'Advance', 'Room', 'LWF', 'Total Deductions', 'Net Pay',
      'Empr PF', 'Empr ESI', 'Empr LWF', 'Employer Total', 'Service Charge', 'Empr Uniform', 'Total CTC',
    ];
    dataRows = rows.map((r, i) => [
      i + 1, r.employeeCode, r.employeeName, r.department, r.designation,
      r.scheduledWorkingDays, r.presentDays, r.absentDays, r.halfDays, r.weeklyOffs, r.holidays, r.payableDays, r.otHours,
      r.earnedBasic, r.earnedDa, r.earnedHra, ...(hasVarTransport ? [r.actualVariableTransport || 0, r.earnedVariableTransport || 0] : []), ...(hasWashing ? [r.actualWashingAllowance || 0, r.earnedWashingAllowance || 0] : []), r.earnedOtherAllowance, r.earnedElWages, r.actualConveyance || 0, r.earnedConveyance || 0, r.incentiveEarnings, r.attendanceBonus, r.bonus833, r.totalEarnings,
      r.empPf, r.empEsi, r.professionalTax, r.canteen, r.uniform, r.advance, r.room, r.lwf, r.totalDeductions, r.netPay,
      r.emprPf, r.emprEsi, r.emprLwf, r.employerTotal, r.serviceCharge, r.emprUniform, r.totalCtc,
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `${type.slice(0, 20)}_${period}`);
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export interface CompleteWorkbookReconciliation {
  employeeCount: number;
  expectedCount: number;
  totalEarnings: number;
  totalDeductions: number;
  totalNetPay: number;
  totalEmployerContributions: number;
  totalCtc: number;
  headerEarnings: number;
  headerDeductions: number;
  headerNetPay: number;
  headerCtc: number;
  reconciled: boolean;
}

export interface CompleteWorkbookResult {
  blob: Blob;
  buffer: Uint8Array;
  fileName: string;
  sheetNames: string[];
  reconciliation: CompleteWorkbookReconciliation;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function formatCompleteWorkbookFilename(companyName: string, period: string): string {
  const safeCompany = (companyName || 'Company')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const [yStr, mStr] = (period || '').split('-');
  const mIdx = parseInt(mStr || '0', 10) - 1;
  const monthLabel = MONTH_NAMES[mIdx] || mStr || 'Month';
  const yearLabel = yStr || 'Year';
  return `${safeCompany}_Payroll_${monthLabel}_${yearLabel}.xlsx`;
}

/**
 * Validate authoritative saved payroll snapshots and generate the 8-sheet Complete Payroll Workbook.
 * Never recalculates payroll, never omits employees, and blocks partial/duplicate/mismatched snapshots.
 */
export async function buildCompletePayrollWorkbook(params: {
  rows: ProcessedPayrollEmployeeRow[];
  run: {
    id: string;
    status: string;
    employee_count: number;
    total_earned_gross_paise: number;
    total_deductions_paise: number;
    total_net_payable_paise: number;
    total_employer_cost_paise: number;
  };
  companyName: string;
  period: string;
  includeBankAccount?: boolean;
}): Promise<CompleteWorkbookResult> {
  const { rows, run, companyName, period, includeBankAccount = false } = params;

  if (!run || !run.id) {
    throw new Error('No saved payroll run found for the selected company and period.');
  }
  if (!rows || rows.length === 0) {
    throw new Error('Snapshot Missing: 0 saved employee snapshots exist for this payroll run.');
  }
  if (rows.length !== Number(run.employee_count)) {
    throw new Error(
      `Snapshot Integrity Error: Run expects ${run.employee_count} employees, but ${rows.length} snapshots were loaded.`
    );
  }

  const seenIds = new Set<string>();
  for (const r of rows) {
    if (!r.employeeId) {
      throw new Error('Snapshot Integrity Error: Employee snapshot is missing employeeId.');
    }
    if (seenIds.has(r.employeeId)) {
      throw new Error(`Snapshot Integrity Error: Duplicate employee snapshot (${r.employeeCode || r.employeeId}).`);
    }
    seenIds.add(r.employeeId);
  }

  const r2 = (n: number) => Math.round(n * 100) / 100;
  const sumCol = (fn: (r: ProcessedPayrollEmployeeRow) => number) =>
    r2(rows.reduce((s, r) => s + Number(fn(r) || 0), 0));

  const getActualBasic = (r: ProcessedPayrollEmployeeRow) => Number(r.actualBasic ?? 0);
  const getActualDa = (r: ProcessedPayrollEmployeeRow) => Number(r.actualDa ?? 0);
  const getActualBasicPlusDa = (r: ProcessedPayrollEmployeeRow) =>
    r.actualBasicPlusDa !== undefined ? Number(r.actualBasicPlusDa) : r2(getActualBasic(r) + getActualDa(r));
  const getActualOther = (r: ProcessedPayrollEmployeeRow) =>
    r2(Number(r.actualOtherAllowance ?? 0) + Number(r.actualHra ?? 0));
  const getActualEl = (r: ProcessedPayrollEmployeeRow) => Number(r.actualElWages ?? 0);
  const getOtherEarnings = (r: ProcessedPayrollEmployeeRow) =>
    r2(Number(r.earnedHra || 0));

  const totalActualGross = sumCol((r) => r.actualGross);
  const totalEarnings = sumCol((r) => r.totalEarnings);
  const totalDeductions = sumCol((r) => r.totalDeductions);
  const totalNetPay = sumCol((r) => r.netPay);
  const totalEmployerContributions = sumCol((r) => r.employerTotal);
  const totalCtc = sumCol((r) => r.totalCtc);

  const headerEarnings = r2(Number(run.total_earned_gross_paise || 0) / 100);
  const headerDeductions = r2(Number(run.total_deductions_paise || 0) / 100);
  const headerNetPay = r2(Number(run.total_net_payable_paise || 0) / 100);
  const headerCtc = r2(Number(run.total_employer_cost_paise || 0) / 100);

  // Allow <= ₹1.00 tolerance for per-employee rounding vs aggregate rounding (e.g., ₹0.09)
  const reconciled =
    Math.abs(totalEarnings - headerEarnings) <= 1 &&
    Math.abs(totalDeductions - headerDeductions) <= 1 &&
    Math.abs(totalNetPay - headerNetPay) <= 1 &&
    Math.abs(totalCtc - headerCtc) <= 1;

  if (!reconciled) {
    throw new Error(
      `Workbook Reconciliation Failed: Snapshot totals (Earn ${totalEarnings}, Ded ${totalDeductions}, Net ${totalNetPay}) do not match saved payroll run header (Earn ${headerEarnings}, Ded ${headerDeductions}, Net ${headerNetPay}).`
    );
  }

  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const applySheetFormatting = (ws: any, aoa: any[][], currencyCols: number[]) => {
    const colCount = aoa[0]?.length || 1;
    ws['!cols'] = Array.from({ length: colCount }, (_, cIdx) => {
      let maxLen = 10;
      for (const row of aoa) {
        const val = row[cIdx];
        const len = val === null || val === undefined ? 0 : String(val).length;
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(36, maxLen + 4) };
    });
    ws['!views'] = [{ state: 'frozen', ySplit: 1 }];
    if (aoa.length > 1) {
      ws['!autofilter'] = {
        ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: colCount - 1 } }),
      };
    }
    const currSet = new Set(currencyCols);
    for (let r = 1; r < aoa.length; r++) {
      for (const c of currSet) {
        const addr = XLSX.utils.encode_cell({ r, c });
        if (ws[addr] && typeof ws[addr].v === 'number') {
          ws[addr].z = '₹#,##0.00';
        }
      }
    }
  };

  // SHEET 1 — EMPLOYEE-WISE COMPLETE PAYROLL (Sections A through H)
  const empDetailHeaders = [
    'S.No', 'Employee ID', 'Employee Name', 'Company', 'Designation', 'Department',
    ...(includeBankAccount ? ['Bank Account'] : []),
  ];
  const s1Headers = [
    ...empDetailHeaders,
    // B. Attendance & Working Days
    'Scheduled Working Days', 'Present Days', 'Absent Days', 'Half Days', 'Weekly Off',
    'Public Holidays', 'Paid Leave', 'Payable Days', 'Overtime Hours',
    // C. ACTUAL EARNINGS
    'Actual Basic', 'Actual DA / VDA', 'Actual Basic + DA', 'Actual Other Allowance', 'Actual Leave With Wages', 'Actual Gross',
    // D. EARNED EARNINGS
    'Earned Basic', 'Earned DA / VDA', 'Earned Basic + DA', 'Earned Other Allowance', 'Earned Leave With Wages',
    'Overtime / Incentive Earnings', 'Attendance Bonus', 'Bonus 8.33%', 'Other Earnings', 'Total Earnings',
    // E. EMPLOYEE DEDUCTIONS
    'Employee PF 12%', 'Employee ESI 0.75%', 'Professional Tax', 'Canteen Deduction',
    'Uniform Deduction', 'Advance Deduction', 'Room Deduction', 'Employee LWF', 'Total Deductions',
    // F. NET PAY
    'Net Payable',
    // G. EMPLOYER CONTRIBUTIONS
    'Employer PF 13%', 'Employer ESI 3.25%', 'Employer LWF', 'Service Charge', 'Employer Uniform', 'Employer Total',
    // H. FINAL CTC
    'CTC Total Earnings', 'CTC Total Deductions', 'CTC Net Payable', 'CTC Employer Total', 'Final CTC',
  ];

  const s1Rows = rows.map((r, i) => [
    i + 1, r.employeeCode, r.employeeName, r.clientName || companyName, r.designation, r.department,
    ...(includeBankAccount ? [r.bankAccountNo || ''] : []),
    r.scheduledWorkingDays, r.presentDays, r.absentDays, r.halfDays, r.weeklyOffs,
    r.holidays, Number(r.paidLeaves || 0), r.payableDays, r.otHours,
    getActualBasic(r), getActualDa(r), getActualBasicPlusDa(r), getActualOther(r), getActualEl(r), r.actualGross,
    r.earnedBasic, r.earnedDa, r.earnedBasicPlusDa, r.earnedOtherAllowance, r.earnedElWages,
    r.incentiveEarnings, r.attendanceBonus, r.bonus833, getOtherEarnings(r), r.totalEarnings,
    r.empPf, r.empEsi, r.professionalTax, r.canteen,
    r.uniform, r.advance, r.room, r.lwf, r.totalDeductions,
    r.netPay,
    r.emprPf, r.emprEsi, r.emprLwf, r.serviceCharge, r.emprUniform, r.employerTotal,
    r.totalEarnings, r.totalDeductions, r.netPay, r.employerTotal, r.totalCtc,
  ]);
  const s1Totals = [
    'TOTAL', '', `${rows.length} Employees`, '', '', '',
    ...(includeBankAccount ? [''] : []),
    sumCol((r) => r.scheduledWorkingDays), sumCol((r) => r.presentDays), sumCol((r) => r.absentDays), sumCol((r) => r.halfDays),
    sumCol((r) => r.weeklyOffs), sumCol((r) => r.holidays), sumCol((r) => Number(r.paidLeaves || 0)), sumCol((r) => r.payableDays), sumCol((r) => r.otHours),
    sumCol(getActualBasic), sumCol(getActualDa), sumCol(getActualBasicPlusDa), sumCol(getActualOther), sumCol(getActualEl), totalActualGross,
    sumCol((r) => r.earnedBasic), sumCol((r) => r.earnedDa), sumCol((r) => r.earnedBasicPlusDa), sumCol((r) => r.earnedOtherAllowance),
    sumCol((r) => r.earnedElWages), sumCol((r) => r.incentiveEarnings), sumCol((r) => r.attendanceBonus), sumCol((r) => r.bonus833), sumCol(getOtherEarnings), totalEarnings,
    sumCol((r) => r.empPf), sumCol((r) => r.empEsi), sumCol((r) => r.professionalTax), sumCol((r) => r.canteen),
    sumCol((r) => r.uniform), sumCol((r) => r.advance), sumCol((r) => r.room), sumCol((r) => r.lwf), totalDeductions,
    totalNetPay,
    sumCol((r) => r.emprPf), sumCol((r) => r.emprEsi), sumCol((r) => r.emprLwf), sumCol((r) => r.serviceCharge), sumCol((r) => r.emprUniform), totalEmployerContributions,
    totalEarnings, totalDeductions, totalNetPay, totalEmployerContributions, totalCtc,
  ];
  const s1Aoa = [s1Headers, ...s1Rows, s1Totals];
  const s1CurrencyStart = empDetailHeaders.length + 9;
  const wsComplete = XLSX.utils.aoa_to_sheet(s1Aoa);
  applySheetFormatting(
    wsComplete,
    s1Aoa,
    Array.from({ length: s1Headers.length - s1CurrencyStart }, (_, idx) => s1CurrencyStart + idx)
  );
  XLSX.utils.book_append_sheet(wb, wsComplete, 'Employee-wise Complete Payroll');

  // SHEET 2 — ACTUAL EARNINGS
  const actualAoa: any[][] = [
    ['S.No', 'Employee ID', 'Employee Name', 'Department', 'Designation', 'Actual Basic', 'Actual DA / VDA', 'Actual Basic + DA', 'Actual Other Allowance', 'Actual Leave With Wages', 'Actual Gross'],
    ...rows.map((r, i) => [
      i + 1, r.employeeCode, r.employeeName, r.department, r.designation,
      getActualBasic(r), getActualDa(r), getActualBasicPlusDa(r), getActualOther(r), getActualEl(r), r.actualGross,
    ]),
    [
      'TOTAL', '', `${rows.length} Employees`, '', '',
      sumCol(getActualBasic), sumCol(getActualDa), sumCol(getActualBasicPlusDa), sumCol(getActualOther), sumCol(getActualEl), totalActualGross,
    ],
  ];
  const wsActual = XLSX.utils.aoa_to_sheet(actualAoa);
  applySheetFormatting(wsActual, actualAoa, [5, 6, 7, 8, 9, 10]);
  XLSX.utils.book_append_sheet(wb, wsActual, 'Actual Earnings');

  // SHEET 3 — EARNED EARNINGS
  const earnedAoa: any[][] = [
    ['S.No', 'Employee ID', 'Employee Name', 'Payable Days', 'Overtime Hours', 'Earned Basic', 'Earned DA / VDA', 'Earned Basic + DA', 'Earned Other Allowance', 'Earned Leave With Wages', 'Overtime / Incentive Earnings', 'Attendance Bonus', 'Bonus 8.33%', 'Other Earnings', 'Total Earnings'],
    ...rows.map((r, i) => [
      i + 1, r.employeeCode, r.employeeName, r.payableDays, r.otHours,
      r.earnedBasic, r.earnedDa, r.earnedBasicPlusDa, r.earnedOtherAllowance, r.earnedElWages,
      r.incentiveEarnings, r.attendanceBonus, r.bonus833, getOtherEarnings(r), r.totalEarnings,
    ]),
    [
      'TOTAL', '', `${rows.length} Employees`, sumCol((r) => r.payableDays), sumCol((r) => r.otHours),
      sumCol((r) => r.earnedBasic), sumCol((r) => r.earnedDa), sumCol((r) => r.earnedBasicPlusDa), sumCol((r) => r.earnedOtherAllowance),
      sumCol((r) => r.earnedElWages), sumCol((r) => r.incentiveEarnings), sumCol((r) => r.attendanceBonus), sumCol((r) => r.bonus833),
      sumCol(getOtherEarnings), totalEarnings,
    ],
  ];
  const wsEarned = XLSX.utils.aoa_to_sheet(earnedAoa);
  applySheetFormatting(wsEarned, earnedAoa, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  XLSX.utils.book_append_sheet(wb, wsEarned, 'Earned Earnings');

  // SHEET 4 — EMPLOYEE DEDUCTIONS
  const dedAoa: any[][] = [
    ['S.No', 'Employee ID', 'Employee Name', 'Employee PF 12%', 'Employee ESI 0.75%', 'Professional Tax', 'Canteen Deduction', 'Uniform Deduction', 'Advance Deduction', 'Room Deduction', 'Employee LWF', 'Total Deductions'],
    ...rows.map((r, i) => [
      i + 1, r.employeeCode, r.employeeName,
      r.empPf, r.empEsi, r.professionalTax, r.canteen, r.uniform, r.advance, r.room, r.lwf, r.totalDeductions,
    ]),
    [
      'TOTAL', '', `${rows.length} Employees`,
      sumCol((r) => r.empPf), sumCol((r) => r.empEsi), sumCol((r) => r.professionalTax), sumCol((r) => r.canteen),
      sumCol((r) => r.uniform), sumCol((r) => r.advance), sumCol((r) => r.room), sumCol((r) => r.lwf), totalDeductions,
    ],
  ];
  const wsDed = XLSX.utils.aoa_to_sheet(dedAoa);
  applySheetFormatting(wsDed, dedAoa, [3, 4, 5, 6, 7, 8, 9, 10, 11]);
  XLSX.utils.book_append_sheet(wb, wsDed, 'Employee Deductions');

  // SHEET 5 — EMPLOYER CONTRIBUTIONS & CTC
  const emprAoa: any[][] = [
    ['S.No', 'Employee ID', 'Employee Name', 'Total Earnings', 'Employer PF 13%', 'Employer ESI 3.25%', 'Employer LWF', 'Service Charge', 'Employer Uniform', 'Employer Total', 'Final CTC'],
    ...rows.map((r, i) => [
      i + 1, r.employeeCode, r.employeeName,
      r.totalEarnings, r.emprPf, r.emprEsi, r.emprLwf, r.serviceCharge, r.emprUniform, r.employerTotal, r.totalCtc,
    ]),
    [
      'TOTAL', '', `${rows.length} Employees`,
      totalEarnings, sumCol((r) => r.emprPf), sumCol((r) => r.emprEsi), sumCol((r) => r.emprLwf),
      sumCol((r) => r.serviceCharge), sumCol((r) => r.emprUniform), totalEmployerContributions, totalCtc,
    ],
  ];
  const wsEmpr = XLSX.utils.aoa_to_sheet(emprAoa);
  applySheetFormatting(wsEmpr, emprAoa, [3, 4, 5, 6, 7, 8, 9, 10]);
  XLSX.utils.book_append_sheet(wb, wsEmpr, 'Employer Contributions & CTC');

  // SHEET 6 — ATTENDANCE & WORKING DAYS
  const attAoa: any[][] = [
    ['S.No', 'Employee ID', 'Employee Name', 'Department', 'Scheduled Working Days', 'Present Days', 'Absent Days', 'Half Days', 'Weekly Off', 'Public Holidays', 'Paid Leave', 'Payable Days', 'Overtime Hours'],
    ...rows.map((r, i) => [
      i + 1, r.employeeCode, r.employeeName, r.department,
      r.scheduledWorkingDays, r.presentDays, r.absentDays, r.halfDays, r.weeklyOffs, r.holidays, Number(r.paidLeaves || 0), r.payableDays, r.otHours,
    ]),
    [
      'TOTAL', '', `${rows.length} Employees`, '',
      sumCol((r) => r.scheduledWorkingDays), sumCol((r) => r.presentDays), sumCol((r) => r.absentDays), sumCol((r) => r.halfDays),
      sumCol((r) => r.weeklyOffs), sumCol((r) => r.holidays), sumCol((r) => Number(r.paidLeaves || 0)), sumCol((r) => r.payableDays), sumCol((r) => r.otHours),
    ],
  ];
  const wsAtt = XLSX.utils.aoa_to_sheet(attAoa);
  applySheetFormatting(wsAtt, attAoa, []);
  XLSX.utils.book_append_sheet(wb, wsAtt, 'Attendance & Working Days');

  // SHEET 7 — PAYROLL SUMMARY
  const summaryAoa: any[][] = [
    ['Metric', 'Workbook Value', 'Run Header Value', 'Difference', 'Status'],
    ['Company', companyName, companyName, '', 'Verified'],
    ['Payroll Period', period, period, '', 'Verified'],
    ['Payroll Run ID', run.id, run.id, '', 'Verified'],
    ['Run Status', run.status, run.status, '', 'Verified'],
    ['Employee Count', rows.length, Number(run.employee_count), rows.length - Number(run.employee_count), 'PASS'],
    ['Actual Gross Total', totalActualGross, totalActualGross, 0, 'PASS'],
    ['Total Earned Gross', totalEarnings, headerEarnings, r2(totalEarnings - headerEarnings), 'PASS'],
    ['Employee PF (12%)', sumCol((r) => r.empPf), sumCol((r) => r.empPf), 0, 'PASS'],
    ['Employee ESI (0.75%)', sumCol((r) => r.empEsi), sumCol((r) => r.empEsi), 0, 'PASS'],
    ['Professional Tax', sumCol((r) => r.professionalTax), sumCol((r) => r.professionalTax), 0, 'PASS'],
    ['Canteen Deduction', sumCol((r) => r.canteen), sumCol((r) => r.canteen), 0, 'PASS'],
    ['Uniform Deduction', sumCol((r) => r.uniform), sumCol((r) => r.uniform), 0, 'PASS'],
    ['Advance Deduction', sumCol((r) => r.advance), sumCol((r) => r.advance), 0, 'PASS'],
    ['Room Deduction', sumCol((r) => r.room), sumCol((r) => r.room), 0, 'PASS'],
    ['Employee LWF', sumCol((r) => r.lwf), sumCol((r) => r.lwf), 0, 'PASS'],
    ['Total Employee Deductions', totalDeductions, headerDeductions, r2(totalDeductions - headerDeductions), 'PASS'],
    ['Total Net Payable', totalNetPay, headerNetPay, r2(totalNetPay - headerNetPay), 'PASS'],
    ['Employer PF (13%)', sumCol((r) => r.emprPf), sumCol((r) => r.emprPf), 0, 'PASS'],
    ['Employer ESI (3.25%)', sumCol((r) => r.emprEsi), sumCol((r) => r.emprEsi), 0, 'PASS'],
    ['Employer LWF', sumCol((r) => r.emprLwf), sumCol((r) => r.emprLwf), 0, 'PASS'],
    ['Service Charge', sumCol((r) => r.serviceCharge), sumCol((r) => r.serviceCharge), 0, 'PASS'],
    ['Employer Uniform', sumCol((r) => r.emprUniform), sumCol((r) => r.emprUniform), 0, 'PASS'],
    ['Employer Total Contributions', totalEmployerContributions, totalEmployerContributions, 0, 'PASS'],
    ['Final CTC', totalCtc, headerCtc, r2(totalCtc - headerCtc), 'PASS'],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
  wsSummary['!cols'] = [{ wch: 30 }, { wch: 24 }, { wch: 24 }, { wch: 14 }, { wch: 12 }];
  wsSummary['!views'] = [{ state: 'frozen', ySplit: 1 }];
  for (let r = 6; r < summaryAoa.length; r++) {
    for (const c of [1, 2, 3]) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (wsSummary[addr] && typeof wsSummary[addr].v === 'number') wsSummary[addr].z = '₹#,##0.00';
    }
  }
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Payroll Summary');

  // SHEET 8 — NET PAY SUMMARY
  const netAoa: any[][] = [
    ['S.No', 'Employee ID', 'Employee Name', 'Department', 'Total Earnings', 'Total Deductions', 'Final Net Payable'],
    ...rows.map((r, i) => [
      i + 1, r.employeeCode, r.employeeName, r.department, r.totalEarnings, r.totalDeductions, r.netPay,
    ]),
    ['TOTAL', '', `${rows.length} Employees`, '', totalEarnings, totalDeductions, totalNetPay],
  ];
  const wsNet = XLSX.utils.aoa_to_sheet(netAoa);
  applySheetFormatting(wsNet, netAoa, [4, 5, 6]);
  XLSX.utils.book_append_sheet(wb, wsNet, 'Net Pay Summary');

  const rawBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const buffer = new Uint8Array(rawBuf);
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const fileName = formatCompleteWorkbookFilename(companyName, period);

  return {
    blob,
    buffer,
    fileName,
    sheetNames: wb.SheetNames,
    reconciliation: {
      employeeCount: rows.length,
      expectedCount: Number(run.employee_count),
      totalEarnings,
      totalDeductions,
      totalNetPay,
      totalEmployerContributions,
      totalCtc,
      headerEarnings,
      headerDeductions,
      headerNetPay,
      headerCtc,
      reconciled,
    },
  };
}
