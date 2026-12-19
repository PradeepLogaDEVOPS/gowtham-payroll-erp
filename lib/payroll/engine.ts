import { localStore } from '@/lib/local/store';
import type {
  Employee,
  ClientCompany,
  SalaryStructureRecord,
  CompanySalaryPolicy,
  DailyAttendanceRecord,
  PayrollRunRecord,
  PayrollEmployeeRecord,
  PayslipRecord,
  SalaryComponentConfig,
} from '@/lib/types/domain';
import { getDaysInMonth, calculatePayableDays, getEmployeeMonthEligibility } from '@/lib/attendance/calculations';
import {
  calculateCentralizedPayroll,
  numberToIndianWords,
  applyRounding,
} from '@/lib/payroll/calculationService';

export { numberToIndianWords };

// ─────────────────────────────────────────────────────────────
// 2. Fetch Effective Salary Structure for Employee & Period
// ─────────────────────────────────────────────────────────────
export function getEffectiveSalaryStructure(
  companyId: string,
  employeeId: string,
  periodDate: string // e.g. "2026-11" or "2026-11-01"
): SalaryStructureRecord | null {
  const structuresCol = localStore.getCollection('salaryStructures');
  const allStructures = Object.values(structuresCol) as SalaryStructureRecord[];

  // Normalize period date to YYYY-MM-01 format for comparison
  const normalizedPeriod = periodDate.length === 7 ? `${periodDate}-01` : periodDate;

  // Filter structures matching employee and company
  const matches = allStructures.filter((s) => {
    if (s.employeeId !== employeeId) return false;
    // Allow matching company or global
    if (s.companyId && companyId && s.companyId !== companyId) return false;
    // Must be active
    if (s.status !== 'active') return false;

    // Check effective date boundaries
    const from = s.effectiveFrom || '1970-01-01';
    if (from > normalizedPeriod) return false;

    if (s.effectiveTo && s.effectiveTo < normalizedPeriod) return false;

    return true;
  });

  if (matches.length === 0) return null;

  // Pick the one with the highest version, then latest effectiveFrom
  matches.sort((a, b) => {
    if ((b.version || 1) !== (a.version || 1)) {
      return (b.version || 1) - (a.version || 1);
    }
    return (b.effectiveFrom || '').localeCompare(a.effectiveFrom || '');
  });

  return matches[0];
}

// ─────────────────────────────────────────────────────────────
// 3. Calculate Independent Employee Payroll
// ─────────────────────────────────────────────────────────────
export interface EmployeePayrollInput {
  employee: Employee;
  structure: SalaryStructureRecord | null;
  attendance: {
    totalDays: number;
    presentDays: number;
    halfDays: number;
    paidLeaves: number;
    absentDays: number;
    unpaidLeaves: number;
    holidays: number;
    weeklyOffs: number;
    payableDays?: number;
    otHours: number;
  };
  policy?: CompanySalaryPolicy | null;
  period: string; // "YYYY-MM"
}

export interface EmployeePayrollResult {
  status: 'valid' | 'warning' | 'error';
  message?: string;
  hasActiveStructure: boolean;
  structureSnapshot?: SalaryStructureRecord;
  fixedGross: number;
  earnedGross: number;
  totalDeductions: number;
  netPayable: number;
  netPayableWords: string;
  employerCost: number;
  attendance: {
    totalDays: number;
    presentDays: number;
    halfDays: number;
    paidLeaves: number;
    absentDays: number;
    unpaidLeaves: number;
    holidays: number;
    weeklyOffs: number;
    payableDays: number;
    otHours: number;
  };
  earningsBreakdown: Array<{
    code: string;
    name: string;
    fixedAmount: number;
    earnedAmount: number;
    formula?: string;
  }>;
  deductionsBreakdown: Array<{
    code: string;
    name: string;
    amount: number;
    isStatutory?: boolean;
  }>;
  employerContributionsBreakdown: Array<{
    code: string;
    name: string;
    amount: number;
  }>;
}

