/**
 * Formula Builder Automatic Execution Engine
 * Gowtham Enterprises Facility Payroll ERP
 *
 * Responsibilities:
 * 1. Automatic Monthly Execution: Resolves active formula versions for any period and client scope.
 * 2. Employee Data Binding: Pulls actual master (Tab B), attendance metrics, and earned inputs (Tab D).
 * 3. Dynamic Calculation: Evaluates formula expressions and bonus configurations safely.
 * 4. Eligibility Filtering: Applies eligibility rules (e.g. minimum payable days).
 * 5. Override Protection: Distinguishes between auto-calculated values and authorized manual overrides.
 * 6. Audit & History Immutability: Records exact formula version and execution details per employee.
 */

import type { Client } from '@libsql/client';
import { getDatabaseClient, queryAll, queryOne, execute } from '../db/sqlite';
import { testFormula, evaluateBonusConfig, BonusConfig, FormulaCondition } from './formulaEngine';
import { calculateReferenceRates, calculateAttendanceBonusFromPaidDays } from './rateCalculator';
export { calculateAttendanceBonusFromPaidDays };
import { getCompanyMonthCalendarMetrics } from '../attendance/calendarConfigRepo';
import type { SalaryComponentDefinition, ComponentFormulaVersionRecord } from '../types/domain';

export interface EmployeeFormulaContext {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  clientId: string;
  month: string; // YYYY-MM

  // Tab B Actual Master Salaries
  actualBasic: number;
  actualDa: number;
  actualBasicPlusDa: number;
  actualHra: number;
  actualOtherAllowance: number;
  actualElWages: number;
  actualConveyance?: number;
  totalActual: number;
  ratePerDay?: number;
  incentiveRatePerHour?: number;
  incentiveHours?: number;

  // Working calendar metrics
  scheduledWorkingDays?: number;
  scheduledWeeklyOffDays?: number;
  payrollSalaryDivisor?: number | null;

  // Attendance Metrics
  calendarDays?: number;
  workingDays: number;
  payableDays: number;
  presentDays: number;
  publicHolidays: number;
  absentDays: number;
  weeklyOffs: number;
  halfDays: number;
  otHours: number;

  // Tab D Earned Salaries (if not entered yet, defaults to actual master or 0)
  earnedBasic: number;
  earnedDa: number;
  earnedBasicPlusDa: number;
  earnedHra: number;
  earnedOtherAllowance: number;
  earnedElWages: number;

  // Existing additional values and override flags
  existingBonus?: number;
  existingIncentive?: number;
  existingAttendanceBonus?: number;
  existingOtherAllowance?: number;
  isBonusOverridden?: boolean;
  isIncentiveOverridden?: boolean;
  isAttendanceBonusOverridden?: boolean;
  isOtherAllowanceOverridden?: boolean;
}

export interface ComponentExecutionResult {
  code: string;
  amount: number;
  version: number;
  formulaText: string;
  formulaName: string;
  isAutoCalculated: boolean;
  isOverridden: boolean;
  eligible: boolean;
  reason?: string;
  inputs: Record<string, number>;
}

export interface EmployeeExecutionSummary {
  employeeId: string;
  earnedBasic: number;
  earnedDa: number;
  earnedOtherAllowance: number;
  earnedElWages: number;
  earnedHra?: number;
  earnedConveyance?: number;
  bonus: number;
  incentive: number;
  attendanceBonus: number;
  basicPlusDa: number;
  totalAdditional: number;
  isBasicAutoCalculated?: boolean;
  isDaAutoCalculated?: boolean;
  isOtherAllowanceAutoCalculated?: boolean;
  isElAutoCalculated?: boolean;
  isBonusAutoCalculated: boolean;
  isIncentiveAutoCalculated: boolean;
  isAttendanceBonusAutoCalculated: boolean;
  isOtherAllowanceOverridden?: boolean;
  isBonusOverridden: boolean;
  isIncentiveOverridden: boolean;
  isAttendanceBonusOverridden: boolean;
  formulaVersions: Record<string, number>;
  calculationDetails: Record<string, ComponentExecutionResult>;
  validationErrors?: string[];
}

export interface ActiveFormulaResult {
  version: number;
  formulaName: string;
  formulaText: string;
  definition: any;
  bonusConfig?: BonusConfig;
  rateMultiplier?: number;
  roundingRule?: 'nearest' | 'up' | 'down' | 'none';
  isOverridable: boolean;
}

export class FormulaExecutionEngine {
  private formulaCache = new Map<string, Promise<ActiveFormulaResult | null>>();
  private preloadedPeriodData = new Map<
    string,
    {
      versions: Array<{
        id: string;
        component_code: string;
        version: number;
        formula_name: string;
        formula_text: string;
        formula_definition_json: string;
        client_scope: string;
        effective_from: string | null;
        effective_to: string | null;
        is_active?: number | null;
        created_at: string;
      }>;
      defsByCode: Map<
        string,
        {
          code: string;
          name: string;
          input_method: string;
          is_overridable: number;
          formula_text: string | null;
          formula_definition_json: string | null;
          formula_version: number;
          client_scope: string;
          effective_from: string | null;
          effective_to: string | null;
        }
      >;
    }
  >();

  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  /**
   * Preload all component definitions and effective formula versions for a period
   * in 2 queries total so per-employee evaluation performs 0 formula DB queries.
   */
  async preloadActiveFormulas(period: string): Promise<void> {
    if (this.preloadedPeriodData.has(period)) return;
    const periodStart = `${period}-01`;
    const periodEnd = `${period}-31`;

    const [versions, defs] = await Promise.all([
      queryAll<{
        id: string;
        component_code: string;
        version: number;
        formula_name: string;
        formula_text: string;
        formula_definition_json: string;
        client_scope: string;
        effective_from: string | null;
        effective_to: string | null;
        is_active?: number | null;
        created_at: string;
      }>(
        {
          sql: `SELECT * FROM salary_component_formula_versions
                WHERE (effective_from IS NULL OR effective_from <= ?)
                  AND (effective_to IS NULL OR effective_to >= ?)
                ORDER BY version DESC, created_at DESC`,
          args: [periodEnd, periodStart],
        },
        this.c
      ),
      queryAll<{
        code: string;
        name: string;
        input_method: string;
        is_overridable: number;
        formula_text: string | null;
        formula_definition_json: string | null;
        formula_version: number;
        client_scope: string;
        effective_from: string | null;
        effective_to: string | null;
      }>(
        {
          sql: `SELECT * FROM salary_component_definitions`,
          args: [],
        },
        this.c
      ),
    ]);

    const defsByCode = new Map<string, (typeof defs)[0]>();
    for (const d of defs) {
      defsByCode.set(d.code, d);
    }
    this.preloadedPeriodData.set(period, { versions, defsByCode });
  }

