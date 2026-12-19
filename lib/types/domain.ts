export interface TimestampLike {
  seconds?: number;
  nanoseconds?: number;
  toDate?: () => Date;
  toMillis?: () => number;
}
export type Timestamp = TimestampLike | string | Date;

export const TIMEZONE = 'Asia/Kolkata' as const;

export type UserRole =
  | 'superAdmin'
  | 'admin'
  | 'clientManager'
  | 'hrStaff'
  | 'payrollStaff'
  | 'viewer';

export type RecordStatus = 'active' | 'inactive' | 'resigned' | 'relieved' | 'archived';

export type PayrollRunStatus =
  | 'draft'
  | 'processing'
  | 'validationRequired'
  | 'readyForReview'
  | 'finalized'
  | 'locked'
  | 'cancelled';

/** Attendance codes for Gowtham Enterprises Manpower Management */
export type AttendanceCode =
  | 'UNMARKED' // Attendance not marked yet (default)
  | 'P'   // Present
  | 'A'   // Absent
  | 'HD'  // Half Day
  | 'WO'  // Weekly Off
  | 'PL'  // Paid Leave
  | 'SL'  // Sick Leave
  | 'CL'  // Casual Leave
  | 'L'   // General Leave
  | 'H'   // Holiday
  | 'LWP' // Leave Without Pay
  | 'PH'  // Public Holiday (backward compatibility)
  | 'NH'  // National Holiday
  | 'FH'  // Festival Holiday
  | 'CHD' // Compensatory Holiday (0.5 Present Day)
  | 'CO'; // Compensatory Off (backward compatibility)

export interface DailyAttendanceRecord extends AuditFields {
  id: string;
  slNo?: number;
  employeeId: string;
  employeeCode: string;
  oldCode?: string;
  employeeName: string;
  companyId: string;
  companyName: string;
  department: string;
  designation: string;
  location?: string;
  date: string; // YYYY-MM-DD
  status: AttendanceCode;
  inTime?: string; // HH:mm or hh:mm a
  outTime?: string; // HH:mm or hh:mm a
  isNextDay?: boolean; // overnight shift (+1 day)
  breakMinutes?: number; // Break duration in minutes
  shift?: string; // Shift name e.g. 'General', 'Night'
  workingHours: number; // Net working hours e.g. 9.0
  regularHours?: number; // Regular working hours e.g. 8.0
  otHours: number; // Calculated OT hours e.g. 1.0
  approvedOtHours?: number; // Approved OT hours
  remarks?: string;
}

export interface AttendanceCorrection extends AuditFields {
  id: string;
  attendanceId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  companyId: string;
  companyName: string;
  date: string; // YYYY-MM-DD
  oldStatus: AttendanceCode;
  newStatus: AttendanceCode;
  oldInTime?: string;
  newInTime?: string;
  oldOutTime?: string;
  newOutTime?: string;
  oldIsNextDay?: boolean;
  newIsNextDay?: boolean;
  oldBreakMinutes?: number;
  newBreakMinutes?: number;
  oldShift?: string;
  newShift?: string;
  oldWorkingHours?: number;
  newWorkingHours?: number;
  oldRegularHours?: number;
  newRegularHours?: number;
  oldOtHours?: number;
  newOtHours?: number;
  oldApprovedOtHours?: number;
  newApprovedOtHours?: number;
  reason: string;
  changedBy: string;
  changedAt: string; // ISO timestamp
}