export function calculatePayrollForEmployee(input: EmployeePayrollInput): EmployeePayrollResult {
  const { employee, structure, attendance, policy, period } = input;

  const [yearStr, monthStr] = period.split('-');
  const year = parseInt(yearStr, 10) || new Date().getFullYear();
  const month = parseInt(monthStr, 10) || new Date().getMonth() + 1;
  const calendarDays = getDaysInMonth(year, month);

  // Fallback / standard attendance
  const totalDays = attendance.totalDays || calendarDays;
  const presentDays = attendance.presentDays || 0;
  const halfDays = attendance.halfDays || 0;
  const paidLeaves = attendance.paidLeaves || 0;
  const absentDays = attendance.absentDays || 0;
  const unpaidLeaves = attendance.unpaidLeaves || 0;
  const holidays = attendance.holidays || 0;
  const weeklyOffs = attendance.weeklyOffs || 0;
  const otHours = attendance.otHours || 0;

  // FINAL PAYABLE DAYS BUSINESS RULE:
  // Payable Days = Present Days + Public Holiday Days + (Half Days × 0.5)
  // Excludes: Weekly Off (WO), Absent (A), Leave Without Pay (LWP)
  const phDays = (attendance as any).publicHolidays || holidays;
  const coDays = (attendance as any).compensatoryOffs || 0;
  const clDays = (attendance as any).casualLeaves || 0;
  const calculatedPayableDays =
    attendance.payableDays !== undefined
      ? attendance.payableDays
      : calculatePayableDays({
          presentDays,
          compensatoryOffs: coDays,
          casualLeaves: clDays,
          publicHolidays: phDays,
          halfDays,
        });

  const attSummary = {
    totalDays,
    presentDays,
    halfDays,
    paidLeaves,
    absentDays,
    unpaidLeaves,
    holidays,
    weeklyOffs,
    payableDays: calculatedPayableDays,
    otHours,
  };

  if (!structure) {
    return {
      status: 'error',
      message: 'Cannot process payroll - Salary structure missing',
      hasActiveStructure: false,
      fixedGross: 0,
      earnedGross: 0,
      totalDeductions: 0,
      netPayable: 0,
      netPayableWords: 'Rupees Zero Only',
      employerCost: 0,
      attendance: attSummary,
      earningsBreakdown: [],
      deductionsBreakdown: [],
      employerContributionsBreakdown: [],
    };
  }

  const centralRes = calculateCentralizedPayroll({
    companyId: employee?.currentClientId || structure.companyId || 'company_default',
    employeeId: employee?.id || structure.employeeId || 'emp_default',
    period,
    structure,
    attendance: {
      ...attendance,
      totalDays,
      presentDays,
      halfDays,
      paidLeaves,
      absentDays,
      unpaidLeaves,
      holidays,
      weeklyOffs,
      payableDays: calculatedPayableDays,
      otHours,
    },
    policy,
    employee,
    employeeOverrides: policy?.employeeOverrides?.[employee?.id || ''],
  });

  return {
    status: centralRes.status,
    message: centralRes.errors.length > 0 ? centralRes.errors.join('; ') : centralRes.warnings.join('; ') || undefined,
    hasActiveStructure: true,
    structureSnapshot: structure,
    fixedGross: centralRes.fixedGross,
    earnedGross: centralRes.earnedGross,
    totalDeductions: centralRes.totalDeductions,
    netPayable: centralRes.netPayable,
    netPayableWords: centralRes.netPayableWords,
    employerCost: centralRes.employerCost,
    attendance: attSummary,
    earningsBreakdown: centralRes.earningsBreakdown.map((e) => ({
      code: e.code,
      name: e.name,
      fixedAmount: e.fixedAmount,
      earnedAmount: e.earnedAmount,
      formula: e.formula,
    })),
    deductionsBreakdown: centralRes.deductionsBreakdown.map((d) => ({
      code: d.code,
      name: d.name,
      amount: d.earnedAmount,
      isStatutory: d.isStatutory,
    })),
    employerContributionsBreakdown: centralRes.employerContributionsBreakdown.map((emp) => ({
      code: emp.code,
      name: emp.name,
      amount: emp.earnedAmount,
    })),
  };
}