  /**
   * Resolve active formula definition and version for a given component, period, and client
   */
  async getActiveFormula(
    componentCode: string,
    period: string, // YYYY-MM
    clientId?: string
  ): Promise<ActiveFormulaResult | null> {
    const clientParam = clientId || 'all';
    const cacheKey = `${componentCode}|${period}|${clientParam}`;
    const cached = this.formulaCache.get(cacheKey);
    if (cached) return cached;

    const promise = this.resolveActiveFormulaUncached(componentCode, period, clientParam);
    this.formulaCache.set(cacheKey, promise);
    return promise;
  }

  private async resolveActiveFormulaUncached(
    componentCode: string,
    period: string,
    clientParam: string
  ): Promise<ActiveFormulaResult | null> {
    const preloaded = this.preloadedPeriodData.get(period);
    let versions: Array<{
      id: string;
      component_code: string;
      version: number;
      formula_name: string;
      formula_text: string;
      formula_definition_json: string;
      client_scope: string;
      effective_from: string | null;
      effective_to: string | null;
      is_active?: number | null;
      created_at: string;
    }>;
    let def:
      | {
          code: string;
          name: string;
          input_method: string;
          is_overridable: number;
          formula_text: string | null;
          formula_definition_json: string | null;
          formula_version: number;
          client_scope: string;
          effective_from: string | null;
          effective_to: string | null;
        }
      | null = null;

    if (preloaded) {
      // Company-specific active version always takes priority over Global Default ('all')
      const companyMatched =
        clientParam !== 'all'
          ? preloaded.versions.find(
              (v) =>
                v.component_code === componentCode &&
                v.client_scope === clientParam &&
                (v.is_active === undefined || v.is_active === null || v.is_active === 1)
            )
          : undefined;
      const globalMatched = preloaded.versions.find(
        (v) =>
          v.component_code === componentCode &&
          (v.client_scope === 'all' || !v.client_scope) &&
          (v.is_active === undefined || v.is_active === null || v.is_active === 1)
      );
      const matched = companyMatched || globalMatched;
      versions = matched ? [matched] : [];
      def = preloaded.defsByCode.get(componentCode) || null;
    } else {
      const periodStart = `${period}-01`;
      const periodEnd = `${period}-31`;

      const rawVersions = await queryAll<any>(
        {
          sql: `SELECT * FROM salary_component_formula_versions
                WHERE component_code = ?
                  AND (client_scope = 'all' OR client_scope = ?)
                  AND (effective_from IS NULL OR effective_from <= ?)
                  AND (effective_to IS NULL OR effective_to >= ?)
                ORDER BY (CASE WHEN client_scope = ? THEN 0 ELSE 1 END) ASC, version DESC, created_at DESC`,
          args: [componentCode, clientParam, periodEnd, periodStart, clientParam],
        },
        this.c
      );
      const activeVersion = rawVersions.find(
        (v) => v.is_active === undefined || v.is_active === null || v.is_active === 1
      );
      versions = activeVersion ? [activeVersion] : [];

      def = await queryOne(
        {
          sql: `SELECT * FROM salary_component_definitions WHERE code = ?`,
          args: [componentCode],
        },
        this.c
      );
    }

    if (!def) return null;

    const isOverridable = Boolean(def.is_overridable);

    if (versions && versions.length > 0) {
      const v = versions[0];
      let parsedJson: any = {};
      try {
        parsedJson = JSON.parse(v.formula_definition_json || '{}');
      } catch (e) {
        parsedJson = {};
      }

      return {
        version: v.version || 1,
        formulaName: v.formula_name || def.name,
        formulaText: v.formula_text,
        definition: parsedJson,
        bonusConfig: parsedJson.bonusConfig,
        rateMultiplier: parsedJson.rateMultiplier,
        roundingRule: parsedJson.roundingRule || 'nearest',
        isOverridable,
      };
    }

    // Fallback to active definition if version record was not found
    if (def.formula_text) {
      let parsedJson: any = {};
      try {
        parsedJson = JSON.parse(def.formula_definition_json || '{}');
      } catch (e) {
        parsedJson = {};
      }

      return {
        version: def.formula_version || 1,
        formulaName: parsedJson.formulaName || def.name,
        formulaText: def.formula_text,
        definition: parsedJson,
        bonusConfig: parsedJson.bonusConfig,
        rateMultiplier: parsedJson.rateMultiplier,
        roundingRule: parsedJson.roundingRule || 'nearest',
        isOverridable,
      };
    }

    return null;
  }