export interface MonthlyEmployeeAttendance {
  employeeId: string;
  employeeCode: string;
  oldCode?: string;
  employeeName: string;
  companyId: string;
  companyName: string;
  department: string;
  designation: string;
  location?: string;
  status: RecordStatus;
  month: number;
  year: number;
  period: string; // YYYY-MM
  totalWorkingDays?: number; // Present + PH + NH + CO + Half Days * 0.5
  scheduledWorkingDays?: number; // Scheduled Working Days = Total Calendar Days − Scheduled Weekly Offs
  scheduledWeeklyOffDays?: number; // Scheduled Weekly Off Days based on work calendar
  purePresentDays?: number; // Raw 'P' day count
  presentDays: number;
  publicHolidays?: number; // PH (1.0 Working Day)
  nationalHolidays?: number; // NH (1.0 Present Day)
  festivalHolidays?: number; // FH (1.0 Present Day)
  compensatoryHolidays?: number; // CHD (0.5 Present Day)
  compensatoryOffs?: number; // CO (1.0 Working Day)
  absentDays: number;
  halfDays: number;
  paidLeave: number;
  sickLeave: number;
  casualLeave: number;
  generalLeaves?: number; // L (General Leave)
  leaveDays?: number; // Combined PL + SL + CL + LWP + L
  weeklyOff: number;
  holidays: number;
  leaveWithoutPay: number;
  totalWorkingHours?: number;
  totalRegularHours?: number;
  otHours: number; // Calculated OT hours
  totalCalculatedOtHours?: number;
  totalApprovedOtHours?: number;
  lateArrivals?: number;
  earlyDepartures?: number;
  totalCalendarDays: number;
  totalPayableDays: number;
  missingDays: number;
  dailyStatuses: Record<string, AttendanceCode>;
  dailyRecords: Record<string, DailyAttendanceRecord>;
}

export interface CompanyAttendanceSummary {
  companyId: string;
  companyName: string;
  companyCode: string;
  totalEmployees: number;
  activeEmployees: number;
  totalPresentDays: number;
  totalAbsentDays: number;
  totalHalfDays: number;
  totalLeaveDays: number;
  totalWeeklyOffDays?: number;
  totalOTHours: number;
  averageAttendanceRate: number; // percentage (0-100)
}

export interface AttendanceDashboardKPIs {
  totalCompanies: number;
  totalActiveEmployees: number;
  presentToday: number;
  absentToday: number;
  halfDayToday: number;
  onLeaveToday: number;
  weeklyOffToday: number;
  unmarkedToday: number;
  weeklyAttendanceRate: number;
  weeklyPresentDays: number;
  weeklyTotalDays: number;
  monthlyAttendanceRate: number;
  monthlyTotalWorkdays: number;
  monthlyPayableDays: number;
}

export interface AuditFields {
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  createdBy: string | null;
  updatedBy: string | null;
}

export interface UserDoc extends AuditFields {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  assignedClientIds: string[];
  isActive: boolean;
  mfaEnabled: boolean;
}

export interface ClientCompany extends AuditFields {
  id: string;
  name: string;
  code: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  contractStartDate: string | null;
  contractEndDate: string | null;
  billingDetails: string;
  status: 'active' | 'inactive';
  defaultPfApplicable?: 0 | 1 | null;
  defaultEsiApplicable?: 0 | 1 | null;
  employeeCount: number;
  activeEmployeeCount: number;
}

export interface BankDetails {
  accountHolderName: string;
  accountNumberLast4: string;
  ifsc: string;
  bankName: string;
}

export interface Employee extends AuditFields {
  id: string;
  // 36 Client Employee Master Fields
  slNo?: number;
  employeeCode: string; // Employee ID (unique)
  employeeId?: string;
  oldCode?: string;
  currentClientId: string; // Company ID
  currentClientName: string; // Company Name
  name: string; // Employee Name
  employeeName?: string;
  gender: 'male' | 'female' | 'other' | '';
  dateOfBirth: string | null; // DOB
  dob?: string | null;
  dateOfJoining: string | null; // DOJ
  doj?: string | null;
  joiningDate?: string | null;
  fatherName: string;
  husbandName: string;
  designation: string;
  department: string;
  workLocation: string; // Location
  location?: string;
  status: RecordStatus;
  actualGrossSalary?: number | string | null;
  noticeGivenDate?: string | null;
  spotResignationDate?: string | null;
  relievingDate?: string | null;
  yearAndMonthCompleted?: string | null;
  reasonForLeaving?: string | null;
  qualification?: string | null;
  mobile: string;
  email?: string | null;
  pan: string; // PAN No
  panNo?: string;
  aadharCard?: string | null; // AADHAR CARD
  bloodGroup?: string | null;
  bankAccountNo?: string | null;
  ifscCode?: string | null;
  bankName?: string | null;
  esiNumber: string; // ESI No
  esiNo?: string;
  uan: string; // UAN No
  uanNo?: string;
  pfNo?: string | null;
  pfApplicable?: 0 | 1 | null;
  esiApplicable?: 0 | 1 | null;
  presentAddress?: string | null;
  permanentAddress?: string | null;
  address: string;
  reportingHead?: string | null;
  remarks?: string | null;

