import type { Client } from '@libsql/client';
import { getDatabaseClient, queryAll, queryOne, execute } from '../db/sqlite';
import { AttendanceRepository } from '../db/repositories/attendanceRepository';
import { SalaryRepository } from '../db/repositories/salaryRepository';
import { FormulaExecutionEngine, EmployeeFormulaContext } from './formulaExecutionEngine';
import { calculateMonthCalendarMetrics, MonthCalendarMetrics } from '../attendance/workCalendarHelper';
import { getCompanyMonthCalendarMetrics } from '../attendance/calendarConfigRepo';
import { calculateReferenceRates } from './rateCalculator';
import { getEmployeeMonthEligibility } from '../attendance/calculations';
import {
  calculateEarnedVariableTransport,
  calculateEarnedWashingAllowance,
  getConfiguredComponentCodes,
  getComponentAmountPaise,
} from './dynamicComponents';

export interface EmployeeEarningsResult {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  designation: string;
  department: string;
  clientId: string;
  clientName: string;
  month: string;

  // Validation & status flags
  hasStructure: boolean;
  hasAttendance: boolean;
  hasEarnedRecord: boolean;
  status: 'draft' | 'submitted' | 'approved' | 'not_entered';
  remarks?: string;
  warnings: string[];

  // Attendance metrics (reference)
  totalCalendarDays: number;
  scheduledWeeklyOffDays?: number;
  scheduledWorkingDays?: number;
  periodDays: number;
  workingDays: number;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  paidLeaves: number;
  weeklyOffs: number;
  holidays: number;
  publicHolidays: number;
  unpaidLeaves: number;
  payableDays: number;
  otHours: number;
  incentiveHours: number;
  applicableWorkingDays: number;
  eligiblePaidDays: number;

  // 1. Actual Earnings (Salary Master - Contractual Baseline)
  actualBasic: number;
  actualDa: number;
  actualBasicPlusDa: number; // Reference subtotal: Actual Basic + Actual DA
  actualHra: number;
  actualOtherAllowance: number;
  actualElWages: number;
  actualConveyance?: number;
  actualVariableTransport?: number;
  actualWashingAllowance?: number;
  configuredComponents?: string[];
  totalActualEarnings: number;
  ratePerDay: number; // Reference daily wage rate (₹) from Salary Master
  incentiveRatePerHour: number; // Reference hourly incentive rate (₹) from Salary Master

  // 2. Earned Earnings (Monthly Manual Input)
  earnedBasic: number;
  earnedDa: number;
  earnedBasicPlusDa: number; // Reference subtotal: Earned Basic + Earned DA
  earnedHra: number;
  earnedOtherAllowance: number;
  earnedElWages: number;
  earnedConveyance?: number;
  earnedVariableTransport?: number;
  earnedWashingAllowance?: number;
  totalEarnedSalary: number;

  // 3. Additional Earnings (Monthly Manual Input)
  attendanceBonus: number;
  incentiveEarnings: number;
  bonus: number;
  totalAdditionalEarnings: number;

  // 4. Grand Total Earnings (Sum of Earned + Additional)
  totalEarnings: number;

  // 5. Formula Builder Auto-Execution & Overrides Metadata
  isBonusAutoCalculated?: boolean;
  isIncentiveAutoCalculated?: boolean;
  isAttendanceBonusAutoCalculated?: boolean;
  isOtherAllowanceAutoCalculated?: boolean;
  isBonusOverridden?: boolean;
  isIncentiveOverridden?: boolean;
  isAttendanceBonusOverridden?: boolean;
  isOtherAllowanceOverridden?: boolean;
  formulaVersions?: Record<string, number>;
  calculationDetails?: Record<string, any>;

  updatedAt?: string | null;
}

export interface MonthlyEarnedEntryInput {
  employeeId: string;
  month: string;
  clientId?: string;
  earnedBasic: number;
  earnedDa: number;
  earnedHra: number;
  earnedOtherAllowance: number;
  earnedElWages: number;
  earnedConveyance?: number;
  earnedVariableTransport?: number;
  earnedWashingAllowance?: number;
  attendanceBonus?: number;
  incentive?: number;
  bonus?: number;
  incentiveHours?: number;
  isBonusOverridden?: boolean;
  isIncentiveOverridden?: boolean;
  isAttendanceBonusOverridden?: boolean;
  isOtherAllowanceOverridden?: boolean;
  formulaVersions?: Record<string, number>;
  calculationDetails?: Record<string, any>;
  status?: 'draft' | 'submitted' | 'approved';
  remarks?: string;
}

interface CachedLedger {
  results: EmployeeEarningsResult[];
  summary: { totalActual: number; totalEarned: number; totalAdditional: number; totalEarnings: number };
  calendarMetrics?: MonthCalendarMetrics;
  timestamp: number;
}

const ledgerMemoryCache = new Map<string, CachedLedger>();
const LEDGER_CACHE_TTL_MS = 30000; // 30-second server cache for instant repeat navigation

export function invalidateEarningsLedgerCache() {
  ledgerMemoryCache.clear();
}

