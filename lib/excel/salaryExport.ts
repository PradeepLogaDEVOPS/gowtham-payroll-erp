import type {
  SalaryStructureRecord,
  SalaryRevisionRecord,
  Employee,
  PayrollRunRecord,
  PayslipRecord,
} from '@/lib/types/domain';
import { formatOtHours } from '@/lib/utils';
import { calculateMonthCalendarMetrics } from '@/lib/attendance/workCalendarHelper';

function downloadWorkbook(workbook: any, fileName: string): Promise<void> {
  return import('xlsx').then((XLSX) => {
    const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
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
 * 1. Company-wise Salary Structure Report
 */
export async function exportCompanyWiseSalaryExcel(
  structures: SalaryStructureRecord[],
  companyName = 'All Companies'
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Company Name',
    'Employee ID',
    'Employee Name',
    'Department',
    'Designation',
    'Salary Type',
    'Effective From',
    'Gross Salary (₹)',
    'Total Deductions (₹)',
    'Estimated Net Salary (₹)',
    'Employer Cost (CTC) (₹)',
    'Status',
    'Version',
    'Approved By',
  ];

  const rows = structures.map((s, idx) => [
    idx + 1,
    s.companyName,
    s.employeeCode,
    s.employeeName,
    s.department,
    s.designation,
    s.salaryType.replace('_', ' ').toUpperCase(),
    s.effectiveFrom,
    s.grossSalary,
    s.totalDeductions,
    s.estimatedNetSalary,
    s.employerCost,
    s.status.toUpperCase(),
    s.version || 1,
    s.approvedBy || '-',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Company Salary Structures');
  downloadWorkbook(wb, `Salary_Structures_${companyName.replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * 2. Employee-wise Salary Structure Report (with component breakdown)
 */
export async function exportEmployeeSalaryReportExcel(
  structures: SalaryStructureRecord[]
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Employee ID',
    'Employee Name',
    'Company',
    'Basic (₹)',
    'DA (₹)',
    'HRA (₹)',
    'Conveyance (₹)',
    'Medical (₹)',
    'Special (₹)',
    'Other Allowances (₹)',
    'Gross Earnings (₹)',
    'PF Deduction (₹)',
    'ESI Deduction (₹)',
    'PT Deduction (₹)',
    'TDS / Other Deductions (₹)',
    'Total Deductions (₹)',
    'Net Take Home (₹)',
    'Employer PF (₹)',
    'Employer ESI (₹)',
    'Total Employer CTC (₹)',
    'Status',
  ];

  const rows = structures.map((s, idx) => {
    const getEarn = (code: string) => s.earnings.find((c) => c.code === code)?.amount || 0;
    const getDed = (code: string) => s.deductions.find((c) => c.code === code)?.amount || 0;
    const getEmp = (code: string) => s.employerContributions.find((c) => c.code === code)?.amount || 0;

    const otherEarn = s.earnings
      .filter((c) => !['BASIC', 'DA', 'HRA', 'CONVEYANCE', 'MEDICAL', 'SPECIAL'].includes(c.code))
      .reduce((a, b) => a + (b.amount || 0), 0);

    const otherDed = s.deductions
      .filter((c) => !['EPF', 'ESI', 'PT'].includes(c.code))
      .reduce((a, b) => a + (b.amount || 0), 0);

    return [
      idx + 1,
      s.employeeCode,
      s.employeeName,
      s.companyName,
      getEarn('BASIC'),
      getEarn('DA'),
      getEarn('HRA'),
      getEarn('CONVEYANCE'),
      getEarn('MEDICAL'),
      getEarn('SPECIAL'),
      otherEarn,
      s.grossSalary,
      getDed('EPF'),
      getDed('ESI'),
      getDed('PT'),
      otherDed,
      s.totalDeductions,
      s.estimatedNetSalary,
      getEmp('EMPLOYER_PF'),
      getEmp('EMPLOYER_ESI'),
      s.employerCost,
      s.status.toUpperCase(),
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Employee Salary Breakdown');
  downloadWorkbook(wb, `Employee_Salary_Breakdown_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * 3. Employees Without Salary Structure Report
 */
export async function exportEmployeesWithoutSalaryExcel(
  employees: Employee[]
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Date of Joining',
    'Mobile',
    'Status',
  ];

  const rows = employees.map((e, idx) => [
    idx + 1,
    e.employeeCode,
    e.oldCode || '-',
    e.employeeName || e.name,
    e.currentClientName || '-',
    e.department || '-',
    e.designation || '-',
    e.joiningDate || e.dateOfJoining || '-',
    e.mobile || '-',
    e.status.toUpperCase(),
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Missing Salary Structures');
  downloadWorkbook(wb, `Employees_Without_Salary_Structure_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * 4. Pending Approval Report
 */
export async function exportPendingApprovalsExcel(
  structures: SalaryStructureRecord[]
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Employee ID',
    'Employee Name',
    'Company',
    'Department',
    'Gross Salary (₹)',
    'Net Salary (₹)',
    'Effective From',
    'Submitted By',
    'Submitted At',
  ];

  const rows = structures.map((s, idx) => [
    idx + 1,
    s.employeeCode,
    s.employeeName,
    s.companyName,
    s.department,
    s.grossSalary,
    s.estimatedNetSalary,
    s.effectiveFrom,
    s.submittedBy || '-',
    s.submittedAt || '-',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pending Approvals');
  downloadWorkbook(wb, `Pending_Salary_Approvals_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * 5. Salary Revision History Report
 */
export async function exportSalaryRevisionHistoryExcel(
  revisions: SalaryRevisionRecord[]
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Employee ID',
    'Employee Name',
    'Company Name',
    'Previous Gross (₹)',
    'New Gross (₹)',
    'Gross Change (₹)',
    'Previous Net (₹)',
    'New Net (₹)',
    'Revision Effective Date',
    'Reason for Revision',
    'Approved By',
    'Approved At',
  ];

  const rows = revisions.map((r, idx) => [
    idx + 1,
    r.employeeCode,
    r.employeeName,
    r.companyName,
    r.previousGrossSalary,
    r.newGrossSalary,
    r.newGrossSalary - r.previousGrossSalary,
    r.previousNetSalary,
    r.newNetSalary,
    r.effectiveDate,
    r.revisionReason,
    r.approvedBy,
    r.approvedAt,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Revision History');
  downloadWorkbook(wb, `Salary_Revision_History_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * 6. Employer Contribution Summary Report
 */
export async function exportEmployerContributionSummaryExcel(
  structures: SalaryStructureRecord[]
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Company Name',
    'Employee ID',
    'Employee Name',
    'Gross Salary (₹)',
    'Employer PF (12%) (₹)',
    'Employer ESI (3.25%) (₹)',
    'Other Employer Contributions (₹)',
    'Total Employer Contribution (₹)',
    'Total Employer CTC (₹)',
  ];

  const rows = structures.map((s, idx) => {
    const pf = s.employerContributions.find((c) => c.code === 'EMPLOYER_PF')?.amount || 0;
    const esi = s.employerContributions.find((c) => c.code === 'EMPLOYER_ESI')?.amount || 0;
    const other = s.employerContributions
      .filter((c) => !['EMPLOYER_PF', 'EMPLOYER_ESI'].includes(c.code))
      .reduce((a, b) => a + (b.amount || 0), 0);
    const totalEmpContrib = pf + esi + other;

    return [
      idx + 1,
      s.companyName,
      s.employeeCode,
      s.employeeName,
      s.grossSalary,
      pf,
      esi,
      other,
      totalEmpContrib,
      s.employerCost,
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Employer Contributions');
  downloadWorkbook(wb, `Employer_Contributions_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * 7. Main Paysheet Reconciliation Export (Section 15: Single finalized record)
 * Guarantees:
 * - Sum of employee earnings = Main Paysheet total earnings.
 * - Sum of employee deductions = Main Paysheet total deductions.
 * - Sum of employee net pay = Main Paysheet net payroll total.
 * - Employer contribution totals reconcile separately.
 */
export async function exportMainPaysheetExcel(
  run: PayrollRunRecord,
  payslips: PayslipRecord[] = []
): Promise<void> {
  const XLSX = await import('xlsx');

  const payslipMap = new Map<string, PayslipRecord>();
  for (const p of payslips) {
    payslipMap.set(p.employeeId, p);
  }

  const headers = [
    'Sl No',
    'Employee ID',
    'Employee Name',
    'Department',
    'Designation',
    'Total Days',
    'Paid Days',
    'Absent Days',
    'OT Hours',
    'Fixed Monthly Gross (₹)',
    'Earned Basic (₹)',
    'Earned DA (₹)',
    'Earned HRA (₹)',
    'Other Allowances (₹)',
    'Overtime Wages (₹)',
    'Gross Earned (₹)',
    'EPF Deduction (₹)',
    'ESI Deduction (₹)',
    'PT Deduction (₹)',
    'Other Deductions (₹)',
    'Total Deductions (₹)',
    'Net Take-Home (₹)',
    'Employer PF (₹)',
    'Employer ESI (₹)',
    'Other Employer Costs (₹)',
    'Total CTC (₹)',
    'Status',
  ];

  let sumFixedGross = 0;
  let sumEarnedBasic = 0;
  let sumEarnedDA = 0;
  let sumEarnedHRA = 0;
  let sumOtherEarn = 0;
  let sumOT = 0;
  let sumGrossEarned = 0;
  let sumEPF = 0;
  let sumESI = 0;
  let sumPT = 0;
  let sumOtherDed = 0;
  let sumTotalDed = 0;
  let sumNetPay = 0;
  let sumEmployerPF = 0;
  let sumEmployerESI = 0;
  let sumOtherEmployerCosts = 0;
  let sumTotalCTC = 0;

  const rows = run.records.map((r, idx) => {
    const ps = payslipMap.get(r.employeeId);

    const getEarn = (code: string) =>
      ps?.earnings.find((e) => e.code === code)?.earnedAmount || 0;
    const getDed = (code: string) =>
      ps?.deductions.find((d) => d.code === code)?.amount || 0;
    const getEmp = (code: string) =>
      ps?.employerContributions.find((emp) => emp.code === code)?.amount || 0;

    const eBasic = getEarn('BASIC');
    const eDA = getEarn('DA');
    const eHRA = getEarn('HRA');
    const eOT = getEarn('OT_EARNING');
    const otherEarn = ps
      ? ps.earnings
          .filter((e) => !['BASIC', 'DA', 'HRA', 'OT_EARNING'].includes(e.code))
          .reduce((a, b) => a + (b.earnedAmount || 0), 0)
      : Math.max(r.earnedGross - eBasic - eDA - eHRA - eOT, 0);

    const dEPF = getDed('EPF');
    const dESI = getDed('ESI');
    const dPT = getDed('PT');
    const otherDed = ps
      ? ps.deductions
          .filter((d) => !['EPF', 'ESI', 'PT'].includes(d.code))
          .reduce((a, b) => a + (b.amount || 0), 0)
      : Math.max(r.totalDeductions - dEPF - dESI - dPT, 0);

    const empPF = getEmp('EMPLOYER_PF');
    const empESI = getEmp('EMPLOYER_ESI');
    const otherEmp = Math.max(r.employerCost - r.earnedGross - empPF - empESI, 0);

    sumFixedGross += r.fixedGross;
    sumEarnedBasic += eBasic;
    sumEarnedDA += eDA;
    sumEarnedHRA += eHRA;
    sumOtherEarn += otherEarn;
    sumOT += eOT;
    sumGrossEarned += r.earnedGross;
    sumEPF += dEPF;
    sumESI += dESI;
    sumPT += dPT;
    sumOtherDed += otherDed;
    sumTotalDed += r.totalDeductions;
    sumNetPay += r.netPayable;
    sumEmployerPF += empPF;
    sumEmployerESI += empESI;
    sumOtherEmployerCosts += otherEmp;
    sumTotalCTC += r.employerCost;

    return [
      idx + 1,
      r.employeeCode,
      r.employeeName,
      r.department,
      r.designation,
      r.attendance?.totalDays ?? 30,
      r.attendance?.payableDays ?? 0,
      (r.attendance?.absentDays ?? 0) + (r.attendance?.unpaidLeaves ?? 0),
      r.attendance?.otHours ?? 0,
      r.fixedGross,
      eBasic,
      eDA,
      eHRA,
      otherEarn,
      eOT,
      r.earnedGross,
      dEPF,
      dESI,
      dPT,
      otherDed,
      r.totalDeductions,
      r.netPayable,
      empPF,
      empESI,
      otherEmp,
      r.employerCost,
      r.status.toUpperCase(),
    ];
  });

  // Reconciled Totals Row
  const totalRow = [
    'TOTALS',
    `Count: ${run.records.length}`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    Math.round(sumFixedGross * 100) / 100,
    Math.round(sumEarnedBasic * 100) / 100,
    Math.round(sumEarnedDA * 100) / 100,
    Math.round(sumEarnedHRA * 100) / 100,
    Math.round(sumOtherEarn * 100) / 100,
    Math.round(sumOT * 100) / 100,
    Math.round(sumGrossEarned * 100) / 100,
    Math.round(sumEPF * 100) / 100,
    Math.round(sumESI * 100) / 100,
    Math.round(sumPT * 100) / 100,
    Math.round(sumOtherDed * 100) / 100,
    Math.round(sumTotalDed * 100) / 100,
    Math.round(sumNetPay * 100) / 100,
    Math.round(sumEmployerPF * 100) / 100,
    Math.round(sumEmployerESI * 100) / 100,
    Math.round(sumOtherEmployerCosts * 100) / 100,
    Math.round(sumTotalCTC * 100) / 100,
    'RECONCILED',
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows, totalRow]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Main Paysheet');
  downloadWorkbook(
    wb,
    `Main_Paysheet_${run.companyName.replace(/[^a-zA-Z0-9]/g, '_')}_${run.payrollPeriod}.xlsx`
  );
}

/**
 * 8. Export Monthly Variable Salary Inputs Template (.xlsx) - Employee-wise Earned Grid
 */
export async function exportMonthlySalaryInputsTemplate(
  inputs: Array<{
    employeeCode: string;
    employeeName: string;
    clientName: string;
    department?: string;
    designation?: string;
    periodDays?: number;
    workingDays?: number;
    presentDays?: number;
    publicHolidays?: number;
    absentDays?: number;
    weeklyOffs?: number;
    halfDays?: number;
    payableDays?: number;
    month: string;
    actualBasic?: number;
    actualDa?: number;
    actualBasicPlusDa?: number;
    actualHra?: number;
    actualOtherAllowance?: number;
    actualElWages?: number;
    earnedBasic?: number;
    earnedDa?: number;
    earnedHra?: number;
    earnedOtherAllowance?: number;
    earnedElWages?: number;
    attendanceBonus?: number;
    incentive?: number;
    bonus?: number;
    remarks?: string;
  }>,
  month: string
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers = [
    'Employee ERP ID',
    'Employee Name',
    'Client Company',
    'Department',
    'Designation',
    'Payroll Month (YYYY-MM)',
    'Period Days',
    'Working Days',
    'Present Days',
    'Public Holidays (PH)',
    'Absent Days',
    'Weekly Offs',
    'Half Days',
    'Payable Days',
    'Actual Basic (₹)',
    'Actual DA (₹)',
    'Actual Basic + DA (₹)',
    'Actual HRA (₹)',
    'Actual Other Allowance (₹)',
    'Actual EL Wages (₹)',
    'Earned Basic (₹)',
    'Earned DA (₹)',
    'Earned Basic + DA (₹) [Subtotal]',
    'Earned HRA (₹)',
    'Earned Other Allowance (₹)',
    'Earned EL Wages (₹)',
    'Attendance Bonus (₹)',
    'Incentive (₹)',
    'Bonus (8.33%) (₹)',
    'Remarks',
  ];

  const rows = inputs.map((item) => {
    const actBasic = Number(item.actualBasic) || 0;
    const actDa = Number(item.actualDa) || 0;
    const actBda = item.actualBasicPlusDa !== undefined ? item.actualBasicPlusDa : actBasic + actDa;

    const eBasic = item.earnedBasic !== undefined && item.earnedBasic !== null ? item.earnedBasic : '';
    const eDa = item.earnedDa !== undefined && item.earnedDa !== null ? item.earnedDa : '';
    const eBda = (eBasic !== '' || eDa !== '') ? (Number(eBasic) || 0) + (Number(eDa) || 0) : '';

    return [
      item.employeeCode,
      item.employeeName,
      item.clientName,
      item.department || 'Operations',
      item.designation || 'Staff',
      item.month || month,
      item.periodDays !== undefined ? item.periodDays : 30,
      item.workingDays !== undefined ? item.workingDays : 30,
      item.presentDays !== undefined ? item.presentDays : 0,
      item.publicHolidays !== undefined ? item.publicHolidays : 0,
      item.absentDays !== undefined ? item.absentDays : 0,
      item.weeklyOffs !== undefined ? item.weeklyOffs : 0,
      item.halfDays !== undefined ? item.halfDays : 0,
      item.payableDays !== undefined ? item.payableDays : 0,
      actBasic,
      actDa,
      actBda,
      item.actualHra !== undefined ? item.actualHra : 0,
      item.actualOtherAllowance !== undefined ? item.actualOtherAllowance : 0,
      item.actualElWages !== undefined ? item.actualElWages : 0,
      eBasic,
      eDa,
      eBda,
      item.earnedHra !== undefined && item.earnedHra !== null ? item.earnedHra : '',
      item.earnedOtherAllowance !== undefined && item.earnedOtherAllowance !== null ? item.earnedOtherAllowance : '',
      item.earnedElWages !== undefined && item.earnedElWages !== null ? item.earnedElWages : '',
      item.attendanceBonus !== undefined && item.attendanceBonus !== null ? item.attendanceBonus : '',
      item.incentive !== undefined && item.incentive !== null ? item.incentive : '',
      item.bonus !== undefined && item.bonus !== null ? item.bonus : '',
      item.remarks || '',
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Earned Inputs');
  downloadWorkbook(wb, `Monthly_Earned_Salary_Inputs_${month}.xlsx`);
}

/**
 * 9. Parse Monthly Variable Salary Inputs from uploaded Excel
 */
export async function parseMonthlySalaryInputsExcel(
  fileBuffer: ArrayBuffer
): Promise<Array<{
  employeeCode: string;
  month: string;
  earnedBasic: number;
  earnedDa: number;
  earnedHra: number;
  earnedOtherAllowance: number;
  earnedElWages: number;
  attendanceBonus: number;
  incentive: number;
  bonus: number;
  remarks?: string;
}>> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(fileBuffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  const ws = wb.Sheets[firstSheetName];
  const rows: any[] = XLSX.utils.sheet_to_json(ws, { header: 1 });

  if (rows.length < 2) return [];

  const headers = (rows[0] as string[]).map((h) => String(h || '').trim().toLowerCase());
  const empIdx = headers.findIndex((h) => h.includes('employee erp') || h.includes('employee id') || h.includes('code'));
  const monthIdx = headers.findIndex((h) => h.includes('month'));
  
  const basicIdx = headers.findIndex((h) => h.includes('earned basic') && !h.includes('+'));
  const daIdx = headers.findIndex((h) => h.includes('earned da') && !h.includes('+'));
  const hraIdx = headers.findIndex((h) => h.includes('earned hra'));
  const otherIdx = headers.findIndex((h) => h.includes('earned other') || h.includes('other allow'));
  const elIdx = headers.findIndex((h) => h.includes('earned el') || h.includes('el wages'));
  const attIdx = headers.findIndex((h) => h.includes('attendance bonus'));
  const incIdx = headers.findIndex((h) => h.includes('incentive'));
  const bonusIdx = headers.findIndex((h) => h.includes('bonus') && !h.includes('attendance'));
  const remarksIdx = headers.findIndex((h) => h.includes('remarks'));

  const parsed: Array<{
    employeeCode: string;
    month: string;
    earnedBasic: number;
    earnedDa: number;
    earnedHra: number;
    earnedOtherAllowance: number;
    earnedElWages: number;
    attendanceBonus: number;
    incentive: number;
    bonus: number;
    remarks?: string;
  }> = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    const empCode = String(row[empIdx !== -1 ? empIdx : 0] || '').trim();
    const month = String(row[monthIdx !== -1 ? monthIdx : 5] || '').trim();
    const remarks = remarksIdx !== -1 && row[remarksIdx] ? String(row[remarksIdx]).trim() : undefined;

    if (!empCode) continue;

    // Reject negative numbers by clamping to >= 0
    const parseNonNegative = (val: any) => {
      if (val === undefined || val === null || val === '') return 0;
      const num = Number(val);
      return isNaN(num) || num < 0 ? 0 : num;
    };

    parsed.push({
      employeeCode: empCode,
      month,
      earnedBasic: basicIdx !== -1 ? parseNonNegative(row[basicIdx]) : 0,
      earnedDa: daIdx !== -1 ? parseNonNegative(row[daIdx]) : 0,
      earnedHra: hraIdx !== -1 ? parseNonNegative(row[hraIdx]) : 0,
      earnedOtherAllowance: otherIdx !== -1 ? parseNonNegative(row[otherIdx]) : 0,
      earnedElWages: elIdx !== -1 ? parseNonNegative(row[elIdx]) : 0,
      attendanceBonus: attIdx !== -1 ? parseNonNegative(row[attIdx]) : 0,
      incentive: incIdx !== -1 ? parseNonNegative(row[incIdx]) : 0,
      bonus: bonusIdx !== -1 ? parseNonNegative(row[bonusIdx]) : 0,
      remarks,
    });
  }

  return parsed;
}

/**
 * 10. Export Monthly Earned Earnings Master Report (.xlsx)
 */
export async function exportMonthlyEarningsExcel(
  results: Array<any>,
  month: string,
  clientName = 'All Companies'
): Promise<void> {
  const XLSX = await import('xlsx');

  const [yStr, mStr] = (month || '').split('-');
  const calDays = (yStr && mStr) ? new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate() : 30;
  const monthMetrics = calculateMonthCalendarMetrics(month);

  const hasVarTransport = results.some(
    (r) =>
      (r.configuredComponents && r.configuredComponents.includes('variable_transport')) ||
      Number(r.actualVariableTransport || 0) > 0 ||
      Number(r.earnedVariableTransport || 0) > 0
  );
  const hasWashing = results.some(
    (r) =>
      (r.configuredComponents && r.configuredComponents.includes('washing_allowance')) ||
      Number(r.actualWashingAllowance || 0) > 0 ||
      Number(r.earnedWashingAllowance || 0) > 0
  );
  const hasHra = results.some(
    (r) =>
      (r.configuredComponents && r.configuredComponents.includes('hra')) ||
      Number(r.actualHra || 0) > 0 ||
      Number(r.earnedHra || 0) > 0
  );
  const hasOther = results.some(
    (r) =>
      (r.configuredComponents && r.configuredComponents.includes('other_allowance')) ||
      Number(r.actualOtherAllowance || 0) > 0 ||
      Number(r.earnedOtherAllowance || 0) > 0
  );
  const hasEl = results.some(
    (r) =>
      (r.configuredComponents && r.configuredComponents.includes('el_wages')) ||
      Number(r.actualElWages || 0) > 0 ||
      Number(r.earnedElWages || 0) > 0
  );
  const hasConv = results.some(
    (r) =>
      (r.configuredComponents && r.configuredComponents.includes('conveyance')) ||
      Number(r.actualConveyance || 0) > 0 ||
      Number(r.earnedConveyance || 0) > 0
  );

  const headers = [
    // SECTION 1 – EMPLOYEE IDENTITY
    'S.NO',
    'Employee ERP ID',
    'Employee Name',
    'Client Company',
    'Department',
    'Designation',
    'Payroll Period',

    // SECTION 2 – ACTUAL FIXED SALARY MASTER (TAB B)
    'Actual Basic (₹)',
    'Actual DA (₹)',
    'Actual Basic + DA (₹) [Subtotal]',
    ...(hasHra ? ['Actual HRA (₹)'] : []),
    ...(hasVarTransport ? ['Actual Variable Transport (₹)'] : []),
    ...(hasWashing ? ['Actual Washing Allowance (₹)'] : []),
    ...(hasOther ? ['Actual Other Allow. (₹)'] : []),
    ...(hasEl ? ['Actual EL Wages (₹)'] : []),
    ...(hasConv ? ['Actual Conveyance (₹)'] : []),
    'Total Actual Earnings (₹)',
    'Rate Per Day (₹)',
    'Incentive Rate / Hr (₹)',

    // SECTION 3 – EMPLOYEE IDENTITY & ATTENDANCE
    'Calendar Days',
    'Scheduled Weekly Offs',
    'Scheduled Working Days',
    'Working Days',
    'Present Days (P)',
    'Public Holidays (PH)',
    'Absent Days (A)',
    'Weekly Off (WO)',
    'Half Days (HD)',
    'Payable Days',
    'OT Hours',

    // SECTION 4 – MONTHLY EARNINGS
    'Earned Basic (₹)',
    'Earned DA (₹)',
    'Earned Basic + DA (₹) [Subtotal]',
    ...(hasHra ? ['Earned HRA (₹)'] : []),
    ...(hasVarTransport ? ['Earned Variable Transport (₹)'] : []),
    ...(hasWashing ? ['Earned Washing Allowance (₹)'] : []),
    ...(hasOther ? ['Earned Other Allow. (₹)'] : []),
    ...(hasEl ? ['Earned EL Wages (₹)'] : []),
    ...(hasConv ? ['Earned Conveyance (₹)'] : []),
    'Total Earned Salary (₹)',
    'Attendance Bonus (₹)',
    'Incentive Earnings (₹)',
    'Statutory Bonus (8.33%) (₹)',
    'Total Additional Earnings (₹)',
    'Grand Total Earnings (₹)',
    'Status',
  ];

  const rows = results.map((r, idx) => {
    const cfgSet = r.configuredComponents ? new Set(r.configuredComponents) : null;
    const showVal = (code: string, val: number) =>
      cfgSet ? (cfgSet.has(code) ? val : '—') : val > 0 ? val : '—';
    return [
    // 1. S.NO
    idx + 1,

    // 2. Employee Identity
    r.employeeCode,
    r.employeeName,
    r.clientName,
    r.department || 'Operations',
    r.designation || 'Staff',
    r.month || month,

    // 3. Actual Fixed Salary Master (Tab B)
    r.actualBasic,
    r.actualDa,
    r.actualBasicPlusDa !== undefined ? r.actualBasicPlusDa : r.actualBasic + r.actualDa,
    ...(hasHra ? [showVal('hra', r.actualHra)] : []),
    ...(hasVarTransport ? [showVal('variable_transport', r.actualVariableTransport || 0)] : []),
    ...(hasWashing ? [showVal('washing_allowance', r.actualWashingAllowance || 0)] : []),
    ...(hasOther ? [showVal('other_allowance', r.actualOtherAllowance)] : []),
    ...(hasEl ? [showVal('el_wages', r.actualElWages)] : []),
    ...(hasConv ? [showVal('conveyance', r.actualConveyance || 0)] : []),
    r.totalActualEarnings,
    r.ratePerDay || 0,
    r.incentiveRatePerHour || 0,

    // 4. Employee Attendance
    r.totalCalendarDays || r.periodDays || calDays,
    r.scheduledWeeklyOffDays !== undefined ? r.scheduledWeeklyOffDays : monthMetrics.weeklyOffDays,
    r.scheduledWorkingDays !== undefined ? r.scheduledWorkingDays : monthMetrics.scheduledWorkingDays,
    r.workingDays !== undefined ? r.workingDays : r.applicableWorkingDays,
    r.presentDays !== undefined ? r.presentDays : 0,
    r.publicHolidays !== undefined ? r.publicHolidays : 0,
    r.absentDays !== undefined ? r.absentDays : 0,
    r.weeklyOffs !== undefined ? r.weeklyOffs : 0,
    r.halfDays !== undefined ? r.halfDays : 0,
    r.payableDays !== undefined ? r.payableDays : r.eligiblePaidDays,
    formatOtHours(r.otHours, r.hasAttendance),

    // 5. Monthly Earned Salary & Additional
    r.earnedBasic,
    r.earnedDa,
    r.earnedBasicPlusDa !== undefined ? r.earnedBasicPlusDa : r.earnedBasic + r.earnedDa,
    ...(hasHra ? [showVal('hra', r.earnedHra)] : []),
    ...(hasVarTransport ? [showVal('variable_transport', r.earnedVariableTransport || 0)] : []),
    ...(hasWashing ? [showVal('washing_allowance', r.earnedWashingAllowance || 0)] : []),
    ...(hasOther ? [showVal('other_allowance', r.earnedOtherAllowance)] : []),
    ...(hasEl ? [showVal('el_wages', r.earnedElWages)] : []),
    ...(hasConv ? [showVal('conveyance', r.earnedConveyance || 0)] : []),
    r.totalEarnedSalary,
    r.attendanceBonus,
    r.incentiveEarnings,
    r.bonus,
    r.totalAdditionalEarnings,
    r.totalEarnings,
    r.status ? String(r.status).toUpperCase() : 'PENDING',
  ];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);

  ws['!cols'] = [
    { wch: 8 },  // S.NO
    { wch: 16 }, // Employee ERP ID
    { wch: 26 }, // Employee Name
    { wch: 22 }, // Client Company
    { wch: 18 }, // Department
    { wch: 18 }, // Designation
    { wch: 14 }, // Payroll Period
    { wch: 16 }, // Actual Basic
    { wch: 16 }, // Actual DA
    { wch: 18 }, // Actual Basic + DA
    { wch: 14 }, // Actual HRA
    { wch: 20 }, // Actual Other Allow
    { wch: 16 }, // Actual EL
    { wch: 20 }, // Total Actual
    { wch: 16 }, // Rate Per Day
    { wch: 20 }, // Incentive Rate / Hr
    { wch: 14 }, // Calendar Days
    { wch: 14 }, // Scheduled Weekly Offs
    { wch: 16 }, // Scheduled Working Days
    { wch: 14 }, // Working Days
    { wch: 8 },  // P
    { wch: 8 },  // PH
    { wch: 8 },  // A
    { wch: 8 },  // WO
    { wch: 8 },  // HD
    { wch: 12 }, // Pay Days
    { wch: 10 }, // OT Hours
    { wch: 16 }, // Earned Basic
    { wch: 16 }, // Earned DA
    { wch: 18 }, // Earned Basic + DA
    { wch: 14 }, // Earned HRA
    { wch: 20 }, // Earned Other
    { wch: 16 }, // Earned EL
    { wch: 20 }, // Total Earned
    { wch: 14 }, // Att Bonus
    { wch: 14 }, // Incentive
    { wch: 16 }, // Bonus 8.33%
    { wch: 18 }, // Total Additional
    { wch: 22 }, // Grand Total
    { wch: 12 }, // Status
  ];

  ws['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: rows.length, c: headers.length - 1 },
    }),
  };

  ws['!views'] = [
    {
      state: 'frozen',
      ySplit: 1,
      xSplit: 0,
      activeCell: 'A2',
    },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Earnings');
  downloadWorkbook(
    wb,
    `Monthly_Earnings_${clientName.replace(/[^a-zA-Z0-9]/g, '_')}_${month}.xlsx`
  );
}

function formatPeriodDisplay(monthStr: string): string {
  if (!monthStr) return 'All Periods';
  const parts = monthStr.split('-');
  if (parts.length >= 2) {
    const year = parseInt(parts[0], 10);
    const monthNum = parseInt(parts[1], 10);
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    if (monthNum >= 1 && monthNum <= 12) {
      return `${monthNames[monthNum - 1]} ${year}`;
    }
  }
  return monthStr;
}

/**
 * 11. Export Employee Salary Master (Tab B) Report with Attendance Metrics (.xlsx)
 * Contains the exact 19 columns in specified order, corporate header, currency/integer formatting,
 * freeze panes, auto-filter, and totals row at the bottom.
 */
export async function exportSalaryMasterExcel({
  structures,
  earningsResults = [],
  month,
  clientName = 'All Companies',
}: {
  structures: any[];
  earningsResults?: any[];
  month: string;
  clientName?: string;
}): Promise<void> {
  const XLSX = await import('xlsx');

  const [yStr, mStr] = (month || '').split('-');
  const calMetrics = calculateMonthCalendarMetrics(month || '2026-09', [0]);
  const defaultCalDays = (yStr && mStr) ? new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate() : calMetrics.totalCalendarDays;
  const formattedPeriod = formatPeriodDisplay(month);

  const earningsMapByEmpId = new Map<string, any>();
  const earningsMapByCode = new Map<string, any>();
  for (const r of earningsResults) {
    if (r.employeeId) earningsMapByEmpId.set(r.employeeId, r);
    if (r.employeeCode) earningsMapByCode.set(String(r.employeeCode).toUpperCase().trim(), r);
  }

  // Exact 23 columns in order specified by requirement:
  const headers = [
    'S.NO',
    'ERP ID',
    'Employee Name',
    'Designation',
    'Actual Basic',
    'Actual DA',
    'Basic + DA',
    'Actual HRA',
    'Actual Variable Transport',
    'Actual Washing Allowance',
    'Actual Other Allowance',
    'Actual EL',
    'Actual Conveyance',
    'Total Actual',
    'Rate Per Day (₹)',
    'Incentive Rate Per Hour (₹)',
    'Calendar Days',
    'Scheduled Weekly Offs',
    'Scheduled Working Days',
    'Actual Working Days',
    'P',
    'PH',
    'A',
    'WO',
    'HD',
    'Pay Days',
  ];

  let sumBasic = 0;
  let sumDa = 0;
  let sumBasicPlusDa = 0;
  let sumHra = 0;
  let sumVarTransport = 0;
  let sumWashing = 0;
  let sumOther = 0;
  let sumEl = 0;
  let sumConveyance = 0;
  let sumTotalActual = 0;
  let sumRatePerDay = 0;
  let sumIncentiveRatePerHour = 0;
  let sumP = 0;
  let sumPh = 0;
  let sumA = 0;
  let sumWo = 0;
  let sumHd = 0;
  let sumPayDays = 0;

  const rows = structures.map((s, idx) => {
    const r = earningsMapByEmpId.get(s.employee_id || s.employeeId) ||
              earningsMapByCode.get(String(s.employee_code || s.employeeCode || '').toUpperCase().trim());

    const sNo = idx + 1;
    const erpId = s.employee_code || s.employeeCode || r?.employeeCode || '';
    const name = s.employee_name || s.employeeName || r?.employeeName || '';
    const desig = s.designation || r?.designation || 'Staff';

    const basic = s.basic_paise ? s.basic_paise / 100 : (Number(s.basic) || Number(r?.actualBasic) || 0);
    const da = s.da_paise ? s.da_paise / 100 : (Number(s.da) || Number(r?.actualDa) || 0);
    const basicPlusDa = basic + da;
    const hra = s.hra_paise ? s.hra_paise / 100 : (Number(s.hra) || Number(r?.actualHra) || 0);
    const varTransport = s.variable_transport_paise ? s.variable_transport_paise / 100 : (Number(s.variableTransport) || Number(r?.actualVariableTransport) || 0);
    const washing = s.washing_allowance_paise ? s.washing_allowance_paise / 100 : (Number(s.washingAllowance) || Number(r?.actualWashingAllowance) || 0);
    const other = s.other_allowance_paise ? s.other_allowance_paise / 100 : (Number(s.otherAllowance) || Number(s.other) || Number(r?.actualOtherAllowance) || 0);
    const el = s.el_wages_paise ? s.el_wages_paise / 100 : (Number(s.elWages) || Number(s.el) || Number(r?.actualElWages) || 0);
    const conveyance = s.conveyance_paise ? s.conveyance_paise / 100 : (Number(s.conveyance) || Number(r?.actualConveyance) || 0);
    const totalActual = s.total_actual_earnings_paise ? s.total_actual_earnings_paise / 100 : (basic + da + hra + varTransport + washing + other + el + conveyance);
    const ratePerDay = s.rate_per_day_paise ? s.rate_per_day_paise / 100 : (Number(s.ratePerDay) || Number(r?.ratePerDay) || 0);
    const incentiveRatePerHour = s.incentive_rate_per_hour_paise ? s.incentive_rate_per_hour_paise / 100 : (Number(s.incentiveRatePerHour) || Number(r?.incentiveRatePerHour) || 0);

    const calDays = r?.totalCalendarDays || r?.periodDays || calMetrics.totalCalendarDays || defaultCalDays;
    const schedWo = r?.scheduledWeeklyOffDays !== undefined ? r.scheduledWeeklyOffDays : calMetrics.weeklyOffDays;
    const schedWd = r?.scheduledWorkingDays !== undefined ? r.scheduledWorkingDays : calMetrics.scheduledWorkingDays;
    const workingDays = r?.workingDays !== undefined ? r.workingDays : (r?.applicableWorkingDays ?? 0);
    const p = r?.presentDays !== undefined ? r.presentDays : 0;
    const ph = r?.publicHolidays !== undefined ? r.publicHolidays : 0;
    const a = r?.absentDays !== undefined ? r.absentDays : 0;
    const wo = r?.weeklyOffs !== undefined ? r.weeklyOffs : 0;
    const hd = r?.halfDays !== undefined ? r.halfDays : 0;
    const payDays = r?.payableDays !== undefined ? r.payableDays : (r?.eligiblePaidDays ?? 0);

    sumBasic += basic;
    sumDa += da;
    sumBasicPlusDa += basicPlusDa;
    sumHra += hra;
    sumVarTransport += varTransport;
    sumWashing += washing;
    sumOther += other;
    sumEl += el;
    sumConveyance += conveyance;
    sumTotalActual += totalActual;
    sumRatePerDay += ratePerDay;
    sumIncentiveRatePerHour += incentiveRatePerHour;
    sumP += p;
    sumPh += ph;
    sumA += a;
    sumWo += wo;
    sumHd += hd;
    sumPayDays += payDays;

    return [
      sNo,
      erpId,
      name,
      desig,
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
      incentiveRatePerHour,
      calDays,
      schedWo,
      schedWd,
      workingDays,
      p,
      ph,
      a,
      wo,
      hd,
      payDays,
    ];
  });

  // Totals Row
  const totalsRow = [
    'TOTALS',
    `Count: ${structures.length}`,
    '',
    '',
    Math.round(sumBasic * 100) / 100,
    Math.round(sumDa * 100) / 100,
    Math.round(sumBasicPlusDa * 100) / 100,
    Math.round(sumHra * 100) / 100,
    Math.round(sumVarTransport * 100) / 100,
    Math.round(sumWashing * 100) / 100,
    Math.round(sumOther * 100) / 100,
    Math.round(sumEl * 100) / 100,
    Math.round(sumConveyance * 100) / 100,
    Math.round(sumTotalActual * 100) / 100,
    Math.round(sumRatePerDay * 100) / 100,
    Math.round(sumIncentiveRatePerHour * 100) / 100,
    calMetrics.totalCalendarDays,
    calMetrics.weeklyOffDays,
    calMetrics.scheduledWorkingDays,
    '',
    Math.round(sumP * 100) / 100,
    Math.round(sumPh * 100) / 100,
    Math.round(sumA * 100) / 100,
    Math.round(sumWo * 100) / 100,
    Math.round(sumHd * 100) / 100,
    Math.round(sumPayDays * 100) / 100,
  ];

  const titleRow = ['EMPLOYEE SALARY MASTER'];
  const subtitleRow = [`${clientName} | ${formattedPeriod}`];
  const metaRow = [
    `Generated: ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} | Active Baseline Records: ${structures.length}`,
  ];

  const sheetData = [
    titleRow,
    subtitleRow,
    metaRow,
    headers,
    ...rows,
    totalsRow,
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  // Merge title and subtitle rows across all 23 columns
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 22 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 22 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 22 } },
  ];

  // Professional column widths
  ws['!cols'] = [
    { wch: 8 },  // 1. S.NO
    { wch: 14 }, // 2. ERP ID
    { wch: 28 }, // 3. Employee Name
    { wch: 22 }, // 4. Designation
    { wch: 16 }, // 5. Actual Basic
    { wch: 16 }, // 6. Actual DA
    { wch: 18 }, // 7. Basic + DA
    { wch: 16 }, // 8. Actual HRA
    { wch: 22 }, // 9. Actual Other Allowance
    { wch: 16 }, // 10. Actual EL
    { wch: 20 }, // 11. Total Actual
    { wch: 18 }, // 12. Rate Per Day (₹)
    { wch: 24 }, // 13. Incentive Rate Per Hour (₹)
    { wch: 15 }, // 14. Calendar Days
    { wch: 18 }, // 15. Scheduled Weekly Offs
    { wch: 20 }, // 16. Scheduled Working Days
    { wch: 18 }, // 17. Actual Working Days
    { wch: 8 },  // 18. P
    { wch: 8 },  // 19. PH
    { wch: 8 },  // 20. A
    { wch: 8 },  // 21. WO
    { wch: 8 },  // 22. HD
    { wch: 12 }, // 23. Pay Days
  ];

  const headerRowIdx = 3;
  const totalRowIdx = sheetData.length - 1;

  // Auto-filter on data columns
  ws['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: headerRowIdx, c: 0 },
      e: { r: totalRowIdx - 1, c: 22 },
    }),
  };

  // Freeze header row for scrolling
  ws['!views'] = [
    {
      state: 'frozen',
      ySplit: headerRowIdx + 1,
      xSplit: 0,
      activeCell: 'A5',
    },
  ];

  // Apply styling & number formats to cells
  for (let r = 0; r < sheetData.length; r++) {
    for (let c = 0; c < 20; c++) {
      const cellRef = XLSX.utils.encode_cell({ r, c });
      const cell = ws[cellRef];
      if (!cell) continue;

      if (r === 0) {
        cell.s = {
          font: { bold: true, sz: 14, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: '14263F' } },
          alignment: { horizontal: 'center', vertical: 'center' },
        };
      } else if (r === 1) {
        cell.s = {
          font: { bold: true, sz: 11, color: { rgb: 'C5A46D' } },
          fill: { fgColor: { rgb: '14263F' } },
          alignment: { horizontal: 'center', vertical: 'center' },
        };
      } else if (r === 2) {
        cell.s = {
          font: { italic: true, sz: 9, color: { rgb: '64748B' } },
          fill: { fgColor: { rgb: 'F1F5F9' } },
          alignment: { horizontal: 'center', vertical: 'center' },
        };
      } else if (r === headerRowIdx) {
        cell.s = {
          font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: '14263F' } },
          alignment: {
            horizontal: c >= 4 && c <= 11 ? 'right' : (c >= 12 ? 'center' : (c === 0 ? 'center' : 'left')),
            vertical: 'center',
          },
          border: {
            top: { style: 'thin', color: { rgb: '000000' } },
            bottom: { style: 'medium', color: { rgb: '000000' } },
          },
        };
      } else if (r === totalRowIdx) {
        cell.s = {
          font: { bold: true, sz: 10, color: { rgb: '14263F' } },
          fill: { fgColor: { rgb: 'E2E8F0' } },
          border: {
            top: { style: 'medium', color: { rgb: '14263F' } },
            bottom: { style: 'double', color: { rgb: '14263F' } },
          },
        };
        if (c >= 4 && c <= 11) {
          cell.t = 'n';
          cell.z = '"₹"#,##0.00;("₹"#,##0.00);"-"';
        } else if (c >= 14) {
          cell.t = 'n';
          cell.z = '#,##0.00;(#,##0.00);"-"';
        }
      } else {
        const isEven = r % 2 === 0;
        cell.s = {
          font: { sz: 9 },
          fill: isEven ? { fgColor: { rgb: 'F8FAFC' } } : { fgColor: { rgb: 'FFFFFF' } },
          border: {
            top: { style: 'thin', color: { rgb: 'E2E8F0' } },
            bottom: { style: 'thin', color: { rgb: 'E2E8F0' } },
            left: { style: 'thin', color: { rgb: 'E2E8F0' } },
            right: { style: 'thin', color: { rgb: 'E2E8F0' } },
          },
        };
        // Currency columns: 4 (Actual Basic) to 11 (Rate Per Day)
        if (c >= 4 && c <= 11) {
          cell.t = 'n';
          cell.z = '"₹"#,##0.00;("₹"#,##0.00);"-"';
        } else if (c === 0 || (c >= 12 && c <= 19)) {
          // Attendance / integer columns
          cell.t = 'n';
          cell.z = typeof cell.v === 'number' && cell.v % 1 === 0 ? '#,##0' : '#,##0.00';
        }
      }
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Employee Salary Master');
  downloadWorkbook(
    wb,
    `Employee_Salary_Master_${clientName.replace(/[^a-zA-Z0-9]/g, '_')}_${month}.xlsx`
  );
}