  bank: BankDetails | null;
  currentSalaryStructureId: string | null;
}

export interface EmployeeAssignment extends AuditFields {
  id: string;
  employeeId: string;
  clientId: string;
  clientName: string;
  workLocation: string;
  startDate: string;
  endDate: string | null;
  reason: string;
  transferredBy: string | null;
}

export type MoneyPaise = number;

export interface SalaryComponentDef {
  code: string;
  label: string;
  kind: 'earning' | 'deduction' | 'employer';
  calculation: 'fixed' | 'percentOf' | 'ruleEngine';
  amountPaise?: MoneyPaise;
  percent?: number;
  percentOf?: string;
  /** CLIENT CONFIRMATION: statutory rules must be configured, not hardcoded. */
  statutoryRuleId?: string | null;
}

// ─────────────────────────────────────────────────────────
// Salary Structure Management Domain Types
// ─────────────────────────────────────────────────────────

export type SalaryType =
  | 'monthly_fixed'
  | 'daily_wage'
  | 'hourly_wage'
  | 'monthly_rate'
  | 'custom';

export type SalaryStructureStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'active'
  | 'rejected'
  | 'inactive'
  | 'superseded';

export type SalaryComponentCategory =
  | 'earning'
  | 'deduction'
  | 'employer_contribution';

export type SalaryComponentCalcType = 'fixed' | 'percentage' | 'formula';
export type GrossCalculationMode = 'component_driven' | 'fixed_target';

export interface SalaryComponentConfig {
  id: string;
  code: string;
  name: string;
  category: SalaryComponentCategory;
  calculationType: SalaryComponentCalcType;
  amount: number; // in INR
  calculatedAmount?: number; // evaluated amount
  percentage: number; // percentage value e.g. 12
  baseComponentCode: string; // 'BASIC', 'GROSS', 'BASIC_DA', or another component code
  formulaExpression?: string;
  formulaApprovedBy?: string | null;
  formulaApprovedAt?: string | null;
  isAttendanceDependent: boolean;
  isIncludedInGross: boolean; // whether included in Gross Salary
  isTaxable: boolean;
  minLimit?: number;
  maxLimit?: number;
  isStatutory?: boolean;
  statutoryEligibility?: {
    enabled: boolean;
    wageCeiling?: number;
    applyCeilingCap?: boolean;
  };
  manualAdjustmentReason?: string;
  isActive: boolean;
  sortOrder?: number;
}

export interface EmployeePayrollOverride {
  employeeId: string;
  dailyRate?: number;
  hourlyRate?: number;
  customDivisor?: number;
  otHourlyRate?: number;
  ptExempt?: boolean;
  pfExempt?: boolean;
  esiExempt?: boolean;
  fixedIncentive?: number;
  fixedAdvanceRecovery?: number;
  fixedLoanDeduction?: number;
  fixedCanteenDeduction?: number;
  fixedUniformDeduction?: number;
  notes?: string;
}

export type RoundingMethod = 'nearest' | 'floor' | 'ceil' | 'exact_paise';

export interface CompanySalaryPolicy {
  id: string;
  companyId: string;
  companyName: string;
  standardWorkDaysPerMonth: number; // e.g. 26 or 30
  payableDayFormula: 'calendar_days' | 'standard_26' | 'standard_30' | 'working_days_only' | 'custom';
  salaryDivisorType?: 'calendar_days' | 'standard_26' | 'standard_30' | 'working_days_only' | 'custom';
  customDivisor?: number;
  roundingMethod?: RoundingMethod;
  dailyWageDivisor?: number;
  hourlyRateDivisorHours?: number; // default 8
  paidLeavePaid: boolean;
  sickLeavePaid: boolean;
  casualLeavePaid: boolean;
  weeklyOffPaid: boolean;
  holidayPaid: boolean;
  lwpDeducted: boolean;
  halfDayDeductionRatio: number; // 0.5
  otRateMultiplier: number; // 1.0, 1.5, 2.0
  otStandardHoursPerDay: number; // 8
  otCalculationBase?: 'BASIC' | 'BASIC_DA' | 'GROSS' | 'CUSTOM';
  otCustomFormula?: string;
  maxOtHoursMonth?: number;
  attendanceBonus?: {
    enabled: boolean;
    minPresentDays: number;
    amount: number;
    formula?: string;
  };
  incentiveConfig?: {
    enabled: boolean;
    formula?: string;
  };
  serviceCharge?: {
    enabled: boolean;
    percentage?: number;
    fixedAmount?: number;
    base?: 'gross' | 'net' | 'ctc';
  };
  uniformCost?: {
    employerCost?: number;
    employeeDeduction?: number;
  };
  otherEmployerCosts?: Array<{
    code: string;
    name: string;
    amount: number;
    isPercentage?: boolean;
    base?: string;
  }>;
  customAttendanceCodes?: Record<string, { label: string; payableRatio: number; isLeave: boolean }>;
  employeeOverrides?: Record<string, EmployeePayrollOverride>;
  pfWageCeiling: number; // 15000
  pfEmployeePercent: number; // 12
  pfEmployerPercent: number; // 12
  esiWageLimit: number; // 21000
  esiEmployeePercent: number; // 0.75
  esiEmployerPercent: number; // 3.25
  ptSlabs?: Array<{ minGross: number; maxGross: number; amount: number }>;
  updatedAt?: string | Timestamp;
  updatedBy?: string;
}