export function isEmployeeEligibleForPayrollPeriod(
  emp: {
    status?: string | null;
    date_of_joining?: string | null;
    relieving_date?: string | null;
    spot_resignation_date?: string | null;
  },
  period: string
): boolean {
  const status = String(emp.status || 'active').toLowerCase().trim();
  if (status === 'archived' || status === 'inactive') {
    return false;
  }

  const parts = String(period || '').split('-');
  if (parts.length !== 2) return true;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return true;
  }

  const periodStart = `${parts[0]}-${parts[1]}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const periodEnd = `${parts[0]}-${parts[1]}-${String(lastDay).padStart(2, '0')}`;

  const doj = emp.date_of_joining ? String(emp.date_of_joining).slice(0, 10) : null;
  if (doj && /^\d{4}-\d{2}-\d{2}$/.test(doj) && doj > periodEnd) {
    return false;
  }

  const rawExit = emp.relieving_date || emp.spot_resignation_date || null;
  const exitDate = rawExit ? String(rawExit).slice(0, 10) : null;
  if (exitDate && /^\d{4}-\d{2}-\d{2}$/.test(exitDate) && exitDate < periodStart) {
    return false;
  }

  return true;
}

export class EarningsEngine {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  /**
   * Save monthly earned salary inputs entered manually by HR/Admin
   * Guarantees exact storage of earned values without overwriting Salary Master
   */
  async saveMonthlyEarnedEntries(
    entries: MonthlyEarnedEntryInput[],
    userEmail = 'admin-local'
  ): Promise<{ savedCount: number }> {
    const now = new Date().toISOString();
    let savedCount = 0;

    const [salCols, merCols] = await Promise.all([
      queryAll<{ name: string }>({ sql: `PRAGMA table_info(salary_structures)` }, this.c),
      queryAll<{ name: string }>({ sql: `PRAGMA table_info(monthly_earnings_records)` }, this.c),
    ]);
    const hasSalConveyanceCol = salCols.some((col) => col.name === 'conveyance_paise');
    const hasMerConveyanceCols =
      merCols.some((col) => col.name === 'actual_conveyance_paise') &&
      merCols.some((col) => col.name === 'earned_conveyance_paise');
    const hasOtherOverriddenCol = merCols.some((col) => col.name === 'is_other_allowance_overridden');

    for (const item of entries) {
      const {
        employeeId,
        month,
        earnedBasic,
        earnedDa,
        earnedHra,
        earnedOtherAllowance,
        earnedElWages,
        earnedConveyance = 0,
        attendanceBonus = 0,
        incentive = 0,
        bonus = 0,
        incentiveHours = 0,
        status = 'draft',
        remarks = '',
      } = item;

      // Validate inputs: reject negative amounts on non-adjustment components (incentive/incentiveHours may be signed)
      if (
        !Number.isFinite(incentive) ||
        !Number.isFinite(incentiveHours) ||
        earnedBasic < 0 ||
        earnedDa < 0 ||
        earnedHra < 0 ||
        earnedOtherAllowance < 0 ||
        earnedElWages < 0 ||
        earnedConveyance < 0 ||
        attendanceBonus < 0 ||
        bonus < 0
      ) {
        throw new Error(
          `Validation Error: Negative earnings inputs are not permitted for Employee ID ${employeeId}. All amounts must be >= 0.`
        );
      }

      // 1. Fetch current employee's client and active salary master
      const convFallbackSubquery = `(SELECT amount_paise FROM salary_structure_components WHERE structure_id = s.id AND code = 'conveyance' LIMIT 1)`;
      const emp = await queryOne<{
        current_client_id: string;
        structure_id: string | null;
        basic_paise: number;
        da_paise: number;
        hra_paise: number;
        other_allowance_paise: number;
        el_wages_paise: number;
        conveyance_paise: number;
        variable_transport_paise: number;
        washing_allowance_paise: number;
        total_actual_earnings_paise: number;
        rate_per_day_paise: number;
        incentive_rate_per_hour_paise: number;
      }>(
        {
          sql: `SELECT e.current_client_id,
                       s.id as structure_id,
                       COALESCE(s.basic_paise, 0) as basic_paise,
                       COALESCE(s.da_paise, 0) as da_paise,
                       COALESCE(s.hra_paise, 0) as hra_paise,
                       COALESCE(s.other_allowance_paise, 0) as other_allowance_paise,
                       COALESCE(s.el_wages_paise, 0) as el_wages_paise,
                       ${
                         hasSalConveyanceCol
                           ? `COALESCE(NULLIF(s.conveyance_paise, 0), ${convFallbackSubquery}, 0)`
                           : `COALESCE(${convFallbackSubquery}, 0)`
                       } as conveyance_paise,
                       COALESCE((SELECT amount_paise FROM salary_structure_components WHERE structure_id = s.id AND code = 'variable_transport' LIMIT 1), 0) as variable_transport_paise,
                       COALESCE((SELECT amount_paise FROM salary_structure_components WHERE structure_id = s.id AND code = 'washing_allowance' LIMIT 1), 0) as washing_allowance_paise,
                       COALESCE(s.total_actual_earnings_paise, 0) as total_actual_earnings_paise,
                       COALESCE(s.rate_per_day_paise, 0) as rate_per_day_paise,
                       COALESCE(s.incentive_rate_per_hour_paise, 0) as incentive_rate_per_hour_paise
                FROM employees e
                LEFT JOIN salary_structures s ON s.id = (
                  SELECT id FROM salary_structures
                  WHERE employee_id = e.id AND is_active = 1
                  ORDER BY version DESC, effective_from DESC
                  LIMIT 1
                )
                WHERE e.id = ?`,
          args: [employeeId],
        },
        this.c
      );

      if (!emp) continue;

      const clientId = item.clientId || emp.current_client_id;
      const actualBasicPaise = emp.basic_paise;
      const actualDaPaise = emp.da_paise;
      const actualHraPaise = emp.hra_paise;
      const actualOtherPaise = emp.other_allowance_paise;
      const actualElPaise = emp.el_wages_paise;
      const actualConveyancePaise = Number(emp.conveyance_paise || 0);
      const actualVarTransportPaise = Number(emp.variable_transport_paise || 0);
      const actualWashingPaise = Number(emp.washing_allowance_paise || 0);
      const totalActualPaise =
        emp.total_actual_earnings_paise ||
        actualBasicPaise +
          actualDaPaise +
          actualHraPaise +
          actualOtherPaise +
          actualElPaise +
          actualConveyancePaise +
          actualVarTransportPaise +
          actualWashingPaise;

      // 2. Fetch attendance snapshot as reference
      const [yStr, mStr] = month.split('-');
      const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();

      // 2. Fetch attendance snapshot using the approved business rule:
      // Payable Days = Present + Public Holidays + (Half Days * 0.5) (Exclude WO and A)
      const attSummary = await queryOne<{
        total_present: number;
        total_half_days: number;
        total_holidays: number;
        total_working_days: number;
      }>(
        {
          sql: `SELECT 
                  SUM(CASE WHEN status IN ('P', 'CO', 'CL') THEN 1 ELSE 0 END) as total_present,
                  SUM(CASE WHEN status = 'HD' THEN 1 ELSE 0 END) as total_half_days,
                  SUM(CASE WHEN status IN ('H', 'PH', 'NH') THEN 1 ELSE 0 END) as total_holidays,
                  SUM(CASE WHEN status NOT IN ('WO', 'A') THEN 1 ELSE 0 END) as total_working_days
                FROM daily_attendance
                WHERE employee_id = ? AND date LIKE ?`,
          args: [employeeId, `${month}%`],
        },
        this.c
      );

      const p = Number(attSummary?.total_present || 0);
      const hd = Number(attSummary?.total_half_days || 0);
      const ph = Number(attSummary?.total_holidays || 0);
      const eligiblePaidDays = p + ph + (hd * 0.5);
      const applicableWorkingDays = Number(attSummary?.total_working_days || daysInMonth);

      // 3. Exact manual earned values converted to paise
      const earnedBasicPaise = Math.round(Number(earnedBasic || 0) * 100);
      const earnedDaPaise = Math.round(Number(earnedDa || 0) * 100);
      const earnedHraPaise = Math.round(Number(earnedHra || 0) * 100);
      const earnedOtherPaise = Math.round(Number(earnedOtherAllowance || 0) * 100);
      const earnedElPaise = Math.round(Number(earnedElWages || 0) * 100);
      const computedEarnedConveyanceRupees =
        actualConveyancePaise > 0 && eligiblePaidDays > 0
          ? Math.round(((actualConveyancePaise / 100) / 30) * eligiblePaidDays)
          : 0;
      const earnedConveyancePaise =
        item.earnedConveyance !== undefined
          ? Math.round(Number(item.earnedConveyance || 0) * 100)
          : Math.round(computedEarnedConveyanceRupees * 100);

      const computedEarnedVarTransportRupees = calculateEarnedVariableTransport(
        actualVarTransportPaise / 100,
        daysInMonth,
        eligiblePaidDays
      );
      const earnedVarTransportRupees =
        item.earnedVariableTransport !== undefined
          ? Number(item.earnedVariableTransport || 0)
          : computedEarnedVarTransportRupees;
      const earnedVarTransportPaise = Math.round(earnedVarTransportRupees * 100);

      const computedEarnedWashingRupees = calculateEarnedWashingAllowance(
        actualWashingPaise / 100,
        daysInMonth,
        eligiblePaidDays
      );
      const earnedWashingRupees =
        item.earnedWashingAllowance !== undefined
          ? Number(item.earnedWashingAllowance || 0)
          : computedEarnedWashingRupees;
      const earnedWashingPaise = Math.round(earnedWashingRupees * 100);

      const attBonusPaise = Math.round(Number(attendanceBonus || 0) * 100);
      const incentivePaise = Math.round(Number(incentive || 0) * 100);
      const bonusPaise = Math.round(Number(bonus || 0) * 100);

      const totalEarnedSalaryPaise =
        earnedBasicPaise +
        earnedDaPaise +
        earnedHraPaise +
        earnedOtherPaise +
        earnedElPaise +
        earnedConveyancePaise +
        earnedVarTransportPaise +
        earnedWashingPaise;
      const totalAdditionalPaise = attBonusPaise + incentivePaise + bonusPaise;
      const totalEarningsPaise = totalEarnedSalaryPaise + totalAdditionalPaise;

      const recordId = `mer_${month}_${employeeId}`;
      const formulaVersionsJson = item.formulaVersions ? JSON.stringify(item.formulaVersions) : null;
      const mergedCalculationDetails = {
        ...(item.calculationDetails || {}),
        actualVariableTransport: actualVarTransportPaise / 100,
        earnedVariableTransport: earnedVarTransportRupees,
        actualWashingAllowance: actualWashingPaise / 100,
        earnedWashingAllowance: earnedWashingRupees,
        isOtherAllowanceOverridden: Boolean(item.isOtherAllowanceOverridden),
      };
      const calculationDetailsJson = JSON.stringify(mergedCalculationDetails);
      const isBonusOverridden = item.isBonusOverridden ? 1 : 0;
      const isIncentiveOverridden = item.isIncentiveOverridden ? 1 : 0;
      const isAttendanceBonusOverridden = item.isAttendanceBonusOverridden ? 1 : 0;
      const isOtherAllowanceOverridden = item.isOtherAllowanceOverridden ? 1 : 0;

      await execute(
        {
          sql: `INSERT INTO monthly_earnings_records (
            id, month, employee_id, client_id, actual_basic_paise, actual_da_paise,
            actual_hra_paise, actual_other_allowance_paise, actual_el_wages_paise,
            total_actual_earnings_paise, rate_per_day_paise, incentive_rate_per_hour_paise, incentive_hours,
            applicable_working_days, eligible_paid_days,
            earned_basic_paise, earned_da_paise, earned_hra_paise, earned_other_allowance_paise,
            earned_el_wages_paise, attendance_bonus_paise, incentive_paise, bonus_paise,
            total_earnings_paise, status, remarks, created_by, created_at, updated_at,
            formula_versions_json, calculation_details_json,
            is_bonus_overridden, is_incentive_overridden, is_attendance_bonus_overridden${hasOtherOverriddenCol ? ', is_other_allowance_overridden' : ''}${hasMerConveyanceCols ? ', actual_conveyance_paise, earned_conveyance_paise' : ''}
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${hasOtherOverriddenCol ? ', ?' : ''}${hasMerConveyanceCols ? ', ?, ?' : ''})
          ON CONFLICT(month, employee_id) DO UPDATE SET
            actual_basic_paise = excluded.actual_basic_paise,
            actual_da_paise = excluded.actual_da_paise,
            actual_hra_paise = excluded.actual_hra_paise,
            actual_other_allowance_paise = excluded.actual_other_allowance_paise,
            actual_el_wages_paise = excluded.actual_el_wages_paise,
            total_actual_earnings_paise = excluded.total_actual_earnings_paise,
            rate_per_day_paise = excluded.rate_per_day_paise,
            incentive_rate_per_hour_paise = excluded.incentive_rate_per_hour_paise,
            incentive_hours = excluded.incentive_hours,
            applicable_working_days = excluded.applicable_working_days,
            eligible_paid_days = excluded.eligible_paid_days,
            earned_basic_paise = excluded.earned_basic_paise,
            earned_da_paise = excluded.earned_da_paise,
            earned_hra_paise = excluded.earned_hra_paise,
            earned_other_allowance_paise = excluded.earned_other_allowance_paise,
            earned_el_wages_paise = excluded.earned_el_wages_paise,
            attendance_bonus_paise = excluded.attendance_bonus_paise,
            incentive_paise = excluded.incentive_paise,
            bonus_paise = excluded.bonus_paise,
            total_earnings_paise = excluded.total_earnings_paise,
            status = excluded.status,
            remarks = excluded.remarks,
            created_by = excluded.created_by,
            updated_at = excluded.updated_at,
            formula_versions_json = COALESCE(excluded.formula_versions_json, monthly_earnings_records.formula_versions_json),
            calculation_details_json = COALESCE(excluded.calculation_details_json, monthly_earnings_records.calculation_details_json),
            is_bonus_overridden = excluded.is_bonus_overridden,
            is_incentive_overridden = excluded.is_incentive_overridden,
            is_attendance_bonus_overridden = excluded.is_attendance_bonus_overridden${hasOtherOverriddenCol ? ',\n            is_other_allowance_overridden = excluded.is_other_allowance_overridden' : ''}${hasMerConveyanceCols ? ',\n            actual_conveyance_paise = excluded.actual_conveyance_paise,\n            earned_conveyance_paise = excluded.earned_conveyance_paise' : ''}`,
          args: [
            recordId,
            month,
            employeeId,
            clientId,
            actualBasicPaise,
            actualDaPaise,
            actualHraPaise,
            actualOtherPaise,
            actualElPaise,
            totalActualPaise,
            emp.rate_per_day_paise || 0,
            emp.incentive_rate_per_hour_paise || 0,
            Number(incentiveHours) || 0,
            applicableWorkingDays,
            eligiblePaidDays,
            earnedBasicPaise,
            earnedDaPaise,
            earnedHraPaise,
            earnedOtherPaise,
            earnedElPaise,
            attBonusPaise,
            incentivePaise,
            bonusPaise,
            totalEarningsPaise,
            status,
            remarks,
            userEmail,
            now,
            now,
            formulaVersionsJson,
            calculationDetailsJson,
            isBonusOverridden,
            isIncentiveOverridden,
            isAttendanceBonusOverridden,
            ...(hasOtherOverriddenCol ? [isOtherAllowanceOverridden] : []),
            ...(hasMerConveyanceCols ? [actualConveyancePaise, earnedConveyancePaise] : []),
          ],
        },
        this.c
      );

      // Audit Log Entry
      await execute(
        {
          sql: `INSERT INTO audit_logs (
            id, user_id, user_email, action, module, record_id, client_id,
            previous_value_json, new_value_json, reason, ip_address, timestamp
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            userEmail,
            userEmail,
            status === 'submitted'
              ? 'SUBMIT_MONTHLY_EARNINGS'
              : status === 'approved'
              ? 'APPROVE_MONTHLY_EARNINGS'
              : 'SAVE_MONTHLY_EARNINGS_DRAFT',
            'salary',
            recordId,
            clientId,
            null,
            JSON.stringify({
              month,
              employeeId,
              earnedBasic,
              earnedDa,
              earnedHra,
              earnedOtherAllowance,
              earnedElWages,
              attendanceBonus,
              incentive,
              bonus,
              totalEarnings: totalEarningsPaise / 100,
              status,
              remarks,
            }),
            remarks || `Monthly earnings ${status}`,
            '127.0.0.1',
            now,
          ],
        },
        this.c
      ).catch((e) => {
        console.warn('Failed to insert audit log:', e);
      });

      savedCount++;
    }

    invalidateEarningsLedgerCache();
    return { savedCount };
  }

  /**
   * Bulk-approve eligible ('submitted' or 'pending') monthly earnings records for a month and optional company.
   * Never approves 'draft', 'rejected', already 'approved', or invalid (negative/broken) records.
   */
  async approveAllMonthlyEarnings(params: {
    month: string;
    clientId?: string;
    userId: string;
    userEmail: string;
    employeeIds?: string[];
  }): Promise<{
    totalEligible: number;
    approvedCount: number;
    failedCount: number;
    skippedCount: number;
    approvedEmployeeIds: string[];
    failedRecords: Array<{ employeeId: string; employeeCode: string; employeeName: string; reason: string }>;
    skippedRecords: Array<{ employeeId: string; employeeCode: string; employeeName: string; reason: string }>;
  }> {
    const { month, clientId, userId, userEmail, employeeIds } = params;
    const now = new Date().toISOString();

    const conditions: string[] = ['m.month = ?'];
    const args: any[] = [month];
    if (clientId && clientId !== 'all') {
      conditions.push('COALESCE(m.client_id, e.current_client_id) = ?');
      args.push(clientId);
    }

    const records = await queryAll<{
      id: string;
      employee_id: string;
      employee_code: string;
      employee_name: string;
      client_id: string | null;
      current_client_id: string | null;
      status: string;
      earned_basic_paise: number;
      earned_da_paise: number;
      earned_hra_paise: number;
      earned_other_allowance_paise: number;
      earned_el_wages_paise: number;
      attendance_bonus_paise: number;
      incentive_paise: number;
      bonus_paise: number;
      total_earnings_paise: number;
    }>(
      {
        sql: `SELECT m.id, m.employee_id, e.employee_code, e.name as employee_name,
                     m.client_id, e.current_client_id, m.status,
                     m.earned_basic_paise, m.earned_da_paise, m.earned_hra_paise,
                     m.earned_other_allowance_paise, m.earned_el_wages_paise,
                     m.attendance_bonus_paise, m.incentive_paise, m.bonus_paise,
                     m.total_earnings_paise
              FROM monthly_earnings_records m
              JOIN employees e ON m.employee_id = e.id
              WHERE ${conditions.join(' AND ')}
              ORDER BY e.employee_code ASC`,
        args,
      },
      this.c
    );

    const empFilter =
      Array.isArray(employeeIds) && employeeIds.length > 0 ? new Set(employeeIds) : null;

    let totalEligible = 0;
    let approvedCount = 0;
    const approvedEmployeeIds: string[] = [];
    const failedRecords: Array<{ employeeId: string; employeeCode: string; employeeName: string; reason: string }> = [];
    const skippedRecords: Array<{ employeeId: string; employeeCode: string; employeeName: string; reason: string }> = [];

    for (const rec of records) {
      if (empFilter && !empFilter.has(rec.employee_id)) {
        continue;
      }

      const st = String(rec.status || '').toLowerCase();
      if (st === 'approved') {
        skippedRecords.push({
          employeeId: rec.employee_id,
          employeeCode: rec.employee_code,
          employeeName: rec.employee_name,
          reason: 'Already approved',
        });
        continue;
      }

      if (st !== 'submitted' && st !== 'pending') {
        skippedRecords.push({
          employeeId: rec.employee_id,
          employeeCode: rec.employee_code,
          employeeName: rec.employee_name,
          reason: `Status is '${rec.status || 'draft'}' — only Submitted or Pending records can be approved`,
        });
        continue;
      }

      totalEligible++;

      const hasNegative =
        rec.earned_basic_paise < 0 ||
        rec.earned_da_paise < 0 ||
        rec.earned_hra_paise < 0 ||
        rec.earned_other_allowance_paise < 0 ||
        rec.earned_el_wages_paise < 0 ||
        rec.attendance_bonus_paise < 0 ||
        rec.bonus_paise < 0 ||
        rec.total_earnings_paise < 0;

      if (hasNegative) {
        failedRecords.push({
          employeeId: rec.employee_id,
          employeeCode: rec.employee_code,
          employeeName: rec.employee_name,
          reason: 'Negative earnings values are not permitted',
        });
        continue;
      }

      const resolvedClientId = rec.client_id || rec.current_client_id;
      if (!resolvedClientId) {
        failedRecords.push({
          employeeId: rec.employee_id,
          employeeCode: rec.employee_code,
          employeeName: rec.employee_name,
          reason: 'Missing client company association',
        });
        continue;
      }

      try {
        const res = await execute(
          {
            sql: `UPDATE monthly_earnings_records
                  SET status = 'approved', updated_at = ?
                  WHERE id = ? AND status IN ('submitted', 'pending')`,
            args: [now, rec.id],
          },
          this.c
        );
        if (res.rowsAffected > 0) {
          approvedCount++;
          approvedEmployeeIds.push(rec.employee_id);
        } else {
          skippedRecords.push({
            employeeId: rec.employee_id,
            employeeCode: rec.employee_code,
            employeeName: rec.employee_name,
            reason: 'Status changed concurrently before approval',
          });
        }
      } catch (err: any) {
        failedRecords.push({
          employeeId: rec.employee_id,
          employeeCode: rec.employee_code,
          employeeName: rec.employee_name,
          reason: err?.message || 'Database update failed',
        });
      }
    }

    if (approvedCount > 0) {
      const auditId = `aud_appall_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await execute(
        {
          sql: `INSERT INTO audit_logs (
                  id, user_id, user_email, action, module, record_id, client_id,
                  previous_value_json, new_value_json, reason, ip_address, timestamp
                ) VALUES (?, ?, ?, 'APPROVE_ALL_MONTHLY_EARNINGS', 'salary', ?, ?, ?, ?, ?, '127.0.0.1', ?)`,
          args: [
            auditId,
            userId,
            userEmail,
            `${month}_${clientId || 'all'}`,
            clientId && clientId !== 'all' ? clientId : null,
            JSON.stringify({ month, totalEligible }),
            JSON.stringify({
              approvedCount,
              failedCount: failedRecords.length,
              skippedCount: skippedRecords.length,
              approvedEmployeeIds,
            }),
            `Bulk approved ${approvedCount} monthly earnings input(s) for ${month}`,
            now,
          ],
        },
        this.c
      ).catch((e) => {
        console.warn('Failed to insert audit log:', e);
      });
      invalidateEarningsLedgerCache();
    }

    return {
      totalEligible,
      approvedCount,
      failedCount: failedRecords.length,
      skippedCount: skippedRecords.length,
      approvedEmployeeIds,
      failedRecords,
      skippedRecords,
    };
  }

  /**
   * Retrieve monthly earnings ledger for a given month (YYYY-MM)
   * Separates Fixed Salary Master from Manually Entered Monthly Earned Salary
   */
  async getMonthlyEarningsLedger(options: {
    month: string;
    clientId?: string | null;
    weeklyOffWeekdays?: number[];
    includeUnmarked?: boolean;
  }): Promise<{
    results: EmployeeEarningsResult[];
    summary: { totalActual: number; totalEarned: number; totalAdditional: number; totalEarnings: number };
    calendarMetrics?: MonthCalendarMetrics;
  }> {
    const { month, clientId, weeklyOffWeekdays, includeUnmarked = false } = options;
    const cacheKey = `${month}_${clientId || 'all'}_${(weeklyOffWeekdays || [0]).join('-')}_${includeUnmarked ? '1' : '0'}`;
    const cached = ledgerMemoryCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < LEDGER_CACHE_TTL_MS) {
      return {
        results: cached.results,
        summary: cached.summary,
        calendarMetrics: (cached as any).calendarMetrics,
      };
    }

    const attendanceRepo = new AttendanceRepository(this.c);
    const formulaEngine = new FormulaExecutionEngine(this.c);

    const [yearStr, monthStr] = month.split('-');
    const pYear = parseInt(yearStr, 10) || new Date().getFullYear();
    const pMonth = parseInt(monthStr, 10) || new Date().getMonth() + 1;

    const clientCondition = clientId && clientId !== 'all' ? 'AND e.current_client_id = ?' : '';
    const clientArgs = clientId && clientId !== 'all' ? [clientId] : [];

    const ssCols = await queryAll<{ name: string }>({ sql: `PRAGMA table_info(salary_structures)`, args: [] }, this.c);
    const hasConveyanceCol = ssCols.some((c) => c.name === 'conveyance_paise');
    const convFallbackSubquery = `(SELECT amount_paise FROM salary_structure_components WHERE structure_id = s.id AND code = 'conveyance' LIMIT 1)`;
    const conveyanceSelect = hasConveyanceCol
      ? `COALESCE(NULLIF(s.conveyance_paise, 0), ${convFallbackSubquery}, 0) as conveyance_paise,`
      : `COALESCE(${convFallbackSubquery}, 0) as conveyance_paise,`;

    // Execute independent ledger read queries in parallel
    const [calendarMetrics, allCompanyEmployees, attendanceSummaries, savedRecords] = await Promise.all([
      getCompanyMonthCalendarMetrics(month, clientId || undefined, this.c, weeklyOffWeekdays || [0]),
      queryAll<{
        id: string;
        employee_code: string;
        name: string;
        status: string;
        date_of_joining: string | null;
        relieving_date: string | null;
        spot_resignation_date: string | null;
        designation: string;
        department: string;
        current_client_id: string;
        client_name: string;
        structure_id: string | null;
        basic_paise: number;
        da_paise: number;
        hra_paise: number;
        other_allowance_paise: number;
        el_wages_paise: number;
        conveyance_paise: number;
        total_actual_earnings_paise: number;
        rate_per_day_paise: number;
        incentive_rate_per_hour_paise: number;
      }>(
        {
          sql: `SELECT e.id, 
                       e.employee_code, 
                       e.name, 
                       e.status,
                       e.date_of_joining,
                       e.relieving_date,
                       e.spot_resignation_date,
                       COALESCE(e.designation, 'Staff') as designation,
                       COALESCE(e.department, 'Operations') as department,
                       e.current_client_id,
                       c.name as client_name,
                       s.id as structure_id,
                       COALESCE(s.basic_paise, 0) as basic_paise,
                       COALESCE(s.da_paise, 0) as da_paise,
                       COALESCE(s.hra_paise, 0) as hra_paise,
                       COALESCE(s.other_allowance_paise, 0) as other_allowance_paise,
                       COALESCE(s.el_wages_paise, 0) as el_wages_paise,
                       ${conveyanceSelect}
                       COALESCE(s.total_actual_earnings_paise, 0) as total_actual_earnings_paise,
                       COALESCE(s.rate_per_day_paise, 0) as rate_per_day_paise,
                       COALESCE(s.incentive_rate_per_hour_paise, 0) as incentive_rate_per_hour_paise
                FROM employees e
                LEFT JOIN client_companies c ON e.current_client_id = c.id
                LEFT JOIN salary_structures s ON s.id = (
                  SELECT id FROM salary_structures 
                  WHERE employee_id = e.id AND is_active = 1 
                    AND (client_id = e.current_client_id OR client_id IS NULL)
                  ORDER BY version DESC, effective_from DESC 
                  LIMIT 1
                )
                WHERE e.status NOT IN ('archived', 'inactive') ${clientCondition}
                ORDER BY e.employee_code ASC`,
          args: clientArgs,
        },
        this.c
      ),
      attendanceRepo.getComprehensiveMonthlySummary({
        month,
        clientId: clientId || undefined,
      }),
      queryAll<{
        id: string;
        employee_id: string;
        client_id: string;
        earned_basic_paise: number;
        earned_da_paise: number;
        earned_hra_paise: number;
        earned_other_allowance_paise: number;
        earned_el_wages_paise: number;
        attendance_bonus_paise: number;
        incentive_paise: number;
        bonus_paise: number;
        rate_per_day_paise?: number;
        incentive_rate_per_hour_paise?: number;
        incentive_hours?: number;
        total_earnings_paise: number;
        status: string;
        remarks: string | null;
        updated_at: string;
        formula_versions_json: string | null;
        calculation_details_json: string | null;
        is_bonus_overridden: number | null;
        is_incentive_overridden: number | null;
        is_attendance_bonus_overridden: number | null;
        is_other_allowance_overridden?: number | null;
      }>(
        {
          sql: `SELECT * FROM monthly_earnings_records WHERE month = ?`,
          args: [month],
        },
        this.c
      ),
      formulaEngine.preloadActiveFormulas(month),
    ]);

    const scheduledWeeklyOffDays = calendarMetrics.weeklyOffDays;
    const scheduledWorkingDays = calendarMetrics.scheduledWorkingDays;
    const daysInMonth = calendarMetrics.totalCalendarDays;

    const attMap = new Map<string, (typeof attendanceSummaries)[0]>();
    for (const att of attendanceSummaries) {
      attMap.set(att.employeeId, att);
    }

    // Filter strictly to employees eligible in the period (and present in attendance unless includeUnmarked is requested)
    const employees = allCompanyEmployees.filter((emp) => {
      if (!isEmployeeEligibleForPayrollPeriod(emp, month)) {
        return false;
      }
      if (includeUnmarked) {
        return true;
      }
      const att = attMap.get(emp.id);
      return Boolean(
        att &&
          att.presentDays +
            att.halfDays +
            att.absentDays +
            att.weeklyOffs +
            att.paidLeaves +
            att.holidays +
            (att.publicHolidays || 0) +
            (att.nationalHolidays || 0) +
            (att.festivalHolidays || 0) +
            (att.compensatoryHolidays || 0) +
            (att.casualLeave || 0) +
            (att.generalLeaves || 0) +
            (att.leaveDays || 0) +
            att.unpaidLeaves >
            0
      );
    });

    const savedMap = new Map<string, (typeof savedRecords)[0]>();
    for (const rec of savedRecords) {
      savedMap.set(rec.employee_id, rec);
    }

    const companyCalendarCache = new Map<string, MonthCalendarMetrics>();
    if (clientId && clientId !== 'all') {
      companyCalendarCache.set(clientId, calendarMetrics);
    }

    // Batch-fetch salary_structure_components for all active structures (zero N+1)
    const componentsByStruct = new Map<
      string,
      Array<{ code: string; amount_paise: number; formula_expression: string | null }>
    >();
    const structureIds = Array.from(
      new Set(employees.map((e) => e.structure_id).filter((id): id is string => Boolean(id)))
    );
    const CHUNK_SIZE = 400;
    for (let i = 0; i < structureIds.length; i += CHUNK_SIZE) {
      const chunk = structureIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const compRows = await queryAll<{
        structure_id: string;
        code: string;
        amount_paise: number;
        formula_expression: string | null;
      }>(
        {
          sql: `SELECT structure_id, code, amount_paise, formula_expression
                FROM salary_structure_components
                WHERE structure_id IN (${placeholders})
                ORDER BY sort_order ASC`,
          args: chunk,
        },
        this.c
      );
      for (const c of compRows) {
        let arr = componentsByStruct.get(c.structure_id);
        if (!arr) {
          arr = [];
          componentsByStruct.set(c.structure_id, arr);
        }
        arr.push(c);
      }
    }

    // 4. Assemble final ledger
    const results: EmployeeEarningsResult[] = [];
    let sumActual = 0;
    let sumEarned = 0;
    let sumAdditional = 0;
    let sumTotal = 0;

    for (const emp of employees) {
      const att = attMap.get(emp.id);
      const saved = savedMap.get(emp.id);

      const warnings: string[] = [];
      const hasStructure = Boolean(
        emp.structure_id && (emp.basic_paise > 0 || emp.total_actual_earnings_paise > 0)
      );
      if (!hasStructure) {
        warnings.push('Salary structure not assigned in Salary Master.');
      }

      const hasAttendance = Boolean(att);
      if (!hasAttendance) {
        warnings.push(`No attendance records logged for ${month}.`);
      }

      // Attendance values (Reference from Attendance Module)
      const periodDays = daysInMonth;
      const presentDays = att ? att.presentDays : 0;
      const halfDays = att ? att.halfDays : 0;
      const absentDays = att ? att.absentDays : 0;
      const paidLeaves = att ? att.paidLeaves : 0;
      const weeklyOffs = att ? att.weeklyOffs : 0;
      const holidays = att ? att.holidays : 0;
      const publicHolidays = att ? (att.publicHolidays || 0) : 0;
      const unpaidLeaves = att ? att.unpaidLeaves : 0;
      const workingDays = att ? att.totalWorkingDays : 0;
      const payableDays = att ? att.totalPayableDays : 0;
      const otHours = att ? (att.totalApprovedOtHours || att.totalOvertimeHours || 0) : 0;
      const eligiblePaidDays = payableDays;
      const applicableWorkingDays = workingDays;

      // 1. Actual Salary Master (Fixed Baseline from Tab B)
      const structComps = emp.structure_id ? componentsByStruct.get(emp.structure_id) || [] : [];
      const configuredComponents = getConfiguredComponentCodes({
        basic_paise: emp.basic_paise,
        da_paise: emp.da_paise,
        hra_paise: emp.hra_paise,
        other_allowance_paise: emp.other_allowance_paise,
        el_wages_paise: emp.el_wages_paise,
        conveyance_paise: emp.conveyance_paise,
        components: structComps,
      });
      const actualBasic = emp.basic_paise / 100;
      const actualDa = emp.da_paise / 100;
      const actualBasicPlusDa = actualBasic + actualDa;
      const actualHra = emp.hra_paise / 100;
      const actualOtherAllowance = emp.other_allowance_paise / 100;
      const actualElWages = emp.el_wages_paise / 100;
      const actualConveyance = (emp.conveyance_paise || 0) / 100;
      const actualVariableTransport =
        getComponentAmountPaise({ components: structComps }, 'variable_transport') / 100;
      const actualWashingAllowance =
        getComponentAmountPaise({ components: structComps }, 'washing_allowance') / 100;
      const totalActualEarnings =
        actualBasic +
        actualDa +
        actualHra +
        actualVariableTransport +
        actualWashingAllowance +
        actualOtherAllowance +
        actualElWages +
        actualConveyance;
      // Compute month-specific reference rates from the selected month's Scheduled Working Days
      // unless an explicit monthly manual override was saved on monthly_earnings_records
      let empMonthCal = calendarMetrics;
      if (emp.current_client_id && emp.current_client_id !== clientId) {
        const cachedCal = companyCalendarCache.get(emp.current_client_id);
        if (cachedCal) {
          empMonthCal = cachedCal;
        } else {
          empMonthCal = await getCompanyMonthCalendarMetrics(month, emp.current_client_id, this.c, weeklyOffWeekdays || [0]);
          companyCalendarCache.set(emp.current_client_id, empMonthCal);
        }
      }
      const empScheduledWorkingDays = empMonthCal.scheduledWorkingDays;
      const rateFormula = await formulaEngine.getActiveFormula('rate_per_day', month, emp.current_client_id);
      const incFormula = await formulaEngine.getActiveFormula('incentive_rate_per_hour', month, emp.current_client_id);
      const dynamicRates = calculateReferenceRates({
        actualBasic,
        actualDa,
        actualBasicPlusDa,
        actualHra,
        actualOtherAllowance,
        actualElWages,
        totalActual: totalActualEarnings,
        scheduledWorkingDays: empScheduledWorkingDays,
        ratePerDayFormula: rateFormula?.formulaText,
        incentiveRateFormula: incFormula?.formulaText,
      });
      const ratePerDay = rateFormula?.formulaText
        ? dynamicRates.ratePerDay
        : saved?.rate_per_day_paise && saved.rate_per_day_paise > 0
        ? saved.rate_per_day_paise / 100
        : dynamicRates.ratePerDay;
      const incentiveRatePerHour = incFormula?.formulaText
        ? dynamicRates.incentiveRatePerHour
        : saved?.incentive_rate_per_hour_paise && saved.incentive_rate_per_hour_paise > 0
        ? saved.incentive_rate_per_hour_paise / 100
        : dynamicRates.incentiveRatePerHour;
      let incentiveHours = 0;
      if (saved && saved.incentive_hours !== undefined && saved.incentive_hours !== null && Number(saved.incentive_hours) !== 0) {
        incentiveHours = Number(saved.incentive_hours);
      } else {
        incentiveHours = otHours;
      }

      // 2 & 3. Earned Salary & Additional (Formula-Based Auto Calculation & Manual Allowances)
      let earnedBasic = 0;
      let earnedDa = 0;
      let earnedHra = 0;
      let earnedOtherAllowance = 0;
      let earnedElWages = 0;
      let attendanceBonus = 0;
      let incentiveEarnings = 0;
      let bonus = 0;
      let status: 'draft' | 'submitted' | 'approved' | 'not_entered' = 'not_entered';
      let remarks: string | undefined = undefined;
      let updatedAt: string | null = null;
      let hasEarnedRecord = false;

      let isBonusAutoCalculated = true;
      let isIncentiveAutoCalculated = true;
      let isAttendanceBonusAutoCalculated = true;
      let isOtherAllowanceAutoCalculated = true;
      let isBonusOverridden = false;
      let isIncentiveOverridden = false;
      let isAttendanceBonusOverridden = false;
      let isOtherAllowanceOverridden = false;
      let formulaVersions: Record<string, number> | undefined = undefined;
      let calculationDetails: Record<string, any> | undefined = undefined;

      if (saved) {
        hasEarnedRecord = true;
        earnedHra = saved.earned_hra_paise / 100;
        earnedOtherAllowance = saved.earned_other_allowance_paise / 100;
        status = (saved.status as any) || 'draft';
        remarks = saved.remarks || undefined;
        updatedAt = saved.updated_at;

        isBonusOverridden = Boolean(saved.is_bonus_overridden);
        isIncentiveOverridden = Boolean(saved.is_incentive_overridden);
        isAttendanceBonusOverridden = Boolean(saved.is_attendance_bonus_overridden);
        isOtherAllowanceOverridden = Boolean(saved.is_other_allowance_overridden);

        if (saved.formula_versions_json) {
          try { formulaVersions = JSON.parse(saved.formula_versions_json); } catch (e) {}
        }
        if (saved.calculation_details_json) {
          try { calculationDetails = JSON.parse(saved.calculation_details_json); } catch (e) {}
        }
        isOtherAllowanceOverridden = Boolean(
          saved.is_other_allowance_overridden ?? calculationDetails?.isOtherAllowanceOverridden
        );
      } else {
        const hraDivisor =
          empMonthCal.payrollSalaryDivisor && empMonthCal.payrollSalaryDivisor > 0
            ? empMonthCal.payrollSalaryDivisor
            : workingDays;
        earnedHra = hraDivisor > 0 && payableDays > 0 ? Math.round((actualHra / hraDivisor) * payableDays) : 0;
        earnedOtherAllowance = scheduledWorkingDays > 0 && payableDays > 0 ? Math.round((actualOtherAllowance / scheduledWorkingDays) * payableDays) : 0;
      }

      if (scheduledWorkingDays <= 0) {
        warnings.push('Scheduled Working Days is zero. Cannot compute formula-based earned amounts.');
      }

      // Execute the saved Formula Builder configurations
      const evalRes = await formulaEngine.evaluateEmployeeFormulas({
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        employeeName: emp.name,
        clientId: emp.current_client_id,
        month,
        actualBasic,
        actualDa,
        actualBasicPlusDa,
        actualHra,
        actualOtherAllowance,
        actualElWages,
        totalActual: totalActualEarnings,
        ratePerDay,
        incentiveRatePerHour,
        incentiveHours,
        calendarDays: daysInMonth,
        scheduledWorkingDays,
        scheduledWeeklyOffDays,
        payrollSalaryDivisor: empMonthCal.payrollSalaryDivisor ?? null,
        workingDays,
        payableDays,
        presentDays,
        publicHolidays,
        absentDays,
        weeklyOffs,
        halfDays,
        otHours,
        earnedBasic: 0,
        earnedDa: 0,
        earnedBasicPlusDa: 0,
        earnedHra,
        earnedOtherAllowance,
        earnedElWages: 0,
        existingBonus: saved ? saved.bonus_paise / 100 : undefined,
        existingIncentive: saved ? saved.incentive_paise / 100 : undefined,
        existingAttendanceBonus: saved ? saved.attendance_bonus_paise / 100 : undefined,
        existingOtherAllowance: saved ? saved.earned_other_allowance_paise / 100 : undefined,
        isBonusOverridden,
        isIncentiveOverridden,
        isAttendanceBonusOverridden,
        isOtherAllowanceOverridden,
      });

      earnedBasic = evalRes.earnedBasic;
      earnedDa = evalRes.earnedDa;
      earnedOtherAllowance = evalRes.earnedOtherAllowance;
      earnedElWages = evalRes.earnedElWages;
      incentiveEarnings = evalRes.incentive;
      bonus = evalRes.bonus;
      attendanceBonus = evalRes.attendanceBonus;

      isBonusAutoCalculated = evalRes.isBonusAutoCalculated;
      isIncentiveAutoCalculated = evalRes.isIncentiveAutoCalculated;
      isAttendanceBonusAutoCalculated = evalRes.isAttendanceBonusAutoCalculated;
      isOtherAllowanceAutoCalculated = evalRes.isOtherAllowanceAutoCalculated ?? true;
      isOtherAllowanceOverridden = evalRes.isOtherAllowanceOverridden ?? false;
      formulaVersions = { ...(formulaVersions || {}), ...evalRes.formulaVersions };
      calculationDetails = { ...(calculationDetails || {}), ...evalRes.calculationDetails };

      if (evalRes.validationErrors && evalRes.validationErrors.length > 0) {
        warnings.push(...evalRes.validationErrors);
      }

      const earnedBasicPlusDa = earnedBasic + earnedDa;
      const earnedConveyance =
        saved && (saved as any).earned_conveyance_paise !== undefined
          ? Number((saved as any).earned_conveyance_paise) / 100
          : hasStructure && hasAttendance && payableDays > 0 && actualConveyance > 0
            ? Math.round((actualConveyance / 30) * payableDays)
            : 0;
      const earnedVariableTransport =
        saved && calculationDetails && calculationDetails.earnedVariableTransport !== undefined
          ? Number(calculationDetails.earnedVariableTransport)
          : hasStructure && hasAttendance && payableDays > 0 && actualVariableTransport > 0
            ? calculateEarnedVariableTransport(actualVariableTransport, daysInMonth, payableDays)
            : 0;
      const earnedWashingAllowance =
        saved && calculationDetails && calculationDetails.earnedWashingAllowance !== undefined
          ? Number(calculationDetails.earnedWashingAllowance)
          : hasStructure && hasAttendance && payableDays > 0 && actualWashingAllowance > 0
            ? calculateEarnedWashingAllowance(actualWashingAllowance, daysInMonth, payableDays)
            : 0;
      const totalEarnedSalary =
        earnedBasic +
        earnedDa +
        earnedHra +
        earnedVariableTransport +
        earnedWashingAllowance +
        earnedOtherAllowance +
        earnedElWages +
        earnedConveyance;
      const totalAdditionalEarnings = attendanceBonus + incentiveEarnings + bonus;
      const totalEarnings = totalEarnedSalary + totalAdditionalEarnings;

      // Accumulate totals
      sumActual += totalActualEarnings;
      sumEarned += totalEarnedSalary;
      sumAdditional += totalAdditionalEarnings;
      sumTotal += totalEarnings;

      results.push({
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        employeeName: emp.name,
        designation: emp.designation,
        department: emp.department,
        clientId: emp.current_client_id,
        clientName: emp.client_name,
        month,
        hasStructure,
        hasAttendance,
        hasEarnedRecord,
        status,
        remarks,
        warnings,
        totalCalendarDays: daysInMonth,
        scheduledWeeklyOffDays,
        scheduledWorkingDays,
        periodDays,
        workingDays,
        presentDays,
        halfDays,
        absentDays,
        paidLeaves,
        weeklyOffs,
        holidays,
        publicHolidays,
        unpaidLeaves,
        payableDays,
        otHours,
        incentiveHours,
        applicableWorkingDays,
        eligiblePaidDays,
        actualBasic,
        actualDa,
        actualBasicPlusDa,
        actualHra,
        actualOtherAllowance,
        actualElWages,
        actualConveyance,
        actualVariableTransport,
        actualWashingAllowance,
        configuredComponents,
        totalActualEarnings,
        ratePerDay,
        incentiveRatePerHour,
        earnedBasic,
        earnedDa,
        earnedBasicPlusDa,
        earnedHra,
        earnedOtherAllowance,
        earnedElWages,
        earnedConveyance,
        earnedVariableTransport,
        earnedWashingAllowance,
        totalEarnedSalary,
        attendanceBonus,
        incentiveEarnings,
        bonus,
        totalAdditionalEarnings,
        totalEarnings,
        isBonusAutoCalculated,
        isIncentiveAutoCalculated,
        isAttendanceBonusAutoCalculated,
        isOtherAllowanceAutoCalculated,
        isBonusOverridden,
        isIncentiveOverridden,
        isAttendanceBonusOverridden,
        isOtherAllowanceOverridden,
        formulaVersions,
        calculationDetails,
        updatedAt,
      });
    }

    const output = {
      results,
      summary: {
        totalActual: Math.round(sumActual * 100) / 100,
        totalEarned: Math.round(sumEarned),
        totalAdditional: Math.round(sumAdditional),
        totalEarnings: Math.round(sumTotal),
      },
      calendarMetrics,
    };

    ledgerMemoryCache.set(cacheKey, {
      results,
      summary: output.summary,
      calendarMetrics,
      timestamp: Date.now(),
    });

    return output;
  }

  /**
   * Alias for backward compatibility with existing tests/routes
   */
  async calculateMonthlyEarnings(options: {
    month: string;
    clientId?: string | null;
  }): Promise<{
    results: EmployeeEarningsResult[];
    summary: { totalActual: number; totalEarned: number; totalAdditional: number; totalEarnings: number };
  }> {
    return this.getMonthlyEarningsLedger(options);
  }
}
