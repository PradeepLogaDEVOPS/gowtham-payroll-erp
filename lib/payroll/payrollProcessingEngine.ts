import type { Client } from '@libsql/client';
import crypto from 'crypto';
import { getDatabaseClient, queryAll, queryOne, execute } from '../db/sqlite';
import {
  EarningsEngine,
  isEmployeeEligibleForPayrollPeriod,
  type EmployeeEarningsResult,
} from '../salary/earningsEngine';
import { ConflictError } from '../auth/serverAuth';
import {
  getEffectiveCentralStatutoryConfig,
  buildEffectivePayrollConfigSnapshot,
  type EffectivePayrollConfigSnapshot,
} from '@/lib/payroll/statutoryConfigService';
import {
  resolveEffectivePtConfig,
  evaluatePtSlabPaise,
  type PtSlabPaise,
} from './ptConfigService';
import {
  resolveEmployeeStatutoryApplicability,
  type ApplicabilitySource,
} from './applicability';

export interface PtSlab {
  min: number;
  max: number | null;
  amount: number;
}

export interface DaySlab {
  minDays: number;
  maxDays: number | null;
  amount: number;
}

export interface PayrollCompanyConfig {
  id: string;
  client_id: string;
  effective_from: string;
  effective_to: string | null;
  is_active: number;
  emp_pf_percent: number;
  emp_pf_base: string;
  emp_esi_percent: number;
  emp_esi_gross_limit_paise: number;
  emp_esi_base: string;
  pt_slabs_json: string;
  canteen_slabs_json: string;
  empr_pf_percent: number;
  empr_pf_cap_paise: number;
  empr_esi_percent: number;
  empr_esi_gross_limit_paise: number;
  service_charge_slabs_json: string;
  empr_uniform_min_days: number;
  empr_uniform_amount_paise: number;
  rounding_method: string;
}

export interface ManualDeductionInput {
  professionalTax?: number;
  canteen?: number;
  uniform?: number;
  advance?: number;
  room?: number;
  lwf?: number;
  employerLwf?: number;
  serviceCharge?: number;
  employerUniform?: number;
  canteenOverride?: number | null;
  canteenOverrideReason?: string | null;
  isConfirmed?: boolean;
  source?: string;
  reason?: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
}

export type PayrollEmployeeValidationStatus = 'Ready' | 'Warning' | 'Blocked';

export interface EmployeeDeductionStatuses {
  pf: 'Calculated' | 'Exempt' | 'Blocked' | 'Not Applicable' | 'Unconfigured';
  esi: 'Calculated' | 'Not Eligible' | 'Blocked' | 'Not Applicable' | 'Unconfigured';
  pt: 'Calculated' | 'Blocked';
  canteen: 'Calculated' | 'Overridden' | 'Blocked';
  uniform: 'Entered' | 'Confirmed Zero' | 'Pending Confirmation';
  advance: 'Entered' | 'Confirmed Zero' | 'Pending Confirmation';
  room: 'Entered' | 'Confirmed Zero' | 'Pending Confirmation';
  lwf: 'Entered' | 'Confirmed Zero' | 'Pending Confirmation';
}

export interface DeductionCompletionSummary {
  totalEmployees: number;
  earningsComplete: number;
  deductionsComplete: number;
  pendingConfirmations: number;
  validationErrors: number;
  netPayReady: number;
  incompleteEmployeeCodes: string[];
}

export interface ProcessedPayrollEmployeeRow {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  clientId: string;
  clientName: string;
  department: string;
  designation: string;
  structureId: string | null;
  period: string;

  // Attendance summary (read-only from Salary Structures / Attendance)
  scheduledWorkingDays: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyOffs: number;
  holidays: number;
  payableDays: number;
  otHours: number;

  // Section 1: Monthly Earnings (Single Source of Truth = Tab E)
  actualBasic?: number;
  actualDa?: number;
  actualBasicPlusDa?: number;
  actualHra?: number;
  actualOtherAllowance?: number;
  actualElWages?: number;
  actualConveyance?: number;
  actualVariableTransport?: number;
  actualWashingAllowance?: number;
  configuredComponents?: string[];
  paidLeaves?: number;
  bankAccountNo?: string | null;
  actualGross: number;
  earnedBasic: number;
  earnedDa: number;
  earnedBasicPlusDa: number;
  earnedHra: number;
  earnedOtherAllowance: number;
  earnedElWages: number;
  earnedConveyance?: number;
  earnedVariableTransport?: number;
  earnedWashingAllowance?: number;
  incentiveEarnings: number;
  attendanceBonus: number;
  bonus833: number;
  totalEarnings: number;

  // Section 2: Employee Deductions (AF..AO)
  empPf: number;
  empEsi: number;
  professionalTax: number;
  canteen: number;
  uniform: number;
  advance: number;
  room: number;
  lwf: number;
  totalDeductions: number;
  netPay: number;

  // Section 3: Employer Contributions & Total CTC (AP..AV)
  emprPf: number;
  emprEsi: number;
  emprLwf: number;
  employerTotal: number;
  serviceCharge: number;
  emprUniform: number;
  totalCtc: number;

  // Workflow & Deduction Completion
  earningsComplete: boolean;
  deductionsComplete: boolean;
  canteenOverridden: boolean;
  canteenOverrideReason: string | null;
  deductionStatuses: EmployeeDeductionStatuses;
  pendingDeductionReasons: string[];

  // Statutory Eligibility Applicability (persisted in snapshot_json for newly processed runs)
  pfApplicable?: boolean | null;
  esiApplicable?: boolean | null;
  pfApplicabilitySource?: ApplicabilitySource;
  esiApplicabilitySource?: ApplicabilitySource;

  // Validation
  validationStatus: PayrollEmployeeValidationStatus;
  validationMessages: string[];
}

function roundNearest(val: number): number {
  return Math.round(val);
}

function roundDecimal4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function evaluateAmountSlab(amount: number, slabs: PtSlab[]): number {
  for (const s of slabs) {
    const minOk = amount >= s.min;
    const maxOk = s.max === null || amount <= s.max;
    if (minOk && maxOk) return s.amount;
  }
  return 0;
}

function evaluateDaySlab(days: number, slabs: DaySlab[]): number {
  for (const s of slabs) {
    const minOk = days >= s.minDays;
    const maxOk = s.maxDays === null || days <= s.maxDays;
    if (minOk && maxOk) return s.amount;
  }
  return 0;
}

export interface ParsedCompanySlabs {
  ptSlabs: PtSlab[];
  ptSlabsPaise?: PtSlabPaise[];
  canteenSlabs: DaySlab[];
  serviceChargeSlabs: DaySlab[];
}

export function parseCompanySlabs(cfg: PayrollCompanyConfig): ParsedCompanySlabs {
  let ptSlabs: PtSlab[] = [];
  try {
    ptSlabs = JSON.parse(cfg.pt_slabs_json);
  } catch {}

  let canteenSlabs: DaySlab[] = [];
  try {
    canteenSlabs = JSON.parse(cfg.canteen_slabs_json);
  } catch {}

  let serviceChargeSlabs: DaySlab[] = [];
  try {
    serviceChargeSlabs = JSON.parse(cfg.service_charge_slabs_json);
  } catch {}

  return { ptSlabs, canteenSlabs, serviceChargeSlabs };
}

/**
 * Pure calculation for one employee row using validated Tab E earnings + company-specific config.
 * Never recalculates earnings components.
 */