export interface SalaryStructureRecord {
  id: string;
  templateName?: string;
  companyId: string;
  companyName: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  department: string;
  designation: string;
  salaryType: SalaryType;
  baseRate: number; // monthly fixed gross or daily/hourly wage
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null; // YYYY-MM-DD
  earnings: SalaryComponentConfig[];
  deductions: SalaryComponentConfig[];
  employerContributions: SalaryComponentConfig[];
  basic?: number;
  da?: number;
  hra?: number;
  otherAllowance?: number;
  elWages?: number;
  totalActualEarnings?: number;
  ratePerDay?: number; // Separate reference daily wage rate (₹) - not part of total actual
  rate_per_day_paise?: number;
  incentiveRatePerHour?: number; // Separate reference hourly incentive rate (₹) - not part of total actual
  incentive_rate_per_hour_paise?: number;
  grossSalary: number; // Sum of applicable earnings
  grossCalculationMode?: GrossCalculationMode;
  targetGross?: number;
  targetGrossDifference?: number;
  totalDeductions: number; // Sum of employee deductions
  estimatedNetSalary: number; // Gross - Deductions
  employerCost: number; // Gross + Employer Contributions (CTC)
  status: SalaryStructureStatus;
  version: number;
  isTemplate?: boolean;
  policyId?: string;
  policyConfig?: Partial<CompanySalaryPolicy>;
  notes?: string;
  approvalNotes?: string;
  submittedBy?: string | null;
  submittedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  createdAt: string | Timestamp;
  updatedAt: string | Timestamp;
  createdBy: string;
  updatedBy: string;
}

export interface SalaryRevisionRecord {
  id: string;
  structureId: string;
  companyId: string;
  companyName: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  previousGrossSalary: number;
  newGrossSalary: number;
  previousNetSalary: number;
  newNetSalary: number;
  previousComponents: {
    earnings: SalaryComponentConfig[];
    deductions: SalaryComponentConfig[];
    employerContributions: SalaryComponentConfig[];
  };
  newComponents: {
    earnings: SalaryComponentConfig[];
    deductions: SalaryComponentConfig[];
    employerContributions: SalaryComponentConfig[];
  };
  effectiveDate: string;
  revisionReason: string;
  approvedBy: string;
  approvedAt: string;
  status: 'applied' | 'pending' | 'rejected';
  createdAt: string | Timestamp;
}

export interface SalaryApprovalHistoryRecord {
  id: string;
  structureId: string;
  fromStatus: SalaryStructureStatus;
  toStatus: SalaryStructureStatus;
  changedBy: string;
  changedAt: string;
  notes?: string;
}

export interface SalaryStructureKPIs {
  totalActiveEmployees: number;
  employeesWithStructure: number;
  employeesWithoutStructure: number;
  pendingApprovals: number;
  recentlyUpdated: number;
  totalMonthlyGross: number;
}

export type ComponentInputMethod =
  | 'fixed_master'
  | 'monthly_manual'
  | 'formula'
  | 'attendance'
  | 'recurring'
  | 'monthly_override';