// ─────────────────────────────────────────────────────────────
// 4. Create Draft Payroll Run
// ─────────────────────────────────────────────────────────────
export function createPayrollRun(
  companyId: string,
  period: string, // YYYY-MM
  userEmail: string = 'admin@gowtham.local'
): PayrollRunRecord {
  const now = new Date().toISOString();
  const runId = `run_${companyId}_${period}_${Date.now()}`;

  // Get Company
  const company = localStore.getDoc('clientCompanies', companyId) as ClientCompany | null;
  const companyName = company ? company.name : 'Unknown Company';

  // Get daily attendance records for this month first (Attendance Excel drives monthly participation)
  const dailyCol = localStore.getCollection('dailyAttendance');
  const allDaily = Object.values(dailyCol) as DailyAttendanceRecord[];
  const periodDaily = allDaily.filter(
    (d) => d.companyId === companyId && d.date && d.date.startsWith(period)
  );

  // Aggregate attendance by employee
  const attByEmp = new Map<string, {
    presentDays: number;
    halfDays: number;
    paidLeaves: number;
    absentDays: number;
    unpaidLeaves: number;
    holidays: number;
    weeklyOffs: number;
    otHours: number;
    recordedDays: number;
  }>();

  for (const d of periodDaily) {
    const cur = attByEmp.get(d.employeeId) || {
      presentDays: 0,
      halfDays: 0,
      paidLeaves: 0,
      absentDays: 0,
      unpaidLeaves: 0,
      holidays: 0,
      weeklyOffs: 0,
      otHours: 0,
      recordedDays: 0,
    };
    cur.recordedDays += 1;
    cur.otHours += d.otHours || 0;

    switch (d.status) {
      case 'P':
        cur.presentDays += 1;
        break;
      case 'HD':
        cur.halfDays += 1;
        break;
      case 'WO':
        cur.weeklyOffs += 1;
        break;
      case 'CO':
        cur.presentDays += 1;
        (cur as any).compensatoryOffs = ((cur as any).compensatoryOffs || 0) + 1;
        break;
      case 'CL':
        cur.presentDays += 1;
        cur.paidLeaves += 1;
        break;
      case 'PL':
      case 'SL':
        cur.paidLeaves += 1;
        break;
      case 'H':
      case 'PH':
      case 'NH':
        cur.holidays += 1;
        break;
      case 'A':
        cur.absentDays += 1;
        break;
      case 'LWP':
        cur.unpaidLeaves += 1;
        break;
      default:
        break;
    }
    attByEmp.set(d.employeeId, cur);
  }

  // Include only employees belonging to company who appear in this month's attendance
  const empCol = localStore.getCollection('employees');
  const allEmployees = Object.values(empCol) as Employee[];
  const activeEmployees = allEmployees.filter((e) => {
    if (e.currentClientId !== companyId && companyId) return false;
    const att = attByEmp.get(e.id);
    return Boolean(att && att.recordedDays > 0);
  });

  // Get Policy
  const policyCol = localStore.getCollection('companySalaryPolicies');
  const policy = Object.values(policyCol).find((p: any) => p.companyId === companyId) as
    | CompanySalaryPolicy
    | undefined;

  const [yearStr, monthStr] = period.split('-');
  const daysInMonth = getDaysInMonth(parseInt(yearStr, 10), parseInt(monthStr, 10));

  // Pre-index active salary structures upfront for instant O(1) lookups during 3,000+ employee runs
  const structuresCol = localStore.getCollection('salaryStructures');
  const allStructures = Object.values(structuresCol) as SalaryStructureRecord[];
  const normalizedPeriod = period.length === 7 ? `${period}-01` : period;
  const structureByEmp = new Map<string, SalaryStructureRecord>();

  for (const s of allStructures) {
    if (s.status !== 'active') continue;
    if (s.companyId && companyId && s.companyId !== companyId) continue;
    const from = s.effectiveFrom || '1970-01-01';
    if (from > normalizedPeriod) continue;
    if (s.effectiveTo && s.effectiveTo < normalizedPeriod) continue;

    const existing = structureByEmp.get(s.employeeId);
    if (!existing) {
      structureByEmp.set(s.employeeId, s);
    } else {
      const existingVer = existing.version || 1;
      const currentVer = s.version || 1;
      if (currentVer > existingVer || (currentVer === existingVer && (s.effectiveFrom || '') > (existing.effectiveFrom || ''))) {
        structureByEmp.set(s.employeeId, s);
      }
    }
  }

  const records: PayrollEmployeeRecord[] = [];
  const structuresSnapshot: Record<string, SalaryStructureRecord> = {};

  let totalGross = 0;
  let totalEarnedGross = 0;
  let totalDeductions = 0;
  let totalNetPayable = 0;
  let totalEmployerCost = 0;
  let warningCount = 0;
  let errorCount = 0;

  for (const emp of activeEmployees) {
    const structure = structureByEmp.get(emp.id) || null;

    // Attendance data
    const empAtt = attByEmp.get(emp.id);
    const attendanceInput = empAtt
      ? {
          totalDays: daysInMonth,
          presentDays: empAtt.presentDays,
          halfDays: empAtt.halfDays,
          paidLeaves: empAtt.paidLeaves,
          absentDays: empAtt.absentDays,
          unpaidLeaves: empAtt.unpaidLeaves,
          holidays: empAtt.holidays,
          weeklyOffs: empAtt.weeklyOffs,
          otHours: empAtt.otHours,
        }
      : {
          // Default to full working month if no daily punches logged
          totalDays: daysInMonth,
          presentDays: 26,
          halfDays: 0,
          paidLeaves: 0,
          absentDays: 0,
          unpaidLeaves: 0,
          holidays: 0,
          weeklyOffs: 4,
          otHours: 0,
        };

    const calcResult = calculatePayrollForEmployee({
      employee: emp,
      structure,
      attendance: attendanceInput,
      policy,
      period,
    });

    if (calcResult.status === 'error') {
      errorCount++;
    } else if (calcResult.status === 'warning') {
      warningCount++;
    }

    if (structure) {
      structuresSnapshot[emp.id] = structuredClone(structure);
    }

    records.push({
      employeeId: emp.id,
      employeeCode: emp.employeeCode || emp.oldCode || '',
      employeeName: emp.name || emp.employeeName || '',
      department: emp.department || 'General',
      designation: emp.designation || 'Staff',
      hasActiveStructure: calcResult.hasActiveStructure,
      structureId: structure?.id,
      structureSnapshot: structure || undefined,
      fixedGross: calcResult.fixedGross,
      earnedGross: calcResult.earnedGross,
      totalDeductions: calcResult.totalDeductions,
      netPayable: calcResult.netPayable,
      employerCost: calcResult.employerCost,
      attendance: calcResult.attendance,
      status: calcResult.status,
      message: calcResult.message,
    });

    totalGross += calcResult.fixedGross;
    totalEarnedGross += calcResult.earnedGross;
    totalDeductions += calcResult.totalDeductions;
    totalNetPayable += calcResult.netPayable;
    totalEmployerCost += calcResult.employerCost;
  }

  const runRecord: PayrollRunRecord = {
    id: runId,
    payrollPeriod: period,
    companyId,
    companyName,
    status: 'draft',
    totalGross: Math.round(totalGross * 100) / 100,
    totalEarnedGross: Math.round(totalEarnedGross * 100) / 100,
    totalDeductions: Math.round(totalDeductions * 100) / 100,
    totalNetPayable: Math.round(totalNetPayable * 100) / 100,
    totalEmployerCost: Math.round(totalEmployerCost * 100) / 100,
    employeeCount: activeEmployees.length,
    processedCount: activeEmployees.length - errorCount,
    warningCount,
    errorCount,
    records,
    structuresSnapshot,
    createdAt: now,
    createdBy: userEmail,
    updatedAt: now,
    updatedBy: userEmail,
  };

  localStore.setDoc('payrollRuns', runId, runRecord);
  return runRecord;
}