export function calculatePayrollRowFromEarnings(
  e: Pick<
    EmployeeEarningsResult,
    | 'employeeId'
    | 'employeeCode'
    | 'employeeName'
    | 'clientId'
    | 'clientName'
    | 'department'
    | 'designation'
    | 'month'
    | 'scheduledWorkingDays'
    | 'presentDays'
    | 'absentDays'
    | 'halfDays'
    | 'weeklyOffs'
    | 'publicHolidays'
    | 'holidays'
    | 'payableDays'
    | 'otHours'
    | 'totalActualEarnings'
    | 'earnedBasic'
    | 'earnedDa'
    | 'earnedBasicPlusDa'
    | 'earnedHra'
    | 'earnedOtherAllowance'
    | 'earnedElWages'
    | 'earnedConveyance'
    | 'actualConveyance'
    | 'actualVariableTransport'
    | 'actualWashingAllowance'
    | 'earnedVariableTransport'
    | 'earnedWashingAllowance'
    | 'configuredComponents'
    | 'incentiveEarnings'
    | 'attendanceBonus'
    | 'bonus'
    | 'totalEarnings'
    | 'hasStructure'
    | 'hasAttendance'
  >,
  cfg: PayrollCompanyConfig | null,
  manual: ManualDeductionInput = {},
  structureId: string | null = null,
  preParsedSlabs?: ParsedCompanySlabs,
  configMissingReasons?: string[],
  applicability?: {
    pfApplicable: boolean | null;
    esiApplicable: boolean | null;
    pfSource: ApplicabilitySource;
    esiSource: ApplicabilitySource;
  }
): ProcessedPayrollEmployeeRow {
  const messages: string[] = [];
  let validationStatus: PayrollEmployeeValidationStatus = 'Ready';

  if (!cfg) {
    validationStatus = 'Blocked';
    if (configMissingReasons && configMissingReasons.length > 0) {
      messages.push(...configMissingReasons);
    } else {
      messages.push(`Missing payroll configuration for company ${e.clientName || e.clientId}.`);
    }
  }
  if (!e.hasStructure) {
    validationStatus = 'Blocked';
    messages.push('Salary Structure Missing');
  } else if (!e.hasAttendance) {
    validationStatus = 'Blocked';
    messages.push('Attendance Missing');
  }

  const manualPt = manual.professionalTax !== undefined && manual.professionalTax !== null ? Number(manual.professionalTax) : null;
  const manualCanteen = manual.canteen !== undefined && manual.canteen !== null ? Number(manual.canteen) : null;
  const uniform = Number(manual.uniform || 0);
  const advance = Number(manual.advance || 0);
  const room = Number(manual.room || 0);
  const lwf = Number(manual.lwf || 0);
  const employerLwf = Number(manual.employerLwf || 0);
  const manualServiceCharge =
    manual.serviceCharge !== undefined && manual.serviceCharge !== null ? Number(manual.serviceCharge) : null;
  const manualEmprUniform =
    manual.employerUniform !== undefined && manual.employerUniform !== null ? Number(manual.employerUniform) : null;

  if (
    (manualPt !== null && manualPt < 0) ||
    (manualCanteen !== null && manualCanteen < 0) ||
    uniform < 0 ||
    advance < 0 ||
    room < 0 ||
    lwf < 0 ||
    employerLwf < 0 ||
    (manualServiceCharge !== null && manualServiceCharge < 0) ||
    (manualEmprUniform !== null && manualEmprUniform < 0)
  ) {
    validationStatus = 'Blocked';
    messages.push('Negative deduction amounts are not permitted.');
  }

  // Strictly block any calculation if Salary Structure or Attendance is missing
  const isIneligible = !e.hasStructure || !e.hasAttendance;

  const paidDays = isIneligible ? 0 : Number(e.payableDays || 0);
  const actualGross = isIneligible ? 0 : Number(e.totalActualEarnings || 0);
  const earnedBasicPlusDa = isIneligible ? 0 : Number(e.earnedBasicPlusDa || (e.earnedBasic + e.earnedDa));
  const totalEarnings = isIneligible ? 0 : Number(e.totalEarnings || 0);

  let empPf = 0;
  let empEsi = 0;
  let professionalTax = 0;
  let canteen = 0;
  let emprPf = 0;
  let emprEsi = 0;
  let serviceCharge = 0;
  let emprUniform = 0;

  if (cfg && !isIneligible) {
    // AF: Employee PF (gated by resolved PF applicability when configured)
    if (applicability && applicability.pfApplicable === false) {
      empPf = 0;
    } else if (applicability && applicability.pfApplicable === null) {
      empPf = 0;
      if (validationStatus === 'Ready') {
        validationStatus = 'Warning';
      }
      messages.push('[Eligibility] PF applicability is Unconfigured. Set Company Default or Employee Override.');
    } else {
      const empPfCeiling =
        cfg.empr_pf_cap_paise && cfg.empr_pf_cap_paise > 1500000
          ? cfg.empr_pf_cap_paise / 100
          : 25000;
      const rawEmpPfBase = cfg.emp_pf_base === 'earned_basic' ? e.earnedBasic : earnedBasicPlusDa;
      const empPfBase = Math.min(rawEmpPfBase, empPfCeiling);
      empPf = roundNearest(empPfBase * (cfg.emp_pf_percent / 100));
    }

    // AG: Employee ESI (gated by resolved ESI applicability + existing Actual Gross <= limit rule)
    if (applicability && applicability.esiApplicable === false) {
      empEsi = 0;
    } else if (applicability && applicability.esiApplicable === null) {
      empEsi = 0;
      if (validationStatus === 'Ready') {
        validationStatus = 'Warning';
      }
      messages.push('[Eligibility] ESI applicability is Unconfigured. Set Company Default or Employee Override.');
    } else {
      const empEsiLimit = cfg.emp_esi_gross_limit_paise / 100;
      empEsi =
        actualGross <= empEsiLimit
          ? roundNearest(totalEarnings * (cfg.emp_esi_percent / 100))
          : 0;
    }

    // AH: Professional Tax (manual employee-wise input, configured PT policy, or legacy slab fallback)
    if (manualPt !== null && manualPt >= 0) {
      professionalTax = roundNearest(manualPt);
    } else if (preParsedSlabs?.ptSlabsPaise && preParsedSlabs.ptSlabsPaise.length > 0) {
      professionalTax = evaluatePtSlabPaise(totalEarnings, preParsedSlabs.ptSlabsPaise);
    } else {
      let ptSlabs: PtSlab[];
      if (preParsedSlabs) {
        ptSlabs = preParsedSlabs.ptSlabs;
      } else {
        ptSlabs = [];
        try {
          ptSlabs = JSON.parse(cfg.pt_slabs_json);
        } catch {}
      }
      professionalTax = ptSlabs.length > 0 ? evaluateAmountSlab(totalEarnings, ptSlabs) : 0;
    }

    // AI: Canteen (manual employee-wise input / override, or legacy slab if provided)
    if (manualCanteen !== null && manualCanteen >= 0) {
      canteen = roundNearest(manualCanteen);
    } else if (manual.canteenOverride !== undefined && manual.canteenOverride !== null && manual.canteenOverride >= 0) {
      canteen = roundNearest(Number(manual.canteenOverride));
    } else {
      let canteenSlabs: DaySlab[];
      if (preParsedSlabs) {
        canteenSlabs = preParsedSlabs.canteenSlabs;
      } else {
        canteenSlabs = [];
        try {
          canteenSlabs = JSON.parse(cfg.canteen_slabs_json);
        } catch {}
      }
      canteen = paidDays > 0 && canteenSlabs.length > 0 ? evaluateDaySlab(paidDays, canteenSlabs) : 0;
    }

    // AP: Employer PF (capped at empr_pf_cap_paise)
    const pfCap = cfg.empr_pf_cap_paise / 100;
    const emprPfBase = pfCap > 0 ? Math.min(earnedBasicPlusDa, pfCap) : earnedBasicPlusDa;
    emprPf = roundNearest(emprPfBase * (cfg.empr_pf_percent / 100));

    // AQ: Employer ESI
    const emprEsiLimit = cfg.empr_esi_gross_limit_paise / 100;
    emprEsi =
      actualGross <= emprEsiLimit
        ? roundNearest(totalEarnings * (cfg.empr_esi_percent / 100))
        : 0;

    // AT: Service Charge (manual employee-wise input, or legacy slab if provided)
    if (manualServiceCharge !== null && manualServiceCharge >= 0) {
      serviceCharge = roundNearest(manualServiceCharge);
    } else {
      let scSlabs: DaySlab[];
      if (preParsedSlabs) {
        scSlabs = preParsedSlabs.serviceChargeSlabs;
      } else {
        scSlabs = [];
        try {
          scSlabs = JSON.parse(cfg.service_charge_slabs_json);
        } catch {}
      }
      serviceCharge = scSlabs.length > 0 ? evaluateDaySlab(paidDays, scSlabs) : 0;
    }

    // AU: Employer Uniform (manual employee-wise input, or legacy rule if provided)
    if (manualEmprUniform !== null && manualEmprUniform >= 0) {
      emprUniform = roundNearest(manualEmprUniform);
    } else {
      emprUniform =
        cfg.empr_uniform_min_days > 0 && cfg.empr_uniform_amount_paise > 0 && paidDays >= cfg.empr_uniform_min_days
          ? cfg.empr_uniform_amount_paise / 100
          : 0;
    }
  }

  // AN: Total Deductions
  const totalDeductions = isIneligible
    ? 0
    : roundNearest(empPf + empEsi + professionalTax + canteen + uniform + advance + room + lwf);

  // AO: Net Pay
  const netPay = isIneligible ? 0 : roundNearest(totalEarnings - totalDeductions);
  if (netPay < 0 && validationStatus !== 'Blocked') {
    validationStatus = 'Warning';
    messages.push(`Negative Net Pay (₹${netPay}). Review deductions.`);
  }

  // AS: Employer Total & AV: Total CTC
  const employerTotal = isIneligible ? 0 : roundDecimal4(totalEarnings + emprPf + emprEsi + employerLwf);
  const totalCtc = isIneligible ? 0 : roundDecimal4(employerTotal + serviceCharge + emprUniform);

  // Explicit Deduction Completion & Statuses
  const earningsComplete = !isIneligible;
  const canteenOverridden =
    !isIneligible &&
    manual.canteenOverride !== undefined &&
    manual.canteenOverride !== null &&
    manual.canteenOverride >= 0;
  const canteenOverrideReason = canteenOverridden ? (manual.canteenOverrideReason || manual.reason || 'Authorized override') : null;

  const isConfirmed = Boolean(manual.isConfirmed) && manual.approvalStatus !== 'rejected';
  const deductionsComplete =
    earningsComplete &&
    isConfirmed &&
    uniform >= 0 &&
    advance >= 0 &&
    room >= 0 &&
    lwf >= 0;

  const pendingDeductionReasons: string[] = [];
  if (earningsComplete && !isConfirmed) {
    if (manual.approvalStatus === 'rejected') {
      pendingDeductionReasons.push('Manual deductions were rejected and require re-confirmation.');
    } else {
      pendingDeductionReasons.push('Manual deductions (Uniform, Advance, Room, Employee LWF) require entry or explicit zero confirmation.');
    }
    if (validationStatus === 'Ready') {
      validationStatus = 'Warning';
    }
    messages.push(...pendingDeductionReasons);
  }

  const empEsiLimitVal = cfg ? cfg.emp_esi_gross_limit_paise / 100 : 21000;
  const deductionStatuses: EmployeeDeductionStatuses = {
    pf:
      isIneligible || !cfg
        ? 'Blocked'
        : applicability?.pfApplicable === null
        ? 'Unconfigured'
        : applicability?.pfApplicable === false
        ? 'Not Applicable'
        : empPf > 0
        ? 'Calculated'
        : 'Exempt',
    esi:
      isIneligible || !cfg
        ? 'Blocked'
        : applicability?.esiApplicable === null
        ? 'Unconfigured'
        : applicability?.esiApplicable === false
        ? 'Not Applicable'
        : actualGross <= empEsiLimitVal
        ? 'Calculated'
        : 'Not Eligible',
    pt: isIneligible || !cfg ? 'Blocked' : 'Calculated',
    canteen: isIneligible || !cfg ? 'Blocked' : canteenOverridden ? 'Overridden' : 'Calculated',
    uniform: !isConfirmed ? 'Pending Confirmation' : uniform > 0 ? 'Entered' : 'Confirmed Zero',
    advance: !isConfirmed ? 'Pending Confirmation' : advance > 0 ? 'Entered' : 'Confirmed Zero',
    room: !isConfirmed ? 'Pending Confirmation' : room > 0 ? 'Entered' : 'Confirmed Zero',
    lwf: !isConfirmed ? 'Pending Confirmation' : lwf > 0 ? 'Entered' : 'Confirmed Zero',
  };

  return {
    employeeId: e.employeeId,
    employeeCode: e.employeeCode,
    employeeName: e.employeeName,
    clientId: e.clientId,
    clientName: e.clientName,
    department: e.department,
    designation: e.designation,
    structureId,
    period: e.month,
    scheduledWorkingDays: isIneligible ? 0 : (e.scheduledWorkingDays || 0),
    presentDays: isIneligible ? 0 : e.presentDays,
    absentDays: isIneligible ? 0 : e.absentDays,
    halfDays: isIneligible ? 0 : e.halfDays,
    weeklyOffs: isIneligible ? 0 : e.weeklyOffs,
    holidays: isIneligible ? 0 : ((e.publicHolidays || 0) + (e.holidays || 0)),
    payableDays: paidDays,
    otHours: isIneligible ? 0 : e.otHours,
    actualGross,
    earnedBasic: isIneligible ? 0 : e.earnedBasic,
    earnedDa: isIneligible ? 0 : e.earnedDa,
    earnedBasicPlusDa,
    earnedHra: isIneligible ? 0 : e.earnedHra,
    earnedOtherAllowance: isIneligible ? 0 : e.earnedOtherAllowance,
    earnedElWages: isIneligible ? 0 : e.earnedElWages,
    actualConveyance: isIneligible ? 0 : Number(e.actualConveyance || 0),
    earnedConveyance: isIneligible ? 0 : Number(e.earnedConveyance || 0),
    actualVariableTransport: isIneligible ? 0 : Number(e.actualVariableTransport || 0),
    earnedVariableTransport: isIneligible ? 0 : Number(e.earnedVariableTransport || 0),
    actualWashingAllowance: isIneligible ? 0 : Number(e.actualWashingAllowance || 0),
    earnedWashingAllowance: isIneligible ? 0 : Number(e.earnedWashingAllowance || 0),
    configuredComponents: e.configuredComponents,
    incentiveEarnings: isIneligible ? 0 : e.incentiveEarnings,
    attendanceBonus: isIneligible ? 0 : e.attendanceBonus,
    bonus833: isIneligible ? 0 : e.bonus,
    totalEarnings,
    empPf,
    empEsi,
    professionalTax,
    canteen,
    uniform: isIneligible ? 0 : uniform,
    advance: isIneligible ? 0 : advance,
    room: isIneligible ? 0 : room,
    lwf: isIneligible ? 0 : lwf,
    totalDeductions,
    netPay,
    emprPf,
    emprEsi,
    emprLwf: isIneligible ? 0 : employerLwf,
    employerTotal,
    serviceCharge,
    emprUniform,
    totalCtc,
    earningsComplete,
    deductionsComplete,
    canteenOverridden,
    canteenOverrideReason,
    ...(applicability
      ? {
          pfApplicable: applicability.pfApplicable,
          esiApplicable: applicability.esiApplicable,
          pfApplicabilitySource: applicability.pfSource,
          esiApplicabilitySource: applicability.esiSource,
        }
      : {}),
    deductionStatuses,
    pendingDeductionReasons,
    validationStatus,
    validationMessages: messages,
  };
}

