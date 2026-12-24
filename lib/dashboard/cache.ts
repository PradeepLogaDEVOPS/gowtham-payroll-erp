/**
 * Dashboard live statistics cache and real-time invalidation channel.
 */

export interface AttendanceOverviewStats {
  totalActiveEmployees: number;
  totalEligibleEmployees: number;
  totalCompanies: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyOffDays: number;
  paidLeaveDays: number;
  sickLeaveDays: number;
  casualLeaveDays: number;
  holidayDays: number;
  leaveWithoutPayDays: number;
  totalLeaveDays: number;
  unmarkedDays: number;
  totalPayableDays: number;
  totalOtHours: number;
  attendancePercentage: number;
  employeesWithPresent: number;
  employeesWithAbsent: number;
  employeesWithHalfDay: number;
  employeesWithWeeklyOff: number;
  employeesWithPaidLeave: number;
  employeesWithSickLeave: number;
  employeesWithCasualLeave: number;
  employeesWithHoliday: number;
  employeesWithLwp: number;
  employeesWithUnmarked: number;
}

export interface DailyAttendanceCardStats {
  selectedDate: string | null;
  presentCount: number;
  absentCount: number;
  halfDayCount: number;
  leaveCount: number;
  weeklyOffCount: number;
  holidayCount: number;
  markedCount: number;
  totalActiveEmployees: number;
  completionPercentage: number;
  isComplete: boolean;
}

export interface PayrollFinancialSummary {
  hasPayrollRun: boolean;
  isDraft: boolean;
  basicEarnings: number;
  daEarnings: number;
  hra: number;
  conveyance: number;
  otherAllowances: number;
  variableTransport: number;
  washingAllowance: number;
  grossEarnings: number;
  pfDeduction: number;
  esiDeduction: number;
  otherDeductions: number;
  totalDeductions: number;
  netPayable: number;
  applicableComponents: string[];
}

export interface PayrollWorkflowSummary {
  draftCount: number;
  draftAmount: number;
  pendingCount: number;
  pendingAmount: number;
  completedCount: number;
  completedAmount: number;
  payslipsGenerated: number;
  payslipsPending: number;
}

export interface EmployeeComplianceSummary {
  withSalaryStructure: number;
  missingSalaryStructure: number;
  pfApplicable: number;
  esiApplicable: number;
  attendanceExceptions: number;
  pendingPayrollProcessing: number;
}

export interface LiveStats {
  period: string;
  availablePeriods: string[];
  latestAttendanceDate: string | null;
  totalClients: number;
  activeClients: number;
  totalEmployees: number;
  activeEmployees: number;
  inactiveEmployees: number;
  employeesWithSalaryStructure: number;
  employeesMissingSalaryStructure: number;
  pendingPayrollRuns: number;
  attendanceMonths: number;
  payrollStatus: string | null;
  payrollRunCount: number;
  completedPayrollRuns?: number;
  draftPayrollRuns?: number;
  failedPayrollRuns?: number;
  cancelledPayrollRuns?: number;
  totalPayrollRunsAllPeriods?: number;
  totalCompletedRunsAllPeriods?: number;
  totalDraftRunsAllPeriods?: number;
  payrollEmployeeCount: number;
  totalGross: number; // in paise
  totalDeductions: number; // in paise
  totalNet: number; // in paise
  payslipsGenerated: number;
  payslipsEligible: number;
  payslipsPending: number;
  finalizedRuns: number;
  clients: { id: string; name: string; activeEmployeeCount: number }[];
  allClients: { id: string; name: string; status: string; activeEmployeeCount: number }[];
  dailyAttendance: DailyAttendanceCardStats;
  attendance?: AttendanceOverviewStats;
  financialSummary?: PayrollFinancialSummary;
  workflowSummary?: PayrollWorkflowSummary;
  complianceSummary?: EmployeeComplianceSummary;
}

const statsCache = new Map<string, { stats: LiveStats; timestamp: number }>();
const DASHBOARD_CACHE_TTL = 30_000;

function getCacheKey(period: string, clientId?: string | null, date?: string | null): string {
  return `${period}_${clientId || 'all'}_${date || 'latest'}`;
}

export function getCachedDashboardStats(
  period: string,
  clientId?: string | null,
  date?: string | null
): LiveStats | null {
  const key = getCacheKey(period, clientId, date);
  const entry = statsCache.get(key);
  if (entry && Date.now() - entry.timestamp < DASHBOARD_CACHE_TTL) {
    return entry.stats;
  }
  return null;
}

export function setCachedDashboardStats(
  period: string,
  stats: LiveStats,
  clientId?: string | null,
  date?: string | null
): void {
  const key = getCacheKey(period, clientId, date);
  statsCache.set(key, { stats, timestamp: Date.now() });
}

export function invalidateDashboardStatsCache(): void {
  statsCache.clear();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp:dashboard-invalidate'));
  }
}