// ─────────────────────────────────────────────────────────────
// 5. Finalize Payroll Run & Generate Payslips (Immutable Locking)
// ─────────────────────────────────────────────────────────────
export function finalizePayrollRun(
  payrollRunId: string,
  userEmail: string = 'admin@gowtham.local'
): { run: PayrollRunRecord; payslips: PayslipRecord[] } {
  const existing = localStore.getDoc('payrollRuns', payrollRunId) as PayrollRunRecord | null;
  if (!existing) {
    throw new Error(`Payroll run ${payrollRunId} not found.`);
  }

  if (existing.status === 'finalized' || existing.status === 'locked') {
    throw new Error(`Payroll run ${payrollRunId} is already finalized.`);
  }

  const now = new Date().toISOString();
  const company = localStore.getDoc('clientCompanies', existing.companyId) as ClientCompany | null;
  const companyName = company ? company.name : existing.companyName;

  // Pre-load employees map for instant O(1) profile lookups
  const empCol = localStore.getCollection('employees');
  const empById = new Map<string, Employee>();
  for (const [id, e] of Object.entries(empCol)) {
    empById.set(id, e as Employee);
  }

  const generatedPayslips: PayslipRecord[] = [];
  const updatedRecords: PayrollEmployeeRecord[] = [];
  const payslipBatchItems: Array<{ id: string; data: PayslipRecord }> = [];

  for (const rec of existing.records) {
    if (!rec.hasActiveStructure || rec.status === 'error') {
      updatedRecords.push(rec);
      continue;
    }

    // Freeze the exact salary structure active for this run
    const structureSnapshot = rec.structureSnapshot || existing.structuresSnapshot[rec.employeeId];
    if (!structureSnapshot) {
      updatedRecords.push(rec);
      continue;
    }

    const emp = empById.get(rec.employeeId) || null;
    const payslipId = `ps_${existing.payrollPeriod}_${rec.employeeCode}_${Date.now()}`;

    // Recalculate full breakdown
    const fullCalc = calculatePayrollForEmployee({
      employee: emp || ({
        id: rec.employeeId,
        employeeCode: rec.employeeCode,
        name: rec.employeeName,
      } as any),
      structure: structureSnapshot,
      attendance: rec.attendance,
      period: existing.payrollPeriod,
    });

    const payslip: PayslipRecord = {
      id: payslipId,
      payrollRunId: existing.id,
      payrollPeriod: existing.payrollPeriod,
      companyId: existing.companyId,
      companyName,
      employeeId: rec.employeeId,
      employeeCode: rec.employeeCode,
      employeeName: rec.employeeName,
      designation: rec.designation,
      department: rec.department,
      uan: emp?.uan || emp?.uanNo || '',
      esicNo: emp?.esiNumber || emp?.esiNo || '',
      panNumber: emp?.pan || emp?.panNo || '',
      bankName: emp?.bankName || emp?.bank?.bankName || '',
      bankAccountNo: emp?.bankAccountNo || (emp?.bank ? `****${emp.bank.accountNumberLast4}` : ''),
      ifscCode: emp?.ifscCode || emp?.bank?.ifsc || '',
      paymentMode: 'Bank Transfer',
      attendanceSummary: fullCalc.attendance,
      salaryStructureSnapshot: structuredClone(structureSnapshot), // Immutable snapshot!
      earnings: fullCalc.earningsBreakdown,
      deductions: fullCalc.deductionsBreakdown,
      employerContributions: fullCalc.employerContributionsBreakdown,
      grossSalary: fullCalc.fixedGross,
      earnedGross: fullCalc.earnedGross,
      totalDeductions: fullCalc.totalDeductions,
      netPayable: fullCalc.netPayable,
      netPayableWords: fullCalc.netPayableWords,
      employerCost: fullCalc.employerCost,
      status: 'finalized',
      generatedAt: now,
      generatedBy: userEmail,
      finalizedAt: now,
    };

    payslipBatchItems.push({ id: payslipId, data: payslip });
    generatedPayslips.push(payslip);

    updatedRecords.push({
      ...rec,
      payslipId,
    });
  }

  // Persist all generated payslips in a single atomic batch
  if (payslipBatchItems.length > 0) {
    localStore.setBatchDocs('payslips', payslipBatchItems);
  }

  const finalizedRun: PayrollRunRecord = {
    ...existing,
    status: 'finalized',
    records: updatedRecords,
    finalizedAt: now,
    finalizedBy: userEmail,
    updatedAt: now,
    updatedBy: userEmail,
  };

  localStore.setDoc('payrollRuns', payrollRunId, finalizedRun);

  // Audit log
  const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  localStore.setDoc('auditLogs', auditId, {
    id: auditId,
    userId: userEmail,
    userEmail,
    action: 'PAYROLL_FINALIZED',
    module: 'payroll',
    recordId: payrollRunId,
    clientId: existing.companyId,
    timestamp: now,
    previousValue: { status: existing.status },
    newValue: { status: 'finalized', employeeCount: existing.employeeCount },
    reason: `Finalized payroll for ${existing.companyName} - ${existing.payrollPeriod}`,
  });

  return { run: finalizedRun, payslips: generatedPayslips };
}

// ─────────────────────────────────────────────────────────────
// 6. Get All Payroll Runs & Single Payslip
// ─────────────────────────────────────────────────────────────
export function getAllPayrollRuns(companyId?: string): PayrollRunRecord[] {
  const runCol = localStore.getCollection('payrollRuns');
  const allRuns = Object.values(runCol) as PayrollRunRecord[];

  let filtered = allRuns;
  if (companyId && companyId !== 'all') {
    filtered = allRuns.filter((r) => r.companyId === companyId);
  }

  // Sort by created descending
  return filtered.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function getPayslipsForRun(payrollRunId: string): PayslipRecord[] {
  const payslipsCol = localStore.getCollection('payslips');
  const all = Object.values(payslipsCol) as PayslipRecord[];
  return all.filter((p) => p.payrollRunId === payrollRunId);
}

export function getPayslipById(payslipId: string): PayslipRecord | null {
  return (localStore.getDoc('payslips', payslipId) as PayslipRecord | null) || null;
}