export class PayrollProcessingEngine {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async getEffectiveCompanyConfigRow(clientId: string, period: string): Promise<PayrollCompanyConfig | null> {
    const periodStart = `${period}-01`;
    const [yr, mo] = period.split('-').map(Number);
    const lastDay = yr && mo ? new Date(Date.UTC(yr, mo, 0)).getUTCDate() : 28;
    const periodEnd = `${period}-${String(lastDay).padStart(2, '0')}`;
    return queryOne<PayrollCompanyConfig>(
      {
        sql: `SELECT * FROM payroll_company_configs
              WHERE client_id = ? AND is_active = 1
                AND effective_from <= ?
                AND (effective_to IS NULL OR effective_to >= ?)
              ORDER BY effective_from DESC, updated_at DESC
              LIMIT 1`,
        args: [clientId, periodEnd, periodStart],
      },
      this.c
    );
  }

  async getEffectiveConfigSnapshot(
    clientId: string,
    period: string,
    clientName?: string
  ): Promise<EffectivePayrollConfigSnapshot> {
    const [central, company] = await Promise.all([
      getEffectiveCentralStatutoryConfig(this.c, period),
      this.getEffectiveCompanyConfigRow(clientId, period),
    ]);
    return buildEffectivePayrollConfigSnapshot({
      period,
      clientId,
      clientName,
      central,
      company,
    });
  }

  async getEffectiveConfig(clientId: string, period: string): Promise<PayrollCompanyConfig | null> {
    const snapshot = await this.getEffectiveConfigSnapshot(clientId, period);
    return snapshot.merged;
  }

  async getManualDeductionSchemaFlags(): Promise<{
    hasConfirmCols: boolean;
    hasRunWorkflowCols: boolean;
    hasManualPtCols: boolean;
    hasApplicabilityCols: boolean;
  }> {
    const [pmdCols, prCols, empCols, clientCols] = await Promise.all([
      queryAll<{ name: string }>({ sql: `PRAGMA table_info(payroll_manual_deductions)`, args: [] }, this.c),
      queryAll<{ name: string }>({ sql: `PRAGMA table_info(payroll_runs)`, args: [] }, this.c),
      queryAll<{ name: string }>({ sql: `PRAGMA table_info(employees)`, args: [] }, this.c),
      queryAll<{ name: string }>({ sql: `PRAGMA table_info(client_companies)`, args: [] }, this.c),
    ]);
    return {
      hasConfirmCols: pmdCols.some((c) => c.name === 'is_confirmed'),
      hasRunWorkflowCols: prCols.some((c) => c.name === 'submitted_by'),
      hasManualPtCols: pmdCols.some((c) => c.name === 'pt_paise'),
      hasApplicabilityCols:
        empCols.some((c) => c.name === 'pf_applicable') &&
        empCols.some((c) => c.name === 'esi_applicable') &&
        clientCols.some((c) => c.name === 'default_pf_applicable') &&
        clientCols.some((c) => c.name === 'default_esi_applicable'),
    };
  }