  /**
   * Evaluate all active formula components for an individual employee context
   */
  async evaluateEmployeeFormulas(
    ctx: EmployeeFormulaContext
  ): Promise<EmployeeExecutionSummary> {
    const calculationDetails: Record<string, ComponentExecutionResult> = {};
    const formulaVersions: Record<string, number> = {};

    const [yStr, mStr] = (ctx.month || '').split('-');
    const daysInMonth = (yStr && mStr) ? new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate() : 30;
    const calendarDays = ctx.calendarDays || daysInMonth;
    const schedWorkingDays = ctx.scheduledWorkingDays !== undefined
      ? ctx.scheduledWorkingDays
      : (calendarDays - (ctx.scheduledWeeklyOffDays || 4));
    const basicDaDivisor =
      ctx.payrollSalaryDivisor && ctx.payrollSalaryDivisor > 0
        ? ctx.payrollSalaryDivisor
        : schedWorkingDays;

    const validationErrors: string[] = [];
    if (schedWorkingDays <= 0) {
      validationErrors.push('Scheduled Working Days is 0 or negative. Division by zero prevented.');
    }

    // Build formula evaluation variable context
    const variableContext: Record<string, number> = {
      actual_basic: ctx.actualBasic,
      actual_da: ctx.actualDa,
      actual_basic_da: ctx.actualBasicPlusDa,
      basic_plus_da: ctx.actualBasicPlusDa,
      actual_hra: ctx.actualHra,
      actual_other_allowance: ctx.actualOtherAllowance,
      actual_el_wages: ctx.actualElWages,
      actual_conveyance: ctx.actualConveyance || 0,
      total_actual: ctx.totalActual,
      rate_per_day: ctx.ratePerDay || 0,
      daily_rate: ctx.ratePerDay || 0,
      RATE_PER_DAY: ctx.ratePerDay || 0,

      incentive_rate_per_hour: ctx.incentiveRatePerHour || 0,
      incentive_rate_hr: ctx.incentiveRatePerHour || 0,
      incentive_rate: ctx.incentiveRatePerHour || 0,
      INCENTIVE_RATE_PER_HOUR: ctx.incentiveRatePerHour || 0,

      calendar_days: calendarDays,
      scheduled_working_days: schedWorkingDays,
      payroll_salary_divisor: basicDaDivisor,
      scheduled_weekly_off_days: ctx.scheduledWeeklyOffDays || 4,
      working_days: ctx.workingDays,
      payable_days: ctx.payableDays,
      pay_days: ctx.payableDays,
      present_days: ctx.presentDays,
      public_holidays: ctx.publicHolidays,
      absent_days: ctx.absentDays,
      weekly_offs: ctx.weeklyOffs,
      half_days: ctx.halfDays,

      ot_hours: ctx.otHours,
      incentive_hours: ctx.incentiveHours !== undefined ? ctx.incentiveHours : (ctx.otHours || 0),
      total_incentive_hours: ctx.incentiveHours !== undefined ? ctx.incentiveHours : (ctx.otHours || 0),
      INCENTIVE_HOURS: ctx.incentiveHours !== undefined ? ctx.incentiveHours : (ctx.otHours || 0),
    };

    const basicDaContext =
      basicDaDivisor !== schedWorkingDays
        ? { ...variableContext, scheduled_working_days: basicDaDivisor, payroll_salary_divisor: basicDaDivisor }
        : { ...variableContext, payroll_salary_divisor: basicDaDivisor };

    // ─────────────────────────────────────────────────────────────
    // 1. Evaluate Earned Basic: (Actual Basic / Payroll Salary Divisor or Scheduled Working Days) * Pay Days
    // ─────────────────────────────────────────────────────────────
    const basicFormula = await this.getActiveFormula('basic', ctx.month, ctx.clientId);
    let earnedBasic = 0;
    if (basicFormula) {
      formulaVersions['basic'] = basicFormula.version;
      if (basicDaDivisor <= 0) {
        calculationDetails['basic'] = {
          code: 'basic',
          amount: 0,
          version: basicFormula.version,
          formulaText: basicFormula.formulaText,
          formulaName: basicFormula.formulaName,
          isAutoCalculated: false,
          isOverridden: false,
          eligible: false,
          reason: 'Scheduled Working Days is zero',
          inputs: basicDaContext,
        };
      } else {
        const bRes = testFormula(basicFormula.formulaText, basicDaContext);
        earnedBasic = bRes.success && bRes.result !== undefined ? Math.round(bRes.result) : Math.round((ctx.actualBasic / basicDaDivisor) * ctx.payableDays);
        calculationDetails['basic'] = {
          code: 'basic',
          amount: earnedBasic,
          version: basicFormula.version,
          formulaText: basicFormula.formulaText,
          formulaName: basicFormula.formulaName,
          isAutoCalculated: true,
          isOverridden: false,
          eligible: true,
          inputs: basicDaContext,
        };
      }
    } else {
      earnedBasic = basicDaDivisor > 0 ? Math.round((ctx.actualBasic / basicDaDivisor) * ctx.payableDays) : ctx.actualBasic;
    }
    variableContext['earned_basic'] = earnedBasic;

    // ─────────────────────────────────────────────────────────────
    // 2. Evaluate Earned DA: (Actual DA / Payroll Salary Divisor or Scheduled Working Days) * Pay Days
    // ─────────────────────────────────────────────────────────────
    const daFormula = await this.getActiveFormula('da', ctx.month, ctx.clientId);
    let earnedDa = 0;
    if (daFormula) {
      formulaVersions['da'] = daFormula.version;
      if (basicDaDivisor <= 0) {
        calculationDetails['da'] = {
          code: 'da',
          amount: 0,
          version: daFormula.version,
          formulaText: daFormula.formulaText,
          formulaName: daFormula.formulaName,
          isAutoCalculated: false,
          isOverridden: false,
          eligible: false,
          reason: 'Scheduled Working Days is zero',
          inputs: basicDaContext,
        };
      } else {
        const dRes = testFormula(daFormula.formulaText, basicDaContext);
        earnedDa = dRes.success && dRes.result !== undefined ? Math.round(dRes.result) : Math.round((ctx.actualDa / basicDaDivisor) * ctx.payableDays);
        calculationDetails['da'] = {
          code: 'da',
          amount: earnedDa,
          version: daFormula.version,
          formulaText: daFormula.formulaText,
          formulaName: daFormula.formulaName,
          isAutoCalculated: true,
          isOverridden: false,
          eligible: true,
          inputs: basicDaContext,
        };
      }
    } else {
      earnedDa = basicDaDivisor > 0 ? Math.round((ctx.actualDa / basicDaDivisor) * ctx.payableDays) : ctx.actualDa;
    }
    variableContext['earned_da'] = earnedDa;

    // Reference subtotal: Earned Basic + DA
    const basicPlusDa = earnedBasic + earnedDa;
    variableContext['earned_basic_da'] = basicPlusDa;
    variableContext['wage_base'] = basicPlusDa;

    // ─────────────────────────────────────────────────────────────
    // 3. Evaluate Earned EL Wages: (Actual EL Wages / Scheduled Working Days) * Pay Days
    // ─────────────────────────────────────────────────────────────
    const elFormula = await this.getActiveFormula('el_wages', ctx.month, ctx.clientId);
    let earnedElWages = 0;
    if (elFormula) {
      formulaVersions['el_wages'] = elFormula.version;
      if (schedWorkingDays <= 0) {
        calculationDetails['el_wages'] = {
          code: 'el_wages',
          amount: 0,
          version: elFormula.version,
          formulaText: elFormula.formulaText,
          formulaName: elFormula.formulaName,
          isAutoCalculated: false,
          isOverridden: false,
          eligible: false,
          reason: 'Scheduled Working Days is zero',
          inputs: variableContext,
        };
      } else {
        const elRes = testFormula(elFormula.formulaText, variableContext);
        earnedElWages = elRes.success && elRes.result !== undefined ? Math.round(elRes.result) : Math.round((ctx.actualElWages / schedWorkingDays) * ctx.payableDays);
        calculationDetails['el_wages'] = {
          code: 'el_wages',
          amount: earnedElWages,
          version: elFormula.version,
          formulaText: elFormula.formulaText,
          formulaName: elFormula.formulaName,
          isAutoCalculated: true,
          isOverridden: false,
          eligible: true,
          inputs: variableContext,
        };
      }
    } else {
      earnedElWages = schedWorkingDays > 0 ? Math.round((ctx.actualElWages / schedWorkingDays) * ctx.payableDays) : ctx.actualElWages;
    }
    variableContext['earned_el_wages'] = earnedElWages;

    // ─────────────────────────────────────────────────────────────
    // 3.5. Evaluate Earned Other Allowance: (Actual Other Allowance / Scheduled Working Days) * Pay Days
    // ─────────────────────────────────────────────────────────────
    const otherFormula = await this.getActiveFormula('other_allowance', ctx.month, ctx.clientId);
    let earnedOtherAllowance = 0;
    let isOtherOverridden = Boolean(ctx.isOtherAllowanceOverridden);
    let isOtherAutoCalculated = !isOtherOverridden;

    if (otherFormula) {
      formulaVersions['other_allowance'] = otherFormula.version;
      if (isOtherOverridden && otherFormula.isOverridable && ctx.existingOtherAllowance !== undefined) {
        earnedOtherAllowance = ctx.existingOtherAllowance;
        calculationDetails['other_allowance'] = {
          code: 'other_allowance',
          amount: earnedOtherAllowance,
          version: otherFormula.version,
          formulaText: otherFormula.formulaText,
          formulaName: otherFormula.formulaName,
          isAutoCalculated: false,
          isOverridden: true,
          eligible: true,
          reason: 'Manual override applied by authorized user',
          inputs: variableContext,
        };
      } else if (schedWorkingDays <= 0) {
        calculationDetails['other_allowance'] = {
          code: 'other_allowance',
          amount: 0,
          version: otherFormula.version,
          formulaText: otherFormula.formulaText,
          formulaName: otherFormula.formulaName,
          isAutoCalculated: false,
          isOverridden: false,
          eligible: false,
          reason: 'Scheduled Working Days is zero',
          inputs: variableContext,
        };
      } else {
        const oRes = testFormula(otherFormula.formulaText, variableContext);
        earnedOtherAllowance = oRes.success && oRes.result !== undefined
          ? Math.round(oRes.result)
          : Math.round((ctx.actualOtherAllowance / schedWorkingDays) * ctx.payableDays);
        calculationDetails['other_allowance'] = {
          code: 'other_allowance',
          amount: earnedOtherAllowance,
          version: otherFormula.version,
          formulaText: otherFormula.formulaText,
          formulaName: otherFormula.formulaName,
          isAutoCalculated: true,
          isOverridden: false,
          eligible: true,
          inputs: variableContext,
        };
      }
    } else {
      earnedOtherAllowance = schedWorkingDays > 0
        ? Math.round((ctx.actualOtherAllowance / schedWorkingDays) * ctx.payableDays)
        : ctx.actualOtherAllowance;
    }
    variableContext['earned_other_allowance'] = earnedOtherAllowance;
    variableContext['earnedOtherAllowance'] = earnedOtherAllowance;

    // ─────────────────────────────────────────────────────────────
    // 3b. Evaluate Earned HRA (Formula if configured, else preserve manual/ctx value)
    // ─────────────────────────────────────────────────────────────
    const hraFormula = await this.getActiveFormula('hra', ctx.month, ctx.clientId);
    let earnedHra = ctx.earnedHra || 0;
    if (hraFormula && hraFormula.formulaText) {
      formulaVersions['hra'] = hraFormula.version;
      const hRes = testFormula(hraFormula.formulaText, variableContext);
      if (hRes.success && hRes.result !== undefined) {
        earnedHra = Math.round(hRes.result);
        calculationDetails['hra'] = {
          code: 'hra',
          amount: earnedHra,
          version: hraFormula.version,
          formulaText: hraFormula.formulaText,
          formulaName: hraFormula.formulaName,
          isAutoCalculated: true,
          isOverridden: false,
          eligible: true,
          inputs: variableContext,
        };
      }
    }
    variableContext['earned_hra'] = earnedHra;

    // ─────────────────────────────────────────────────────────────
    // 3c. Evaluate Earned Conveyance (Formula if configured, else ROUND((Actual Conveyance / 30) * Pay Days, 0))
    // ─────────────────────────────────────────────────────────────
    const convFormula = await this.getActiveFormula('conveyance', ctx.month, ctx.clientId);
    const actualConv = ctx.actualConveyance || 0;
    let earnedConveyance = actualConv > 0 && ctx.payableDays > 0 ? Math.round((actualConv / 30) * ctx.payableDays) : 0;
    if (convFormula && convFormula.formulaText) {
      formulaVersions['conveyance'] = convFormula.version;
      const cRes = testFormula(convFormula.formulaText, variableContext);
      if (cRes.success && cRes.result !== undefined) {
        earnedConveyance = Math.round(cRes.result);
        calculationDetails['conveyance'] = {
          code: 'conveyance',
          amount: earnedConveyance,
          version: convFormula.version,
          formulaText: convFormula.formulaText,
          formulaName: convFormula.formulaName,
          isAutoCalculated: true,
          isOverridden: false,
          eligible: true,
          inputs: variableContext,
        };
      }
    }
    variableContext['earned_conveyance'] = earnedConveyance;

    // ─────────────────────────────────────────────────────────────
    // 4. Evaluate Incentive Earnings: Incentive Rate Per Hour * Total Incentive Hours
    // ─────────────────────────────────────────────────────────────
    const incentiveFormula = await this.getActiveFormula('incentive', ctx.month, ctx.clientId);
    let incentiveAmount = 0;
    let isIncentiveOverridden = Boolean(ctx.isIncentiveOverridden);
    let isIncentiveAutoCalculated = !isIncentiveOverridden;

    const incHours = ctx.incentiveHours !== undefined ? ctx.incentiveHours : (ctx.otHours || 0);
    const incRate = ctx.incentiveRatePerHour || 0;
    variableContext['incentive_hours'] = incHours;
    variableContext['total_incentive_hours'] = incHours;
    variableContext['incentive_rate_per_hour'] = incRate;
    variableContext['incentive_rate_hr'] = incRate;
    variableContext['incentive_rate'] = incRate;

    if (incentiveFormula) {
      formulaVersions['incentive'] = incentiveFormula.version;

      if (isIncentiveOverridden && incentiveFormula.isOverridable && ctx.existingIncentive !== undefined) {
        incentiveAmount = ctx.existingIncentive;
        calculationDetails['incentive'] = {
          code: 'incentive',
          amount: incentiveAmount,
          version: incentiveFormula.version,
          formulaText: incentiveFormula.formulaText,
          formulaName: incentiveFormula.formulaName,
          isAutoCalculated: false,
          isOverridden: true,
          eligible: true,
          reason: 'Manual override applied by authorized user',
          inputs: variableContext,
        };
      } else {
        isIncentiveOverridden = false;
        isIncentiveAutoCalculated = true;

        const incRes = testFormula(incentiveFormula.formulaText, variableContext);
        incentiveAmount = incRes.success && incRes.result !== undefined ? Math.round(incRes.result) : Math.round(incHours * incRate);

        calculationDetails['incentive'] = {
          code: 'incentive',
          amount: incentiveAmount,
          version: incentiveFormula.version,
          formulaText: incentiveFormula.formulaText,
          formulaName: incentiveFormula.formulaName,
          isAutoCalculated: true,
          isOverridden: false,
          eligible: incHours !== 0,
          reason:
            incHours === 0
              ? 'No incentive hours recorded'
              : incHours < 0
              ? `Signed incentive adjustment (${incHours}h)`
              : undefined,
          inputs: {
            incentiveHours: incHours,
            incentiveRatePerHour: incRate,
            otHours: ctx.otHours,
          },
        };
      }
    } else {
      incentiveAmount = Math.round(incHours * incRate);
    }

    // ─────────────────────────────────────────────────────────────
    // 2. Evaluate Statutory Bonus
    // ─────────────────────────────────────────────────────────────
    const bonusFormula = await this.getActiveFormula('statutory_bonus', ctx.month, ctx.clientId);
    let bonusAmount = 0;
    let isBonusOverridden = Boolean(ctx.isBonusOverridden);
    let isBonusAutoCalculated = !isBonusOverridden;

    if (bonusFormula) {
      formulaVersions['statutory_bonus'] = bonusFormula.version;

      if (isBonusOverridden && (bonusFormula.isOverridable ?? true) && ctx.existingBonus !== undefined) {
        bonusAmount = ctx.existingBonus;
        calculationDetails['statutory_bonus'] = {
          code: 'statutory_bonus',
          amount: bonusAmount,
          version: bonusFormula.version,
          formulaText: bonusFormula.formulaText,
          formulaName: bonusFormula.formulaName,
          isAutoCalculated: false,
          isOverridden: true,
          eligible: true,
          reason: 'Manual override applied by authorized user',
          inputs: variableContext,
        };
      } else {
        // Execute automatic formula
        isBonusOverridden = false;
        isBonusAutoCalculated = true;

        if (bonusFormula.bonusConfig) {
          const cfg = bonusFormula.bonusConfig;
          variableContext['percentage_rate'] = cfg.percentageRate;

          // Determine wage base
          let base = basicPlusDa;
          if (cfg.wageBase === 'actual_basic_da') base = ctx.actualBasicPlusDa;
          else if (cfg.wageBase === 'earned_basic') base = ctx.earnedBasic || ctx.actualBasic;
          variableContext['wage_base'] = base;

          const bonusResult = evaluateBonusConfig(cfg, variableContext);
          bonusAmount = bonusResult.eligible ? bonusResult.roundedBonus : 0;

          calculationDetails['statutory_bonus'] = {
            code: 'statutory_bonus',
            amount: bonusAmount,
            version: bonusFormula.version,
            formulaText: bonusFormula.formulaText,
            formulaName: bonusFormula.formulaName,
            isAutoCalculated: true,
            isOverridden: false,
            eligible: bonusResult.eligible,
            reason: bonusResult.reason,
            inputs: {
              wageBase: base,
              percentageRate: cfg.percentageRate,
              payableDays: ctx.payableDays,
              wageCeiling: cfg.wageCeilingPaise ? cfg.wageCeilingPaise / 100 : 0,
            },
          };
        } else {
          // Expression formula fallback
          const testRes = testFormula(bonusFormula.formulaText, variableContext);
          const rawBonusVal = testRes.result || 0;
          bonusAmount = testRes.success
            ? (bonusFormula.roundingRule === 'none' ? rawBonusVal : Math.round(rawBonusVal))
            : 0;
          calculationDetails['statutory_bonus'] = {
            code: 'statutory_bonus',
            amount: bonusAmount,
            version: bonusFormula.version,
            formulaText: bonusFormula.formulaText,
            formulaName: bonusFormula.formulaName,
            isAutoCalculated: true,
            isOverridden: false,
            eligible: true,
            inputs: variableContext,
          };
        }
      }
    } else {
      bonusAmount = isBonusOverridden && ctx.existingBonus !== undefined ? ctx.existingBonus : (ctx.existingBonus || 0);
    }

    // ─────────────────────────────────────────────────────────────
    // 6. Evaluate Attendance Bonus (Mandatory Total Paid Days Rule)
    // Total Paid Days >= 27 -> ₹750; == 26 -> ₹500; <= 25 -> ₹0
    // ─────────────────────────────────────────────────────────────
    const attFormula = await this.getActiveFormula('attendance_bonus', ctx.month, ctx.clientId);
    let attBonusAmount = 0;
    let isAttOverridden = Boolean(ctx.isAttendanceBonusOverridden);
    let isAttAutoCalculated = !isAttOverridden;
    const mandatoryAttFormulaText = 'IF(payable_days >= 27, 750, IF(payable_days == 26, 500, 0))';
    const activeAttFormulaText = attFormula?.formulaText?.trim() || mandatoryAttFormulaText;

    if (attFormula) {
      formulaVersions['attendance_bonus'] = attFormula.version;
    }

    if (isAttOverridden && (attFormula?.isOverridable ?? true) && ctx.existingAttendanceBonus !== undefined) {
      attBonusAmount = ctx.existingAttendanceBonus;
      calculationDetails['attendance_bonus'] = {
        code: 'attendance_bonus',
        amount: attBonusAmount,
        version: attFormula?.version ?? 1,
        formulaText: activeAttFormulaText,
        formulaName: attFormula?.formulaName ?? 'Attendance Bonus (Total Paid Days)',
        isAutoCalculated: false,
        isOverridden: true,
        eligible: true,
        reason: 'Manual override applied by authorized user',
        inputs: { totalPaidDays: ctx.payableDays },
      };
    } else {
      isAttOverridden = false;
      isAttAutoCalculated = true;
      if (attFormula?.formulaText?.trim()) {
        const attRes = testFormula(attFormula.formulaText, variableContext);
        if (attRes.success && attRes.result !== undefined && Number.isFinite(attRes.result)) {
          attBonusAmount = Math.max(0, Math.round(attRes.result));
        } else {
          attBonusAmount = calculateAttendanceBonusFromPaidDays(ctx.payableDays);
        }
      } else {
        attBonusAmount = calculateAttendanceBonusFromPaidDays(ctx.payableDays);
      }

      calculationDetails['attendance_bonus'] = {
        code: 'attendance_bonus',
        amount: attBonusAmount,
        version: attFormula?.version ?? 1,
        formulaText: activeAttFormulaText,
        formulaName: attFormula?.formulaName ?? 'Attendance Bonus (Total Paid Days)',
        isAutoCalculated: true,
        isOverridden: false,
        eligible: attBonusAmount > 0,
        reason:
          attBonusAmount === 0
            ? `Attendance Bonus ₹0 for Total Paid Days (${ctx.payableDays})`
            : undefined,
        inputs: {
          totalPaidDays: ctx.payableDays,
        },
      };
    }

    const totalAdditional = bonusAmount + incentiveAmount + attBonusAmount;

    return {
      employeeId: ctx.employeeId,
      earnedBasic,
      earnedDa,
      earnedOtherAllowance,
      earnedElWages,
      earnedHra,
      earnedConveyance,
      bonus: bonusAmount,
      incentive: incentiveAmount,
      attendanceBonus: attBonusAmount,
      basicPlusDa,
      totalAdditional,
      isBasicAutoCalculated: true,
      isDaAutoCalculated: true,
      isOtherAllowanceAutoCalculated: isOtherAutoCalculated,
      isElAutoCalculated: true,
      isBonusAutoCalculated,
      isIncentiveAutoCalculated,
      isAttendanceBonusAutoCalculated: isAttAutoCalculated,
      isOtherAllowanceOverridden: isOtherOverridden,
      isBonusOverridden,
      isIncentiveOverridden,
      isAttendanceBonusOverridden: isAttOverridden,
      formulaVersions,
      calculationDetails,
      validationErrors: validationErrors.length > 0 ? validationErrors : undefined,
    };
  }