export interface SalaryComponentDefinition {
  id: string;
  code: string;
  name: string;
  category: SalaryComponentCategory;
  inputMethod: ComponentInputMethod;
  isOverridable: boolean;
  description?: string;
  formulaText?: string;
  formulaDefinitionJson?: string;
  formulaDefinition?: any;
  clientScope?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  formulaVersion?: number;
  sortOrder: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ComponentFormulaVersionRecord {
  id: string;
  componentCode: string;
  version: number;
  formulaName: string;
  formulaText: string;
  formulaDefinitionJson: string;
  formulaDefinition?: any;
  clientScope?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  changeReason?: string;
  createdBy: string;
  createdAt: string;
}

export interface MonthlySalaryInput {
  id: string;
  month: string; // YYYY-MM
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  clientId: string;
  clientName: string;
  componentCode: string;
  componentName: string;
  masterAmount: number; // in INR
  overrideAmount: number; // in INR
  difference: number; // in INR
  hasOverride: boolean;
  remarks?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SalaryStructure extends AuditFields {
  id: string;
  name: string;
  clientId: string | null;
  components: SalaryComponentDef[];
  effectiveFrom: string;
  effectiveTo: string | null;
  status: 'active' | 'ended';
}

export interface AttendanceMonth extends AuditFields {
  id: string;
  clientId: string;
  employeeId: string;
  period: string;
  days: Record<string, AttendanceCode>;
  presentDays: number;
  absentDays: number;
  weeklyOffDays: number;
  holidayDays: number;
  halfDays: number;
  /** Derived from configured treatments — not assumed equal per code. */
  payableDays: number | null;
  locked: boolean;
}

export interface PayrollRun extends AuditFields {
  id: string;
  payrollPeriod: string;
  clientId: string | null;
  clientName: string | null;
  status: PayrollRunStatus;
  totalGross: MoneyPaise;
  totalDeductions: MoneyPaise;
  totalNetPayable: MoneyPaise;
  employeeCount: number;
  idempotencyKey: string;
  checkpointAfterEmployeeId: string | null;
}

export interface PayslipRecord {
  id: string;
  payrollRunId: string;
  payrollPeriod: string; // YYYY-MM
  companyId: string;
  companyName: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  designation: string;
  department: string;
  uan?: string;
  esicNo?: string;
  panNumber?: string;
  bankName?: string;
  bankAccountNo?: string;
  ifscCode?: string;
  paymentMode?: string;
  attendanceSummary: {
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
  salaryStructureSnapshot: SalaryStructureRecord;
  earnings: Array<{
    code: string;
    name: string;
    fixedAmount: number;
    earnedAmount: number;
    formula?: string;
  }>;
  deductions: Array<{
    code: string;
    name: string;
    amount: number;
    isStatutory?: boolean;
  }>;
  employerContributions: Array<{
    code: string;
    name: string;
    amount: number;
  }>;
  grossSalary: number; // monthly fixed
  earnedGross: number; // actual earned
  totalDeductions: number;
  netPayable: number;
  netPayableWords: string;
  employerCost: number;
  status: 'draft' | 'finalized' | 'paid';
  statusLabel?: string;
  isDraftPreview?: boolean;
  joiningDate?: string;
  generatedAt: string;
  generatedBy: string;
  finalizedAt?: string;
}

export interface PayrollEmployeeRecord {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  department: string;
  designation: string;
  hasActiveStructure: boolean;
  structureId?: string;
  structureSnapshot?: SalaryStructureRecord;
  fixedGross: number;
  earnedGross: number;
  totalDeductions: number;
  netPayable: number;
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
  status: 'valid' | 'warning' | 'error';
  message?: string;
  payslipId?: string;
}

export interface PayrollRunRecord {
  id: string;
  payrollPeriod: string; // YYYY-MM
  companyId: string;
  companyName: string;
  status: PayrollRunStatus;
  totalGross: number;
  totalEarnedGross: number;
  totalDeductions: number;
  totalNetPayable: number;
  totalEmployerCost: number;
  employeeCount: number;
  processedCount: number;
  warningCount: number;
  errorCount: number;
  records: PayrollEmployeeRecord[];
  structuresSnapshot: Record<string, SalaryStructureRecord>;
  finalizedAt?: string | null;
  finalizedBy?: string | null;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export type DashboardWidgetType =
  | 'clientCompanies'
  | 'activeEmployees'
  | 'pendingPayroll'
  | 'attendanceSummary'
  | 'currentPayroll'
  | 'employeesByClient'
  | 'recentActivity'
  | 'grossSalary'
  | 'totalDeductions'
  | 'netSalary'
  | 'payslipSummary';

export type DashboardWidgetSize = 'sm' | 'md' | 'lg';

export interface DashboardWidget {
  id: string;
  type: DashboardWidgetType;
  title: string;
  order: number;
  size: DashboardWidgetSize;
}

export interface DashboardLayout {
  id: string;
  widgets: DashboardWidget[];
  updatedAt: Timestamp | null;
  updatedBy: string | null;
}

export interface AuditLog {
  id: string;
  userId: string;
  userEmail: string;
  action: string;
  module: string;
  recordId: string;
  clientId: string | null;
  timestamp: Timestamp | null;
  previousValue: unknown;
  newValue: unknown;
  reason: string | null;
}

export interface DashboardStatsDoc {
  totalClients: number;
  activeClients: number;
  totalEmployees: number;
  activeEmployees: number;
  pendingPayrollRuns: number;
  currentPeriod: string;
  currentPeriodStatus: PayrollRunStatus | null;
  totalGross: MoneyPaise;
  totalDeductions: MoneyPaise;
  totalNetPayable: MoneyPaise;
  attendancePresent: number;
  attendanceAbsent: number;
  updatedAt: Timestamp | null;
}

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidget[] = [
  { id: 'w-clients', type: 'clientCompanies', title: 'Client Companies', order: 0, size: 'sm' },
  { id: 'w-employees', type: 'activeEmployees', title: 'Employee Summary', order: 1, size: 'sm' },
  { id: 'w-attendance', type: 'attendanceSummary', title: 'Attendance Summary', order: 2, size: 'sm' },
  { id: 'w-pending', type: 'pendingPayroll', title: 'Pending Payroll Actions', order: 3, size: 'sm' },
  { id: 'w-payroll', type: 'currentPayroll', title: 'Payroll Overview', order: 4, size: 'lg' },
  { id: 'w-payslips', type: 'payslipSummary', title: 'Payslip Generation Summary', order: 5, size: 'md' },
  { id: 'w-by-client', type: 'employeesByClient', title: 'Employees by Client', order: 6, size: 'md' },
  { id: 'w-activity', type: 'recentActivity', title: 'Recent Payroll Activity', order: 7, size: 'lg' },
];

export const WIDGET_TYPE_OPTIONS: { type: DashboardWidgetType; label: string }[] = [
  { type: 'clientCompanies', label: 'Client companies' },
  { type: 'activeEmployees', label: 'Employee summary' },
  { type: 'pendingPayroll', label: 'Pending payroll actions' },
  { type: 'attendanceSummary', label: 'Attendance summary' },
  { type: 'currentPayroll', label: 'Payroll overview' },
  { type: 'payslipSummary', label: 'Payslip generation summary' },
  { type: 'grossSalary', label: 'Total gross salary' },
  { type: 'totalDeductions', label: 'Total deductions' },
  { type: 'netSalary', label: 'Total net salary' },
  { type: 'employeesByClient', label: 'Employees by client' },
  { type: 'recentActivity', label: 'Recent payroll activity' },
];

// ── Import / Export Jobs ─────────────────────────────────────────

export type ImportJobStatus =
  | 'pending'
  | 'parsing'
  | 'validating'
  | 'importing'
  | 'completed'
  | 'completedWithErrors'
  | 'failed';

export interface ImportError {
  row: number;
  column: string;
  message: string;
}

export interface ImportJob {
  id: string;
  type: 'employees' | 'attendance';
  status: ImportJobStatus;
  fileName: string;
  totalRows: number;
  validRows: number;
  importedRows: number;
  errors: ImportError[];
  startedAt: Timestamp | null;
  completedAt: Timestamp | null;
  createdBy: string;
  createdAt: Timestamp | null;
}

export interface ExportJob {
  id: string;
  type: 'employees' | 'payroll' | 'attendance';
  status: 'pending' | 'completed' | 'failed';
  fileName: string;
  storagePath: string | null;
  createdBy: string;
  createdAt: Timestamp | null;
  completedAt: Timestamp | null;
}