  async previewCompanyPayroll(options: {
    clientId: string;
    period: string;
  }): Promise<{
    config: PayrollCompanyConfig | null;
    configSnapshot: EffectivePayrollConfigSnapshot;
    rows: ProcessedPayrollEmployeeRow[];
    summary: {
      totalEmployees: number;
      withSalaryStructure: number;
      withoutSalaryStructure: number;
      withValidAttendance: number;
      eligibleCount: number;
      readyCount: number;
      warningCount: number;
      blockedCount: number;
      blockedByReason: {
        salaryStructureMissing: number;
        attendanceMissing: number;
        other: number;
      };
      deductionCompletion: DeductionCompletionSummary;
      totalEarnings: number;
      totalDeductions: number;
      totalNetPay: number;
      totalEmployerCost: number;
      totalCtc: number;
    };
  }> {
    const { clientId, period } = options;
    const earningsEngine = new EarningsEngine(this.c);

    const { hasConfirmCols, hasManualPtCols, hasApplicabilityCols } = await this.getManualDeductionSchemaFlags();
    const appSelectCols = hasApplicabilityCols
      ? `, e.pf_applicable, e.esi_applicable, c.default_pf_applicable, c.default_esi_applicable`
      : '';

    // Fetch independent read inputs in parallel (manualRows depends on hasConfirmCols so it remains sequential below)
    const [configSnapshot, rawCompanyEmployees, structRows, ledger] = await Promise.all([
      this.getEffectiveConfigSnapshot(clientId, period),
      queryAll<{
        id: string;
        employee_code: string;
        name: string;
        status: string | null;
        date_of_joining: string | null;
        relieving_date: string | null;
        spot_resignation_date: string | null;
        department: string | null;
        designation: string | null;
        client_name: string | null;
        pf_applicable?: number | null;
        esi_applicable?: number | null;
        default_pf_applicable?: number | null;
        default_esi_applicable?: number | null;
      }>(
        {
          sql: `SELECT e.id, e.employee_code, e.name, e.status,
                       e.date_of_joining, e.relieving_date, e.spot_resignation_date,
                       e.department, e.designation, c.name as client_name${appSelectCols}
                FROM employees e
                LEFT JOIN client_companies c ON e.current_client_id = c.id
                WHERE e.current_client_id = ? AND e.status NOT IN ('archived', 'inactive')
                ORDER BY e.employee_code ASC`,
          args: [clientId],
        },
        this.c
      ),
      queryAll<{ employee_id: string; id: string }>(
        {
          sql: `SELECT employee_id, id FROM salary_structures
                WHERE client_id = ? AND is_active = 1
                ORDER BY version DESC, effective_from DESC`,
          args: [clientId],
        },
        this.c
      ),
      earningsEngine.getMonthlyEarningsLedger({
        month: period,
        clientId,
      }),
    ]);

    const companyEmployees = rawCompanyEmployees.filter((emp) =>
      isEmployeeEligibleForPayrollPeriod(emp, period)
    );
    const resolvedClientName = rawCompanyEmployees[0]?.client_name || undefined;
    const effectiveSnapshot =
      configSnapshot.source === 'incomplete' && resolvedClientName && !configSnapshot.company
        ? buildEffectivePayrollConfigSnapshot({
            period,
            clientId,
            clientName: resolvedClientName,
            central: configSnapshot.central,
            company: configSnapshot.company,
          })
        : configSnapshot;
    const config = effectiveSnapshot.merged;

    const structByEmp = new Map<string, string>();
    for (const s of structRows) {
      if (!structByEmp.has(s.employee_id)) structByEmp.set(s.employee_id, s.id);
    }

    const ledgerByEmp = new Map(ledger.results.map((r) => [r.employeeId, r]));

    // 4. Fetch manual deductions for (clientId, period) after schema flags resolve
    const manualRows = await queryAll<{
      employee_id: string;
      pt_paise?: number;
      canteen_paise?: number;
      uniform_paise: number;
      advance_paise: number;
      room_paise: number;
      lwf_paise: number;
      employer_lwf_paise: number;
      service_charge_paise?: number;
      empr_uniform_paise?: number;
      canteen_override_paise?: number | null;
      canteen_override_reason?: string | null;
      is_confirmed?: number;
      source?: string | null;
      reason: string | null;
      approval_status: 'pending' | 'approved' | 'rejected';
    }>(
      {
        sql: hasConfirmCols
          ? hasManualPtCols
            ? `SELECT employee_id, pt_paise, canteen_paise, uniform_paise, advance_paise, room_paise, lwf_paise,
                      employer_lwf_paise, service_charge_paise, empr_uniform_paise,
                      canteen_override_paise, canteen_override_reason,
                      is_confirmed, source, reason, approval_status
               FROM payroll_manual_deductions
               WHERE client_id = ? AND period = ?`
            : `SELECT employee_id, uniform_paise, advance_paise, room_paise, lwf_paise,
                      employer_lwf_paise, canteen_override_paise, canteen_override_reason,
                      is_confirmed, source, reason, approval_status
               FROM payroll_manual_deductions
               WHERE client_id = ? AND period = ?`
          : `SELECT employee_id, uniform_paise, advance_paise, room_paise, lwf_paise,
                    employer_lwf_paise, reason, approval_status
             FROM payroll_manual_deductions
             WHERE client_id = ? AND period = ?`,
        args: [clientId, period],
      },
      this.c
    );
    const manualByEmp = new Map(manualRows.map((m) => [m.employee_id, m]));

    // 5. Evaluate eligibility per employee without inventing salary structures or calculating blocked rows
    const ptPolicy = await resolveEffectivePtConfig(this.c, clientId, period);
    const parsedSlabs: ParsedCompanySlabs | undefined = config
      ? {
          ...parseCompanySlabs(config),
          ptSlabsPaise: ptPolicy.slabs.length > 0 ? ptPolicy.slabs : undefined,
        }
      : ptPolicy.slabs.length > 0
      ? {
          ptSlabs: [],
          ptSlabsPaise: ptPolicy.slabs,
          canteenSlabs: [],
          serviceChargeSlabs: [],
        }
      : undefined;
    const seenEmps = new Set<string>();
    const rows: ProcessedPayrollEmployeeRow[] = [];
    let withSalaryStructure = 0;
    let withoutSalaryStructure = 0;
    let withValidAttendance = 0;
    let salaryStructureMissing = 0;
    let attendanceMissing = 0;
    let otherBlocked = 0;

    for (const emp of companyEmployees) {
      const structureId = structByEmp.get(emp.id) || null;
      const e = ledgerByEmp.get(emp.id);
      const empStatus = String(emp.status || 'active').toLowerCase().trim();
      const hasExitDate = Boolean(emp.relieving_date || emp.spot_resignation_date);
      // Resigned/relieved employees without an explicit exit date are excluded if they have no attendance in this month
      if ((empStatus === 'resigned' || empStatus === 'relieved') && !hasExitDate && !e) {
        continue;
      }
      const hasStructure = Boolean(structureId);
      const hasAttendance = Boolean(e && e.hasAttendance);

      if (hasStructure) withSalaryStructure += 1;
      else withoutSalaryStructure += 1;
      if (hasAttendance) withValidAttendance += 1;

      const m = manualByEmp.get(emp.id);
      const syntheticEarnings = e || {
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        employeeName: emp.name,
        clientId,
        clientName: emp.client_name || '',
        department: emp.department || '',
        designation: emp.designation || '',
        month: period,
        scheduledWorkingDays: 0,
        presentDays: 0,
        absentDays: 0,
        halfDays: 0,
        weeklyOffs: 0,
        publicHolidays: 0,
        holidays: 0,
        payableDays: 0,
        otHours: 0,
        totalActualEarnings: 0,
        earnedBasic: 0,
        earnedDa: 0,
        earnedBasicPlusDa: 0,
        earnedHra: 0,
        earnedOtherAllowance: 0,
        earnedElWages: 0,
        actualConveyance: 0,
        earnedConveyance: 0,
        incentiveEarnings: 0,
        attendanceBonus: 0,
        bonus: 0,
        totalEarnings: 0,
        hasStructure,
        hasAttendance,
      };

      const applicability = hasApplicabilityCols
        ? resolveEmployeeStatutoryApplicability({
            employeePfApplicable: emp.pf_applicable,
            employeeEsiApplicable: emp.esi_applicable,
            companyDefaultPfApplicable: emp.default_pf_applicable,
            companyDefaultEsiApplicable: emp.default_esi_applicable,
          })
        : undefined;

      const row = calculatePayrollRowFromEarnings(
        {
          ...syntheticEarnings,
          hasStructure,
          hasAttendance,
        },
        config,
        m
          ? {
              professionalTax: m.pt_paise !== undefined && m.pt_paise !== null ? m.pt_paise / 100 : undefined,
              canteen: m.canteen_paise !== undefined ? m.canteen_paise / 100 : undefined,
              uniform: m.uniform_paise / 100,
              advance: m.advance_paise / 100,
              room: m.room_paise / 100,
              lwf: m.lwf_paise / 100,
              employerLwf: m.employer_lwf_paise / 100,
              serviceCharge: m.service_charge_paise !== undefined ? m.service_charge_paise / 100 : undefined,
              employerUniform: m.empr_uniform_paise !== undefined ? m.empr_uniform_paise / 100 : undefined,
              canteenOverride:
                m.canteen_override_paise !== undefined && m.canteen_override_paise !== null
                  ? m.canteen_override_paise / 100
                  : null,
              canteenOverrideReason: m.canteen_override_reason || null,
              isConfirmed:
                m.is_confirmed !== undefined
                  ? m.is_confirmed === 1 && m.approval_status !== 'rejected'
                  : m.approval_status === 'approved',
              source: m.source || 'manual',
              reason: m.reason || undefined,
              approvalStatus: m.approval_status,
            }
          : {},
        structureId,
        parsedSlabs,
        effectiveSnapshot.missingReasons,
        applicability
      );

      if (seenEmps.has(emp.id)) {
        row.validationStatus = 'Blocked';
        row.validationMessages.push('Duplicate employee entry detected.');
      }
      seenEmps.add(emp.id);

      if (row.validationStatus === 'Blocked') {
        if (!hasStructure) salaryStructureMissing += 1;
        else if (!hasAttendance) attendanceMissing += 1;
        else otherBlocked += 1;
      }

      rows.push(row);
    }

    const eligibleRows = rows.filter((r) => r.validationStatus !== 'Blocked');
    const incompleteRows = rows.filter((r) => !r.deductionsComplete);

    const deductionCompletion: DeductionCompletionSummary = {
      totalEmployees: rows.length,
      earningsComplete: rows.filter((r) => r.earningsComplete).length,
      deductionsComplete: rows.filter((r) => r.deductionsComplete).length,
      pendingConfirmations: rows.filter(
        (r) => r.earningsComplete && r.deductionStatuses.uniform === 'Pending Confirmation'
      ).length,
      validationErrors: rows.filter((r) => r.validationStatus === 'Blocked').length,
      netPayReady: rows.filter((r) => r.earningsComplete && r.deductionsComplete && r.validationStatus !== 'Blocked').length,
      incompleteEmployeeCodes: incompleteRows.map((r) => r.employeeCode),
    };

    const summary = {
      totalEmployees: rows.length,
      withSalaryStructure,
      withoutSalaryStructure,
      withValidAttendance,
      eligibleCount: eligibleRows.length,
      readyCount: rows.filter((r) => r.validationStatus === 'Ready').length,
      warningCount: rows.filter((r) => r.validationStatus === 'Warning').length,
      blockedCount: rows.filter((r) => r.validationStatus === 'Blocked').length,
      blockedByReason: {
        salaryStructureMissing,
        attendanceMissing,
        other: otherBlocked,
      },
      deductionCompletion,
      totalEarnings: roundNearest(eligibleRows.reduce((s, r) => s + r.totalEarnings, 0)),
      totalDeductions: roundNearest(eligibleRows.reduce((s, r) => s + r.totalDeductions, 0)),
      totalNetPay: roundNearest(eligibleRows.reduce((s, r) => s + r.netPay, 0)),
      totalEmployerCost: roundNearest(eligibleRows.reduce((s, r) => s + r.emprPf + r.emprEsi + r.emprLwf, 0)),
      totalCtc: roundNearest(eligibleRows.reduce((s, r) => s + r.totalCtc, 0)),
    };

    return { config, configSnapshot: effectiveSnapshot, rows, summary };
  }

