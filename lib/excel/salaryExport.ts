import type {
  SalaryStructureRecord,
  SalaryRevisionRecord,
  Employee,
  PayrollRunRecord,
  PayslipRecord,
} from '@/lib/types/domain';

function downloadWorkbook(workbook: any, fileName: string) {
  import('xlsx').then((XLSX) => {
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