  /**
   * Automatically execute active formulas for all employees in a monthly period
   * and persist the calculated results into monthly_earnings_records.
   */
  async executePeriodFormulas(options: {
    month: string;
    clientId?: string;
    employeeId?: string;
    forceRecalculate?: boolean;
    userEmail?: string;
  }): Promise<{
    processedCount: number;
    updatedCount: number;
    skippedCount: number;
    reopenedCount: number;
  }> {
    const { month, clientId, employeeId, forceRecalculate = false, userEmail = 'system-auto' } = options;
    const now = new Date().toISOString();

    // 1. Check if payroll run for this month/client is approved or locked
    const clientCondition = clientId && clientId !== 'all' ? 'AND client_id = ?' : '';
    const runArgs = clientId && clientId !== 'all' ? [month, clientId] : [month];

    const approvedRun = await queryOne<{ id: string; status: string }>(
      {
        sql: `SELECT id, status FROM payroll_runs WHERE payroll_period = ? ${clientCondition} AND status = 'finalized' LIMIT 1`,
        args: runArgs,
      },
      this.c
    );

    if (approvedRun && !forceRecalculate) {
      throw new Error(
        `Cannot execute formulas: Payroll period ${month} is finalized and locked. Historical payroll records are protected from automatic modification.`
      );
    }

    // 2. Fetch non-archived employees with master structures (eligibility is determined by month's daily_attendance)
    const empWhere: string[] = ["e.status != 'archived'"];
    const empArgs: any[] = [];

    if (clientId && clientId !== 'all') {
      empWhere.push('e.current_client_id = ?');
      empArgs.push(clientId);
    }
    if (employeeId) {
      empWhere.push('e.id = ?');
      empArgs.push(employeeId);
    }

    const employees = await queryAll<{
      id: string;
      employee_code: string;
      name: string;
      current_client_id: string;
      structure_id: string | null;
      basic_paise: number;
      da_paise: number;
      hra_paise: number;
      other_allowance_paise: number;
      el_wages_paise: number;
      total_actual_earnings_paise: number;
      rate_per_day_paise: number;
      incentive_rate_per_hour_paise: number;
    }>(
      {
        sql: `SELECT e.id, e.employee_code, e.name, e.current_client_id,
                     s.id as structure_id,
                     COALESCE(s.basic_paise, 0) as basic_paise,
                     COALESCE(s.da_paise, 0) as da_paise,
                     COALESCE(s.hra_paise, 0) as hra_paise,
                     COALESCE(s.other_allowance_paise, 0) as other_allowance_paise,
                     COALESCE(s.el_wages_paise, 0) as el_wages_paise,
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
              WHERE ${empWhere.join(' AND ')}
              ORDER BY e.employee_code ASC`,
        args: empArgs,
      },
      this.c
    );

    // 3. Fetch existing saved records for the month
    const existingRecords = await queryAll<{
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
      total_earnings_paise: number;
      status: string;
      remarks: string | null;
      is_bonus_overridden: number | null;
      is_incentive_overridden: number | null;
      is_attendance_bonus_overridden: number | null;
    }>(
      {
        sql: `SELECT * FROM monthly_earnings_records WHERE month = ?`,
        args: [month],
      },
      this.c
    );

    const savedMap = new Map<string, (typeof existingRecords)[0]>();
    for (const r of existingRecords) {
      savedMap.set(r.employee_id, r);
    }

    // 4. Fetch daily attendance aggregates for each employee
    const [yStr, mStr] = month.split('-');
    const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();

    const attRows = await queryAll<{
      employee_id: string;
      total_records: number;
      total_present: number;
      total_half_days: number;
      total_holidays: number;
      total_working_days: number;
      total_absent: number;
      total_weekly_offs: number;
      total_ot_hours: number;
    }>(
      {
        sql: `SELECT 
                employee_id,
                COUNT(*) as total_records,
                SUM(CASE WHEN status IN ('P', 'CO', 'CL') THEN 1 ELSE 0 END) as total_present,
                SUM(CASE WHEN status = 'HD' THEN 1 ELSE 0 END) as total_half_days,
                SUM(CASE WHEN status IN ('H', 'PH', 'NH') THEN 1 ELSE 0 END) as total_holidays,
                SUM(CASE WHEN status IN ('P', 'PH', 'NH', 'CO', 'CL') THEN 1.0 WHEN status = 'HD' THEN 0.5 ELSE 0 END) as total_working_days,
                SUM(CASE WHEN status = 'A' THEN 1 ELSE 0 END) as total_absent,
                SUM(CASE WHEN status = 'WO' THEN 1 ELSE 0 END) as total_weekly_offs,
                SUM(COALESCE(ot_hours, 0)) as total_ot_hours
              FROM daily_attendance
              WHERE date LIKE ?
              GROUP BY employee_id`,
        args: [`${month}%`],
      },
      this.c
    );

    const attMap = new Map<string, (typeof attRows)[0]>();
    for (const a of attRows) {
      attMap.set(a.employee_id, a);
    }

    // Monthly employee population comes strictly from employees present in that month's attendance
    const eligibleEmployees = employees.filter((emp) => {
      const att = attMap.get(emp.id);
      return Boolean(att && Number(att.total_records || 0) > 0);
    });

    let processedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const emp of eligibleEmployees) {
      processedCount++;
      const saved = savedMap.get(emp.id);

      // If existing record is already finalized / approved, protect unless forced
      if (saved && saved.status === 'approved' && !forceRecalculate) {
        skippedCount++;
        continue;
      }

      const att = attMap.get(emp.id);
      const p = Number(att?.total_present || 0);
      const hd = Number(att?.total_half_days || 0);
      const ph = Number(att?.total_holidays || 0);
      const payableDays = p + ph + hd * 0.5;
      const workingDays = Number(att?.total_working_days ?? 0);
      const otHours = Math.round(Number(att?.total_ot_hours || 0) * 100) / 100;

      const actualBasic = emp.basic_paise / 100;
      const actualDa = emp.da_paise / 100;
      const actualBasicPlusDa = actualBasic + actualDa;
      const actualHra = emp.hra_paise / 100;
      const actualOtherAllowance = emp.other_allowance_paise / 100;
      const actualElWages = emp.el_wages_paise / 100;
      const totalActual = actualBasic + actualDa + actualHra + actualOtherAllowance + actualElWages;

      const empMonthCal = await getCompanyMonthCalendarMetrics(month, emp.current_client_id, this.c);
      const basicDaDivisor =
        empMonthCal.payrollSalaryDivisor && empMonthCal.payrollSalaryDivisor > 0
          ? empMonthCal.payrollSalaryDivisor
          : workingDays;

      // Tab D earned values: if saved, use saved; otherwise proportional to payableDays/divisor (0 if payableDays === 0)
      const earnedBasic = saved ? saved.earned_basic_paise / 100 : (basicDaDivisor > 0 && payableDays > 0 ? Math.round((actualBasic / basicDaDivisor) * payableDays) : 0);
      const earnedDa = saved ? saved.earned_da_paise / 100 : (basicDaDivisor > 0 && payableDays > 0 ? Math.round((actualDa / basicDaDivisor) * payableDays) : 0);
      const earnedHra = saved ? saved.earned_hra_paise / 100 : (basicDaDivisor > 0 && payableDays > 0 ? Math.round((actualHra / basicDaDivisor) * payableDays) : 0);
      const earnedOtherAllowance = saved ? saved.earned_other_allowance_paise / 100 : (workingDays > 0 && payableDays > 0 ? Math.round((actualOtherAllowance / workingDays) * payableDays) : 0);
      const earnedElWages = saved ? saved.earned_el_wages_paise / 100 : (workingDays > 0 && payableDays > 0 ? Math.round((actualElWages / workingDays) * payableDays) : 0);
      const earnedBasicPlusDa = earnedBasic + earnedDa;

      const rateFormula = await this.getActiveFormula('rate_per_day', month, emp.current_client_id);
      const incFormula = await this.getActiveFormula('incentive_rate_per_hour', month, emp.current_client_id);
      const dynamicRates = calculateReferenceRates({
        actualBasic,
        actualDa,
        actualBasicPlusDa,
        actualHra,
        actualOtherAllowance,
        actualElWages,
        totalActual,
        scheduledWorkingDays: empMonthCal.scheduledWorkingDays,
        ratePerDayFormula: rateFormula?.formulaText,
        incentiveRateFormula: incFormula?.formulaText,
      });

      const resolvedRatePerDay = rateFormula?.formulaText
        ? dynamicRates.ratePerDay
        : (saved as any)?.rate_per_day_paise > 0
        ? (saved as any).rate_per_day_paise / 100
        : dynamicRates.ratePerDay;
      const resolvedIncentiveRatePerHour = incFormula?.formulaText
        ? dynamicRates.incentiveRatePerHour
        : (saved as any)?.incentive_rate_per_hour_paise > 0
        ? (saved as any).incentive_rate_per_hour_paise / 100
        : dynamicRates.incentiveRatePerHour;

      const employeeContext: EmployeeFormulaContext = {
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
        totalActual,
        ratePerDay: resolvedRatePerDay,
        incentiveRatePerHour: resolvedIncentiveRatePerHour,
        incentiveHours: (saved && (saved as any).incentive_hours !== undefined && (saved as any).incentive_hours !== null) ? Number((saved as any).incentive_hours) : otHours,
        calendarDays: daysInMonth,
        scheduledWorkingDays: empMonthCal.scheduledWorkingDays,
        scheduledWeeklyOffDays: empMonthCal.weeklyOffDays,
        payrollSalaryDivisor: empMonthCal.payrollSalaryDivisor ?? null,
        workingDays,
        payableDays,
        presentDays: p,
        publicHolidays: ph,
        absentDays: Number(att?.total_absent || 0),
        weeklyOffs: Number(att?.total_weekly_offs || 0),
        halfDays: hd,
        otHours,
        earnedBasic,
        earnedDa,
        earnedBasicPlusDa,
        earnedHra,
        earnedOtherAllowance,
        earnedElWages,
        existingBonus: saved ? saved.bonus_paise / 100 : undefined,
        existingIncentive: saved ? saved.incentive_paise / 100 : undefined,
        existingAttendanceBonus: saved ? saved.attendance_bonus_paise / 100 : undefined,
        existingOtherAllowance: saved ? saved.earned_other_allowance_paise / 100 : undefined,
        isBonusOverridden: Boolean(saved?.is_bonus_overridden),
        isIncentiveOverridden: Boolean(saved?.is_incentive_overridden),
        isAttendanceBonusOverridden: Boolean(saved?.is_attendance_bonus_overridden),
        isOtherAllowanceOverridden: Boolean((saved as any)?.is_other_allowance_overridden),
      };

      // Execute automatic calculation
      const execSummary = await this.evaluateEmployeeFormulas(employeeContext);

      const recordId = saved ? saved.id : `mer_${month}_${emp.id}`;
      const earnedBasicPaise = Math.round(execSummary.earnedBasic * 100);
      const earnedDaPaise = Math.round(execSummary.earnedDa * 100);
      const earnedHraPaise = Math.round(earnedHra * 100);
      const earnedOtherPaise = Math.round(execSummary.earnedOtherAllowance * 100);
      const earnedElPaise = Math.round(execSummary.earnedElWages * 100);

      const attBonusPaise = Math.round(execSummary.attendanceBonus * 100);
      const incentivePaise = Math.round(execSummary.incentive * 100);
      const bonusPaise = Math.round(execSummary.bonus * 100);

      const totalEarnedSalaryPaise =
        earnedBasicPaise + earnedDaPaise + earnedHraPaise + earnedOtherPaise + earnedElPaise;
      const totalAdditionalPaise = attBonusPaise + incentivePaise + bonusPaise;
      const totalEarningsPaise = totalEarnedSalaryPaise + totalAdditionalPaise;

      const recordStatus = saved ? saved.status : 'draft';
      const formulaVersionsJson = JSON.stringify(execSummary.formulaVersions);
      const calculationDetailsJson = JSON.stringify(execSummary.calculationDetails);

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
            is_bonus_overridden, is_incentive_overridden, is_attendance_bonus_overridden,
            is_other_allowance_overridden
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
            earned_other_allowance_paise = excluded.earned_other_allowance_paise,
            earned_el_wages_paise = excluded.earned_el_wages_paise,
            attendance_bonus_paise = excluded.attendance_bonus_paise,
            incentive_paise = excluded.incentive_paise,
            bonus_paise = excluded.bonus_paise,
            total_earnings_paise = excluded.total_earnings_paise,
            formula_versions_json = excluded.formula_versions_json,
            calculation_details_json = excluded.calculation_details_json,
            is_bonus_overridden = excluded.is_bonus_overridden,
            is_incentive_overridden = excluded.is_incentive_overridden,
            is_attendance_bonus_overridden = excluded.is_attendance_bonus_overridden,
            is_other_allowance_overridden = excluded.is_other_allowance_overridden,
            updated_at = excluded.updated_at`,
          args: [
            recordId,
            month,
            emp.id,
            emp.current_client_id,
            emp.basic_paise,
            emp.da_paise,
            emp.hra_paise,
            emp.other_allowance_paise,
            emp.el_wages_paise,
            emp.total_actual_earnings_paise || (emp.basic_paise + emp.da_paise + emp.hra_paise + emp.other_allowance_paise + emp.el_wages_paise),
            Math.round((employeeContext.ratePerDay || 0) * 100),
            Math.round((employeeContext.incentiveRatePerHour || 0) * 100),
            employeeContext.incentiveHours || 0,
            workingDays,
            payableDays,
            earnedBasicPaise,
            earnedDaPaise,
            earnedHraPaise,
            earnedOtherPaise,
            earnedElPaise,
            attBonusPaise,
            incentivePaise,
            bonusPaise,
            totalEarningsPaise,
            recordStatus,
            saved?.remarks || 'Auto-calculated via active formula versions',
            userEmail,
            now,
            now,
            formulaVersionsJson,
            calculationDetailsJson,
            execSummary.isBonusOverridden ? 1 : 0,
            execSummary.isIncentiveOverridden ? 1 : 0,
            execSummary.isAttendanceBonusOverridden ? 1 : 0,
            execSummary.isOtherAllowanceOverridden ? 1 : 0,
          ],
        },
        this.c
      );

      updatedCount++;
    }

    return {
      processedCount,
      updatedCount,
      skippedCount,
      reopenedCount: 0,
    };
  }
}