  async createOrUpdateDraftPayrollRun(options: {
    clientId: string;
    period: string;
    userEmail: string;
    allowRecalculate?: boolean;
  }) {
    const { clientId, period, userEmail, allowRecalculate = false } = options;

    const existing = await queryOne<{ id: string; status: string }>(
      {
        sql: `SELECT id, status FROM payroll_runs
              WHERE client_id = ? AND payroll_period = ? AND status NOT IN ('cancelled')
              LIMIT 1`,
        args: [clientId, period],
      },
      this.c
    );

    if (existing) {
      if (['finalized', 'locked', 'paid'].includes(existing.status)) {
        throw new ConflictError(`Payroll run for ${period} is already ${existing.status} and cannot be modified.`);
      }
      const latestApp = await queryOne<{ to_status: string }>(
        {
          sql: `SELECT to_status FROM payroll_approvals WHERE payroll_run_id = ? ORDER BY performed_at DESC LIMIT 1`,
          args: [existing.id],
        },
        this.c
      );
      if (latestApp && ['Submitted for Approval', 'Approved', 'Finalized', 'Locked', 'Paid'].includes(latestApp.to_status)) {
        throw new ConflictError(`Payroll run for ${period} is in '${latestApp.to_status}' stage and cannot be recalculated without rejection.`);
      }
      if (!allowRecalculate) {
        throw new ConflictError(`A payroll run already exists for ${period} (status: ${existing.status}).`);
      }
    }

    const preview = await this.previewCompanyPayroll({ clientId, period });
    if (preview.rows.length === 0) {
      throw new Error(`No monthly earnings found for ${period}. Import attendance and verify Monthly Earnings first.`);
    }

    const eligibleRows = preview.rows.filter((r) => r.validationStatus !== 'Blocked');
    if (eligibleRows.length === 0) {
      throw new Error(`All ${preview.rows.length} employees are Blocked. Resolve validation errors before saving payroll run.`);
    }

    const now = new Date().toISOString();
    const runId = existing?.id || `pr_${clientId}_${period}`;
    const totalGrossPaise = Math.round(eligibleRows.reduce((s, r) => s + r.actualGross, 0) * 100);
    const totalEarnedGrossPaise = Math.round(eligibleRows.reduce((s, r) => s + r.totalEarnings, 0) * 100);
    const totalDeductionsPaise = Math.round(eligibleRows.reduce((s, r) => s + r.totalDeductions, 0) * 100);
    const totalNetPayablePaise = Math.round(eligibleRows.reduce((s, r) => s + r.netPay, 0) * 100);
    const totalEmployerCostPaise = Math.round(eligibleRows.reduce((s, r) => s + r.totalCtc, 0) * 100);
    const status = preview.summary.blockedCount > 0 ? 'draft' : 'draft';

    const tx = await this.c.transaction('write');
    try {
      await tx.execute({
        sql: `INSERT INTO payroll_runs (
                id, payroll_period, client_id, status,
                total_gross_paise, total_earned_gross_paise, total_deductions_paise,
                total_net_payable_paise, total_employer_cost_paise, employee_count,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                status = excluded.status,
                total_gross_paise = excluded.total_gross_paise,
                total_earned_gross_paise = excluded.total_earned_gross_paise,
                total_deductions_paise = excluded.total_deductions_paise,
                total_net_payable_paise = excluded.total_net_payable_paise,
                total_employer_cost_paise = excluded.total_employer_cost_paise,
                employee_count = excluded.employee_count,
                updated_at = excluded.updated_at`,
        args: [
          runId,
          period,
          clientId,
          status,
          totalGrossPaise,
          totalEarnedGrossPaise,
          totalDeductionsPaise,
          totalNetPayablePaise,
          totalEmployerCostPaise,
          eligibleRows.length,
          now,
          now,
        ],
      });

      await this.replaceRunSnapshotsAtomically(tx, {
        runId,
        clientId,
        period,
        rows: eligibleRows,
        expectedDeductionsPaise: totalDeductionsPaise,
        expectedNetPayablePaise: totalNetPayablePaise,
        now,
      });

      await tx.execute({
        sql: `INSERT INTO payroll_approvals (
                id, payroll_run_id, action, from_status, to_status,
                calculation_version, performed_by, performed_at, remarks
              ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        args: [
          `papp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          runId,
          existing ? 'recalculated' : 'started',
          existing?.status || null,
          status,
          userEmail,
          now,
          `Processed ${eligibleRows.length} employees (${preview.summary.blockedCount} blocked)`,
        ],
      });

      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }

    return { runId, ...preview };
  }

  /**
   * Automatically synchronizes the saved draft payroll snapshot & run totals
   * whenever manual deductions are saved or confirmed.
   * Invalidates 'Validated' stage so re-validation is required.
   */
  async syncDraftRunAfterManualDeductionChange(options: {
    clientId: string;
    period: string;
    userEmail: string;
  }): Promise<{ synced: boolean; runId?: string; invalidatedValidation?: boolean }> {
    const { clientId, period, userEmail } = options;

    const existing = await queryOne<{ id: string; status: string }>(
      {
        sql: `SELECT id, status FROM payroll_runs
              WHERE client_id = ? AND payroll_period = ? AND status NOT IN ('cancelled')
              LIMIT 1`,
        args: [clientId, period],
      },
      this.c
    );
    if (!existing) {
      return { synced: false };
    }

    if (['finalized', 'locked', 'paid'].includes(existing.status)) {
      throw new ConflictError(`Payroll run for ${period} is already ${existing.status} and cannot be modified.`);
    }

    const latestApp = await queryOne<{ to_status: string }>(
      {
        sql: `SELECT to_status FROM payroll_approvals WHERE payroll_run_id = ? ORDER BY performed_at DESC LIMIT 1`,
        args: [existing.id],
      },
      this.c
    );
    const currentStage = latestApp?.to_status || existing.status;
    if (['Submitted for Approval', 'Approved', 'Finalized', 'Locked', 'Paid'].includes(currentStage)) {
      throw new ConflictError(
        `Payroll run for ${period} is in '${currentStage}' stage. Reject back to Draft before modifying manual deductions.`
      );
    }

    const preview = await this.previewCompanyPayroll({ clientId, period });
    const eligibleRows = preview.rows.filter((r) => r.validationStatus !== 'Blocked');
    const now = new Date().toISOString();
    const totalGrossPaise = Math.round(eligibleRows.reduce((s, r) => s + r.actualGross, 0) * 100);
    const totalEarnedGrossPaise = Math.round(eligibleRows.reduce((s, r) => s + r.totalEarnings, 0) * 100);
    const totalDeductionsPaise = Math.round(eligibleRows.reduce((s, r) => s + r.totalDeductions, 0) * 100);
    const totalNetPayablePaise = Math.round(eligibleRows.reduce((s, r) => s + r.netPay, 0) * 100);
    const totalEmployerCostPaise = Math.round(eligibleRows.reduce((s, r) => s + r.totalCtc, 0) * 100);
    const invalidatedValidation = currentStage === 'Validated';

    const tx = await this.c.transaction('write');
    try {
      await tx.execute({
        sql: `UPDATE payroll_runs
              SET status = 'draft',
                  total_gross_paise = ?,
                  total_earned_gross_paise = ?,
                  total_deductions_paise = ?,
                  total_net_payable_paise = ?,
                  total_employer_cost_paise = ?,
                  employee_count = ?,
                  updated_at = ?
              WHERE id = ?`,
        args: [
          totalGrossPaise,
          totalEarnedGrossPaise,
          totalDeductionsPaise,
          totalNetPayablePaise,
          totalEmployerCostPaise,
          eligibleRows.length,
          now,
          existing.id,
        ],
      });

      await this.replaceRunSnapshotsAtomically(tx, {
        runId: existing.id,
        clientId,
        period,
        rows: eligibleRows,
        expectedDeductionsPaise: totalDeductionsPaise,
        expectedNetPayablePaise: totalNetPayablePaise,
        now,
      });

      if (invalidatedValidation) {
        await tx.execute({
          sql: `INSERT INTO payroll_approvals (
                  id, payroll_run_id, action, from_status, to_status,
                  calculation_version, performed_by, performed_at, remarks
                ) VALUES (?, ?, 'revalidation_required', 'Validated', 'draft', 1, ?, ?, ?)`,
          args: [
            `papp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            existing.id,
            userEmail,
            now,
            'Manual deduction updated; validation invalidated and re-validation required.',
          ],
        });
      }

      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }

    return { synced: true, runId: existing.id, invalidatedValidation };
  }

  async getPayrollRunSnapshot(options: { runId?: string; clientId?: string; period?: string }) {
    const run = options.runId
      ? await queryOne<any>(
          {
            sql: `SELECT p.*, c.name as client_name, u.display_name as finalized_by_name
                  FROM payroll_runs p
                  JOIN client_companies c ON p.client_id = c.id
                  LEFT JOIN users u ON p.finalized_by = u.id
                  WHERE p.id = ? LIMIT 1`,
            args: [options.runId],
          },
          this.c
        )
      : await queryOne<any>(
          {
            sql: `SELECT p.*, c.name as client_name, u.display_name as finalized_by_name
                  FROM payroll_runs p
                  JOIN client_companies c ON p.client_id = c.id
                  LEFT JOIN users u ON p.finalized_by = u.id
                  WHERE p.client_id = ? AND p.payroll_period = ? AND p.status != 'cancelled'
                  ORDER BY p.created_at DESC LIMIT 1`,
            args: [options.clientId || '', options.period || ''],
          },
          this.c
        );

    if (!run) return null;

    const ssCols = await queryAll<{ name: string }>({ sql: `PRAGMA table_info(salary_structures)`, args: [] }, this.c);
    const hasConvCol = ssCols.some((c) => c.name === 'conveyance_paise');

    const [details, structRows, empBankRows] = await Promise.all([
      queryAll<{ structure_id: string; paid_leaves: number; snapshot_json: string }>(
        {
          sql: `SELECT structure_id, paid_leaves, snapshot_json FROM payroll_employee_details WHERE payroll_run_id = ? ORDER BY id ASC`,
          args: [run.id],
        },
        this.c
      ),
      queryAll<{
        id: string;
        basic_paise: number;
        da_paise: number;
        hra_paise: number;
        other_allowance_paise: number;
        el_wages_paise: number;
        conveyance_paise?: number;
      }>(
        {
          sql: hasConvCol
            ? `SELECT id, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, COALESCE(conveyance_paise, 0) as conveyance_paise
               FROM salary_structures WHERE client_id = ?`
            : `SELECT id, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, 0 as conveyance_paise
               FROM salary_structures WHERE client_id = ?`,
          args: [run.client_id],
        },
        this.c
      ),
      queryAll<{ id: string; bank_account_no: string | null }>(
        {
          sql: `SELECT id, bank_account_no FROM employees WHERE current_client_id = ?`,
          args: [run.client_id],
        },
        this.c
      ),
    ]);
    const structMap = new Map(structRows.map((s) => [s.id, s]));
    const bankAccountsByEmployeeId: Record<string, string | null> = {};
    for (const eb of empBankRows) {
      bankAccountsByEmployeeId[eb.id] = eb.bank_account_no || null;
    }

    const rows: ProcessedPayrollEmployeeRow[] = [];
    for (const d of details) {
      try {
        const parsed = JSON.parse(d.snapshot_json) as ProcessedPayrollEmployeeRow;
        const st = structMap.get(parsed.structureId || d.structure_id);
        if (st) {
          const actualBasic = Math.round(Number(st.basic_paise || 0)) / 100;
          const actualDa = Math.round(Number(st.da_paise || 0)) / 100;
          const actualHra = Math.round(Number(st.hra_paise || 0)) / 100;
          const actualOtherAllowance = Math.round(Number(st.other_allowance_paise || 0)) / 100;
          const actualElWages = Math.round(Number(st.el_wages_paise || 0)) / 100;
          const actualConveyance = Math.round(Number(st.conveyance_paise || 0)) / 100;
          parsed.actualBasic = parsed.actualBasic ?? actualBasic;
          parsed.actualDa = parsed.actualDa ?? actualDa;
          parsed.actualBasicPlusDa = parsed.actualBasicPlusDa ?? Math.round((actualBasic + actualDa) * 100) / 100;
          parsed.actualHra = parsed.actualHra ?? actualHra;
          parsed.actualOtherAllowance = parsed.actualOtherAllowance ?? actualOtherAllowance;
          parsed.actualElWages = parsed.actualElWages ?? actualElWages;
          parsed.actualConveyance = parsed.actualConveyance ?? actualConveyance;
          parsed.earnedConveyance = parsed.earnedConveyance ?? 0;
        }
        parsed.paidLeaves = parsed.paidLeaves ?? Number(d.paid_leaves || 0);
        rows.push(parsed);
      } catch {}
    }

    const approvals = await queryAll<any>(
      {
        sql: `SELECT * FROM payroll_approvals WHERE payroll_run_id = ? ORDER BY performed_at DESC`,
        args: [run.id],
      },
      this.c
    );

    const rawStage = approvals[0]?.to_status || run.status;
    const expectedEmployeeCount = Number(run.employee_count || 0);
    const savedSnapshotCount = rows.length;
    const snapshotMissing =
      run.status !== 'cancelled' &&
      (savedSnapshotCount === 0 || (expectedEmployeeCount > 0 && savedSnapshotCount !== expectedEmployeeCount));
    const latestStage = snapshotMissing ? 'Snapshot Missing – Recovery Required' : rawStage;

    return {
      run: {
        ...run,
        workflowStage: latestStage,
        rawWorkflowStage: rawStage,
        snapshotMissing,
        savedSnapshotCount,
        expectedEmployeeCount,
      },
      rows,
      approvals,
      bankAccountsByEmployeeId,
    };
  }

  async listPayrollRuns(options?: { clientId?: string; status?: string }) {
    let sql = `SELECT p.*, c.name as client_name,
                      (SELECT COUNT(1) FROM payroll_employee_details ped WHERE ped.payroll_run_id = p.id) as saved_snapshot_count,
                      CASE
                        WHEN p.status != 'cancelled' AND ((SELECT COUNT(1) FROM payroll_employee_details ped WHERE ped.payroll_run_id = p.id) = 0 OR (p.employee_count > 0 AND (SELECT COUNT(1) FROM payroll_employee_details ped WHERE ped.payroll_run_id = p.id) != p.employee_count))
                        THEN 'Snapshot Missing – Recovery Required'
                        ELSE (SELECT a.to_status FROM payroll_approvals a WHERE a.payroll_run_id = p.id ORDER BY a.performed_at DESC LIMIT 1)
                      END as workflow_stage,
                      (SELECT a.performed_by FROM payroll_approvals a WHERE a.payroll_run_id = p.id AND a.action = 'started' ORDER BY a.performed_at ASC LIMIT 1) as created_by_email,
                      (SELECT a.performed_by FROM payroll_approvals a WHERE a.payroll_run_id = p.id AND a.to_status = 'Submitted for Approval' ORDER BY a.performed_at DESC LIMIT 1) as submitted_by_email,
                      (SELECT a.performed_at FROM payroll_approvals a WHERE a.payroll_run_id = p.id AND a.to_status = 'Submitted for Approval' ORDER BY a.performed_at DESC LIMIT 1) as submitted_at_ts,
                      (SELECT a.performed_by FROM payroll_approvals a WHERE a.payroll_run_id = p.id AND a.to_status = 'Approved' ORDER BY a.performed_at DESC LIMIT 1) as approved_by_email,
                      (SELECT a.performed_at FROM payroll_approvals a WHERE a.payroll_run_id = p.id AND a.to_status = 'Approved' ORDER BY a.performed_at DESC LIMIT 1) as approved_at
               FROM payroll_runs p
               JOIN client_companies c ON p.client_id = c.id
               WHERE 1=1`;
    const args: any[] = [];
    if (options?.clientId && options.clientId !== 'all') {
      sql += ' AND p.client_id = ?';
      args.push(options.clientId);
    }
    if (options?.status && options.status !== 'all') {
      sql += ' AND p.status = ?';
      args.push(options.status);
    }
    sql += ' ORDER BY p.payroll_period DESC, p.created_at DESC';
    return queryAll<any>({ sql, args }, this.c);
  }

  validatePayrollSnapshotIntegrity(
    rows: ProcessedPayrollEmployeeRow[],
    clientId: string,
    period: string
  ): { valid: boolean; errors: string[]; incompleteEmployeeCodes: string[] } {
    const errors: string[] = [];
    const incompleteEmployeeCodes: string[] = [];
    const seenIds = new Set<string>();

    if (!rows || rows.length === 0) {
      errors.push('Payroll run has 0 employee rows.');
      return { valid: false, errors, incompleteEmployeeCodes };
    }

    for (const r of rows) {
      if (seenIds.has(r.employeeId)) {
        errors.push(`Duplicate employee entry: ${r.employeeCode} (${r.employeeName}).`);
      }
      seenIds.add(r.employeeId);

      if (r.clientId && r.clientId !== clientId) {
        errors.push(`Employee/company mismatch for ${r.employeeCode}: expected ${clientId}, got ${r.clientId}.`);
      }
      if (r.period && r.period !== period) {
        errors.push(`Payroll period mismatch for ${r.employeeCode}: expected ${period}, got ${r.period}.`);
      }
      if (r.validationStatus === 'Blocked') {
        errors.push(`${r.employeeCode} (${r.employeeName}) is Blocked: ${(r.validationMessages || []).join('; ')}`);
      }
      if (!r.earningsComplete) {
        errors.push(`${r.employeeCode} (${r.employeeName}) has incomplete earnings.`);
      }
      if (!r.deductionsComplete) {
        incompleteEmployeeCodes.push(r.employeeCode);
      }

      const deds = [r.empPf, r.empEsi, r.professionalTax, r.canteen, r.uniform, r.advance, r.room, r.lwf];
      if (deds.some((v) => Number(v) < 0 || Number.isNaN(Number(v)))) {
        errors.push(`Negative or invalid deduction found for ${r.employeeCode}.`);
      }

      const expectedTotalDed = roundNearest(deds.reduce((s, v) => s + Number(v || 0), 0));
      if (expectedTotalDed !== Number(r.totalDeductions || 0)) {
        errors.push(`Deduction sum mismatch for ${r.employeeCode}: expected ${expectedTotalDed}, got ${r.totalDeductions}.`);
      }

      const expectedNetPay = roundNearest(Number(r.totalEarnings || 0) - Number(r.totalDeductions || 0));
      if (expectedNetPay !== Number(r.netPay || 0)) {
        errors.push(`Net Pay mismatch for ${r.employeeCode}: expected ${expectedNetPay}, got ${r.netPay}.`);
      }
    }

    if (incompleteEmployeeCodes.length > 0) {
      errors.push(
        `${incompleteEmployeeCodes.length} employee(s) have unconfirmed manual deductions (Uniform, Advance, Room, or Employee LWF): ${incompleteEmployeeCodes.slice(0, 10).join(', ')}${incompleteEmployeeCodes.length > 10 ? '...' : ''}`
      );
    }

    const unconfiguredEligibilityCodes = rows
      .filter((r) => r.validationStatus !== 'Blocked' && (r.pfApplicable === null || r.esiApplicable === null))
      .map((r) => r.employeeCode);
    if (unconfiguredEligibilityCodes.length > 0) {
      errors.push(
        `${unconfiguredEligibilityCodes.length} employee(s) have Unconfigured PF or ESI applicability: ${unconfiguredEligibilityCodes.slice(0, 10).join(', ')}${unconfiguredEligibilityCodes.length > 10 ? '...' : ''}. Configure Company Defaults or Employee Overrides before final processing.`
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      incompleteEmployeeCodes,
    };
  }

  async transitionPayrollRunStatus(options: {
    runId: string;
    action: 'validate' | 'submit' | 'approve' | 'reject' | 'finalize' | 'lock' | 'mark_paid' | 'cancel';
    userId: string;
    userEmail: string;
    userRole: string;
    remarks?: string;
  }) {
    const { runId, action, userId, userEmail, userRole, remarks } = options;

    const snap = await this.getPayrollRunSnapshot({ runId });
    if (!snap) {
      throw new Error(`Payroll run '${runId}' not found.`);
    }

    const { run, rows } = snap;
    const currentStage = String(run.workflowStage || run.status);
    const { hasRunWorkflowCols } = await this.getManualDeductionSchemaFlags();

    // Role checks
    if (['approve', 'reject', 'finalize', 'lock', 'cancel'].includes(action)) {
      if (!['superAdmin', 'payrollFinance'].includes(userRole)) {
        throw new Error(`Role '${userRole}' is not authorized to perform '${action}' on payroll.`);
      }
    } else if (!['superAdmin', 'hrAdmin', 'payrollFinance'].includes(userRole)) {
      throw new Error(`Role '${userRole}' is not authorized to perform '${action}' on payroll.`);
    }

    if (run.status === 'cancelled') {
      throw new ConflictError('Cancelled payroll runs cannot be modified.');
    }

    let nextDbStatus: string = run.status;
    let nextStage = currentStage;
    let validationSummaryJson: string | null = null;
    let validationSummaryObj: {
      valid: boolean;
      errors: string[];
      incompleteCount: number;
      incompleteEmployeeCodes: string[];
      employeeErrors: Array<{
        employeeId: string;
        employeeCode: string;
        employeeName: string;
        validationStatus: string;
        messages: string[];
      }>;
      checkedAt: string;
    } | null = null;

    switch (action) {
      case 'validate': {
        if (['finalized', 'locked'].includes(run.status) || ['Finalized', 'Locked', 'Paid'].includes(currentStage)) {
          throw new ConflictError('Finalized or locked payroll runs cannot be re-validated.');
        }
        // Re-evaluate live preview to reflect latest manual deduction confirmations
        const freshPreview = await this.previewCompanyPayroll({ clientId: run.client_id, period: run.payroll_period });
        const check = this.validatePayrollSnapshotIntegrity(freshPreview.rows, run.client_id, run.payroll_period);
        const employeeErrors = freshPreview.rows
          .filter(
            (r) =>
              r.validationStatus === 'Blocked' ||
              !r.deductionsComplete ||
              (r.validationMessages && r.validationMessages.length > 0)
          )
          .map((r) => ({
            employeeId: r.employeeId,
            employeeCode: r.employeeCode,
            employeeName: r.employeeName,
            validationStatus: r.validationStatus,
            messages:
              r.validationMessages && r.validationMessages.length > 0
                ? r.validationMessages
                : !r.deductionsComplete
                ? ['Manual deductions require entry or explicit zero confirmation.']
                : ['Blocked from payroll finalization.'],
          }));
        validationSummaryObj = {
          valid: check.valid,
          errors: check.errors,
          incompleteCount: check.incompleteEmployeeCodes.length,
          incompleteEmployeeCodes: check.incompleteEmployeeCodes,
          employeeErrors,
          checkedAt: new Date().toISOString(),
        };
        validationSummaryJson = JSON.stringify(validationSummaryObj);

        // Refresh draft snapshot rows with latest deduction confirmations before marking Validated
        if (check.valid) {
          const txSync = await this.c.transaction('write');
          try {
            const nowSync = new Date().toISOString();
            const totalGrossPaise = Math.round(freshPreview.rows.reduce((s, r) => s + r.actualGross, 0) * 100);
            const totalEarnedGrossPaise = Math.round(freshPreview.rows.reduce((s, r) => s + r.totalEarnings, 0) * 100);
            const totalDeductionsPaise = Math.round(freshPreview.rows.reduce((s, r) => s + r.totalDeductions, 0) * 100);
            const totalNetPayablePaise = Math.round(freshPreview.rows.reduce((s, r) => s + r.netPay, 0) * 100);
            const totalEmployerCostPaise = Math.round(freshPreview.rows.reduce((s, r) => s + r.totalCtc, 0) * 100);
            await txSync.execute({
              sql: `UPDATE payroll_runs SET total_gross_paise = ?, total_earned_gross_paise = ?, total_deductions_paise = ?, total_net_payable_paise = ?, total_employer_cost_paise = ?, employee_count = ?, updated_at = ? WHERE id = ?`,
              args: [totalGrossPaise, totalEarnedGrossPaise, totalDeductionsPaise, totalNetPayablePaise, totalEmployerCostPaise, freshPreview.rows.length, nowSync, runId],
            });
            await this.replaceRunSnapshotsAtomically(txSync, {
              runId,
              clientId: run.client_id,
              period: run.payroll_period,
              rows: freshPreview.rows,
              expectedDeductionsPaise: totalDeductionsPaise,
              expectedNetPayablePaise: totalNetPayablePaise,
              now: nowSync,
            });
            await txSync.commit();
          } catch (err) {
            await txSync.rollback();
            throw err;
          }
        }

        nextDbStatus = check.valid ? 'readyForReview' : 'validationRequired';
        nextStage = check.valid ? 'Validated' : 'Validation Required';
        break;
      }
      case 'submit': {
        if (['finalized', 'locked'].includes(run.status)) {
          throw new Error('Cannot submit an already finalized or locked payroll run.');
        }
        if (currentStage !== 'Validated') {
          throw new Error(`Payroll must be Validated before submission (current stage: ${currentStage}).`);
        }
        if (rows.length === 0 || rows.length !== Number(run.employee_count)) {
          throw new ConflictError(`Cannot submit payroll: run expects ${run.employee_count} snapshots, found ${rows.length}.`);
        }
        const check = this.validatePayrollSnapshotIntegrity(rows, run.client_id, run.payroll_period);
        if (!check.valid) {
          throw new Error(`Cannot submit payroll: ${check.errors[0]}`);
        }
        nextDbStatus = 'readyForReview';
        nextStage = 'Submitted for Approval';
        break;
      }
      case 'approve': {
        if (currentStage !== 'Submitted for Approval') {
          throw new ConflictError(`Payroll must be Submitted for Approval before it can be Approved (current stage: ${currentStage}).`);
        }
        if (rows.length === 0 || rows.length !== Number(run.employee_count)) {
          throw new ConflictError(`Cannot approve payroll: run expects ${run.employee_count} snapshots, found ${rows.length}.`);
        }
        const check = this.validatePayrollSnapshotIntegrity(rows, run.client_id, run.payroll_period);
        if (!check.valid) {
          throw new ConflictError(`Cannot approve payroll: ${check.errors[0]}`);
        }
        // Reconcile saved manual deductions against snapshot_json before approval
        const manualRows = await queryAll<{ employee_id: string; uniform_paise: number; advance_paise: number; room_paise: number; lwf_paise: number }>(
          { sql: `SELECT employee_id, uniform_paise, advance_paise, room_paise, lwf_paise FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`, args: [run.client_id, run.payroll_period] },
          this.c
        );
        const manualMap = new Map(manualRows.map((m) => [m.employee_id, m]));
        for (const r of rows) {
          const m = manualMap.get(r.employeeId);
          if (m) {
            if (Math.round(r.uniform * 100) !== m.uniform_paise || Math.round(r.advance * 100) !== m.advance_paise || Math.round(r.room * 100) !== m.room_paise || Math.round(r.lwf * 100) !== m.lwf_paise) {
              throw new ConflictError(`Deduction reconciliation mismatch for ${r.employeeCode}: saved manual deduction differs from payroll snapshot. Recalculate draft before approval.`);
            }
          }
        }
        nextDbStatus = 'readyForReview';
        nextStage = 'Approved';
        break;
      }
      case 'reject': {
        if (currentStage !== 'Submitted for Approval') {
          throw new ConflictError(`Only payroll runs in Submitted for Approval stage can be rejected (current stage: ${currentStage}).`);
        }
        if (!remarks || !remarks.trim()) {
          throw new ConflictError('Rejection remarks are required.', 'VALIDATION_ERROR', 400);
        }
        nextDbStatus = 'draft';
        nextStage = 'Rejected';
        break;
      }
      case 'finalize': {
        if (['finalized', 'locked'].includes(run.status)) {
          throw new ConflictError('Payroll run is already finalized.');
        }
        if (currentStage !== 'Approved') {
          throw new ConflictError(`Payroll must be Approved before finalization (current stage: ${currentStage}).`);
        }
        if (rows.length === 0 || rows.length !== Number(run.employee_count)) {
          throw new ConflictError(`Cannot finalize payroll: run expects ${run.employee_count} snapshots, found ${rows.length}.`);
        }
        const check = this.validatePayrollSnapshotIntegrity(rows, run.client_id, run.payroll_period);
        if (!check.valid) {
          throw new Error(`Cannot finalize payroll: ${check.errors[0]}`);
        }
        nextDbStatus = 'finalized';
        nextStage = 'Finalized';
        break;
      }
      case 'lock': {
        if (run.status !== 'finalized') {
          throw new Error('Payroll run must be Finalized before locking.');
        }
        nextDbStatus = 'locked';
        nextStage = 'Locked';
        break;
      }
      case 'mark_paid': {
        if (!['finalized', 'locked'].includes(run.status)) {
          throw new Error('Payroll run must be Finalized or Locked before marking Paid.');
        }
        nextDbStatus = 'locked';
        nextStage = 'Paid';
        break;
      }
      case 'cancel': {
        if (['finalized', 'locked'].includes(run.status)) {
          throw new Error('Finalized or locked payroll runs cannot be cancelled directly. Use an authorized adjustment.');
        }
        nextDbStatus = 'cancelled';
        nextStage = 'Cancelled';
        break;
      }
    }

    const now = new Date().toISOString();
    const tx = await this.c.transaction('write');
    try {
      if (action === 'finalize') {
        await tx.execute({
          sql: `UPDATE payroll_runs SET status = ?, finalized_by = ?, finalized_at = ?, updated_at = ? WHERE id = ?`,
          args: [nextDbStatus, userId, now, now, runId],
        });
      } else if (hasRunWorkflowCols && action === 'validate' && validationSummaryJson) {
        await tx.execute({
          sql: `UPDATE payroll_runs SET status = ?, validation_summary_json = ?, updated_at = ? WHERE id = ?`,
          args: [nextDbStatus, validationSummaryJson, now, runId],
        });
      } else if (hasRunWorkflowCols && action === 'submit') {
        await tx.execute({
          sql: `UPDATE payroll_runs SET status = ?, submitted_by = ?, submitted_at = ?, updated_at = ? WHERE id = ?`,
          args: [nextDbStatus, userEmail, now, now, runId],
        });
      } else if (hasRunWorkflowCols && action === 'approve') {
        await tx.execute({
          sql: `UPDATE payroll_runs SET status = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?`,
          args: [nextDbStatus, userEmail, now, now, runId],
        });
      } else if (hasRunWorkflowCols && action === 'reject') {
        await tx.execute({
          sql: `UPDATE payroll_runs SET status = ?, rejected_by = ?, rejected_at = ?, rejection_reason = ?, updated_at = ? WHERE id = ?`,
          args: [nextDbStatus, userEmail, now, remarks?.trim() || '', now, runId],
        });
      } else {
        await tx.execute({
          sql: `UPDATE payroll_runs SET status = ?, updated_at = ? WHERE id = ?`,
          args: [nextDbStatus, now, runId],
        });
      }

      await tx.execute({
        sql: `INSERT INTO payroll_approvals (
                id, payroll_run_id, action, from_status, to_status,
                calculation_version, performed_by, performed_at, remarks
              ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        args: [
          `papp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          runId,
          action,
          currentStage,
          nextStage,
          userEmail,
          now,
          remarks || `Status transitioned from ${currentStage} to ${nextStage}`,
        ],
      });

      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }

    const updatedSnap = await this.getPayrollRunSnapshot({ runId });
    if (!updatedSnap) {
      throw new Error(`Payroll run '${runId}' not found after transition.`);
    }
    return {
      ...updatedSnap,
      toStatus: nextStage,
      ...(validationSummaryObj
        ? {
            validationPassed: validationSummaryObj.valid,
            validationSummary: validationSummaryObj,
          }
        : {}),
    };
  }

  /**
   * Compute a deterministic SHA-256 digest of saved payroll snapshot rows for integrity monitoring.
   */
  public computeSnapshotHash(rows: ProcessedPayrollEmployeeRow[]): string {
    const canonical = [...rows]
      .sort((a, b) => a.employeeId.localeCompare(b.employeeId))
      .map((r) => [
        r.employeeId,
        r.clientId,
        r.period,
        Math.round(r.totalEarnings * 100),
        Math.round(r.totalDeductions * 100),
        Math.round(r.netPay * 100),
        Math.round(r.totalCtc * 100),
      ].join(':'))
      .join('|');
    return crypto.createHash('sha256').update(canonical).digest('hex');
  }

  /**
   * Atomically replace and verify all employee snapshot rows inside an open write transaction.
   * Any validation error, duplicate employee ID, cross-company leak, or post-insert count/total
   * mismatch throws so the caller's transaction rolls back completely.
   */
  private async replaceRunSnapshotsAtomically(
    tx: Awaited<ReturnType<Client['transaction']>>,
    params: {
      runId: string;
      clientId: string;
      period: string;
      rows: ProcessedPayrollEmployeeRow[];
      expectedDeductionsPaise: number;
      expectedNetPayablePaise: number;
      now: string;
    }
  ): Promise<string> {
    const { runId, clientId, period, rows, expectedDeductionsPaise, expectedNetPayablePaise, now } = params;
    if (!runId || !clientId || !period) {
      throw new Error('Atomic snapshot error: runId, clientId, and period are required.');
    }
    if (rows.length === 0) {
      throw new Error('Atomic snapshot error: cannot persist a payroll run with 0 employee snapshots.');
    }

    const seenEmployeeIds = new Set<string>();
    for (const r of rows) {
      if (!r.employeeId) {
        throw new Error('Atomic snapshot error: encountered employee row without employeeId.');
      }
      if (seenEmployeeIds.has(r.employeeId)) {
        throw new Error(`Atomic snapshot error: duplicate employeeId ${r.employeeId} in run ${runId}.`);
      }
      seenEmployeeIds.add(r.employeeId);
      if (r.clientId !== clientId || r.period !== period) {
        throw new Error(
          `Atomic snapshot error: cross-company or period mismatch for ${r.employeeCode} (expected ${clientId}/${period}, got ${r.clientId}/${r.period}).`
        );
      }
    }

    await tx.execute({
      sql: `DELETE FROM payroll_employee_details WHERE payroll_run_id = ?`,
      args: [runId],
    });

    for (const r of rows) {
      const snapshotJson = JSON.stringify(r);
      await tx.execute({
        sql: `INSERT INTO payroll_employee_details (
                id, payroll_run_id, employee_id, structure_id,
                fixed_gross_paise, earned_gross_paise, total_deductions_paise,
                net_payable_paise, employer_cost_paise,
                present_days, absent_days, half_days, paid_leaves,
                weekly_offs, holidays, payable_days, ot_hours,
                snapshot_json, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
        args: [
          `ped_${runId}_${r.employeeId}`,
          runId,
          r.employeeId,
          r.structureId || 'auto',
          Math.round(r.actualGross * 100),
          Math.round(r.totalEarnings * 100),
          Math.round(r.totalDeductions * 100),
          Math.round(r.netPay * 100),
          Math.round(r.totalCtc * 100),
          r.presentDays,
          r.absentDays,
          r.halfDays,
          r.weeklyOffs,
          r.holidays,
          r.payableDays,
          r.otHours,
          snapshotJson,
          now,
        ],
      });
    }

    const verifyRes = await tx.execute({
      sql: `SELECT COUNT(*) as cnt,
                   COALESCE(SUM(total_deductions_paise), 0) as sumDed,
                   COALESCE(SUM(net_payable_paise), 0) as sumNet
            FROM payroll_employee_details
            WHERE payroll_run_id = ?`,
      args: [runId],
    });
    const row = verifyRes.rows[0] as any;
    const cnt = Number(row?.cnt || 0);
    const sumDed = Number(row?.sumDed || 0);
    const sumNet = Number(row?.sumNet || 0);

    if (cnt !== rows.length) {
      throw new Error(`Atomic snapshot verification failed: expected ${rows.length} rows, found ${cnt}.`);
    }
    if (sumDed !== expectedDeductionsPaise || sumNet !== expectedNetPayablePaise) {
      throw new Error(
        `Atomic snapshot totals mismatch: expected ded=${expectedDeductionsPaise}/net=${expectedNetPayablePaise}, got ded=${sumDed}/net=${sumNet}.`
      );
    }

    return this.computeSnapshotHash(rows);
  }
}
