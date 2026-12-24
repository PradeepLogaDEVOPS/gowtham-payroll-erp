import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient, batch } from '../sqlite';
import { calculateReferenceRates } from '@/lib/salary/rateCalculator';
import {
  getConfiguredComponentCodes,
  getComponentAmountPaise,
} from '@/lib/salary/dynamicComponents';
import type {
  SalaryType,
  SalaryStructureStatus,
  SalaryComponentCategory,
  SalaryComponentCalcType,
  ComponentInputMethod,
  SalaryComponentDefinition,
  MonthlySalaryInput,
} from '@/lib/types/domain';

export interface SalaryStructureRow {
  id: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  designation?: string;
  department?: string;
  client_id: string | null;
  client_name?: string | null;
  salary_type: SalaryType;
  base_rate_paise: number;
  gross_salary_paise: number;
  basic_paise: number;
  da_paise: number;
  hra_paise: number;
  other_allowance_paise: number;
  el_wages_paise: number;
  conveyance_paise?: number;
  variable_transport_paise?: number;
  washing_allowance_paise?: number;
  configured_components?: string[];
  total_actual_earnings_paise: number;
  rate_per_day_paise?: number;
  incentive_rate_per_hour_paise?: number;
  total_deductions_paise: number;
  net_salary_paise: number;
  employer_cost_paise: number;
  effective_from: string;
  effective_from_date?: string | null;
  effective_to: string | null;
  status: SalaryStructureStatus;
  is_active: number;
  version: number;
  remarks?: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
  components?: SalaryStructureComponentRow[];
}

export interface SalaryStructureComponentRow {
  id: string;
  structure_id: string;
  code: string;
  name: string;
  category: 'earning' | 'deduction' | 'employer_contribution';
  calc_type: 'fixed' | 'percentage' | 'formula';
  amount_paise: number;
  percentage: number;
  base_component_code: string | null;
  formula_expression: string | null;
  is_attendance_dependent: number;
  is_statutory: number;
  sort_order: number;
}

export interface SalaryRevisionRow {
  id: string;
  structure_id: string;
  employee_id: string;
  employee_code?: string;
  employee_name?: string;
  client_id: string | null;
  client_name?: string | null;
  revision_number: number;
  effective_date: string;
  previous_gross_paise: number;
  new_gross_paise: number;
  previous_components_json: string | null;
  new_components_json: string | null;
  reason: string;
  changed_by: string;
  created_at: string;
}

export interface MonthlySalaryInputRow {
  id: string;
  month: string;
  employee_id: string;
  employee_code?: string;
  employee_name?: string;
  client_id: string;
  client_name?: string;
  component_code: string;
  component_name?: string;
  master_amount_paise: number;
  override_amount_paise: number;
  remarks: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export class SalaryRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  /**
   * List all salary structures with optional client filter and search query
   */
  async listStructures(options?: {
    clientId?: string | null;
    allowedClientIds?: string[];
    search?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    structures: SalaryStructureRow[];
    total: number;
    totals: {
      count: number;
      basicPaise: number;
      daPaise: number;
      hraPaise: number;
      otherAllowancePaise: number;
      elWagesPaise: number;
      conveyancePaise: number;
      totalActualEarningsPaise: number;
      ratePerDayPaise: number;
      incentiveRatePerHourPaise: number;
    };
  }> {
    const conditions: string[] = [];
    const args: any[] = [];

    if (options?.clientId && options.clientId !== 'all') {
      conditions.push('(s.client_id = ? OR e.current_client_id = ?)');
      args.push(options.clientId, options.clientId);
    } else if (options?.allowedClientIds !== undefined) {
      if (options.allowedClientIds.length === 0) {
        conditions.push('1 = 0');
      } else {
        const placeholders = options.allowedClientIds.map(() => '?').join(', ');
        conditions.push(`(s.client_id IN (${placeholders}) OR e.current_client_id IN (${placeholders}))`);
        args.push(...options.allowedClientIds, ...options.allowedClientIds);
      }
    }

    if (options?.status && options.status !== 'all') {
      conditions.push('s.status = ?');
      args.push(options.status);
    }

    if (options?.search && options.search.trim()) {
      const q = `%${options.search.trim()}%`;
      conditions.push('(e.name LIKE ? OR e.employee_code LIKE ?)');
      args.push(q, q);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const limit = options?.limit || 1000;
    const offset = options?.offset || 0;

    const ssCols = await queryAll<{ name: string }>({ sql: `PRAGMA table_info(salary_structures)`, args: [] }, this.c);
    const hasConvCol = ssCols.some((c) => c.name === 'conveyance_paise');
    const convFallbackSubquery = `(SELECT amount_paise FROM salary_structure_components WHERE structure_id = s.id AND code = 'conveyance' LIMIT 1)`;
    const varTransportSubquery = `(SELECT amount_paise FROM salary_structure_components WHERE structure_id = s.id AND code = 'variable_transport' LIMIT 1)`;
    const washingSubquery = `(SELECT amount_paise FROM salary_structure_components WHERE structure_id = s.id AND code = 'washing_allowance' LIMIT 1)`;
    const convSumExpr = hasConvCol
      ? `COALESCE(SUM(COALESCE(NULLIF(s.conveyance_paise, 0), ${convFallbackSubquery}, 0)), 0) as conveyance_paise,`
      : `COALESCE(SUM(COALESCE(${convFallbackSubquery}, 0)), 0) as conveyance_paise,`;

    const [countRes, rows] = await Promise.all([
      queryOne<{
        count: number;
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
          sql: `SELECT COUNT(*) as count,
                       COALESCE(SUM(s.basic_paise), 0) as basic_paise,
                       COALESCE(SUM(s.da_paise), 0) as da_paise,
                       COALESCE(SUM(s.hra_paise), 0) as hra_paise,
                       COALESCE(SUM(s.other_allowance_paise), 0) as other_allowance_paise,
                       COALESCE(SUM(s.el_wages_paise), 0) as el_wages_paise,
                       ${convSumExpr}
                       COALESCE(SUM(COALESCE(${varTransportSubquery}, 0)), 0) as variable_transport_paise,
                       COALESCE(SUM(COALESCE(${washingSubquery}, 0)), 0) as washing_allowance_paise,
                       COALESCE(SUM(s.total_actual_earnings_paise), 0) as total_actual_earnings_paise,
                       COALESCE(SUM(s.rate_per_day_paise), 0) as rate_per_day_paise,
                       COALESCE(SUM(s.incentive_rate_per_hour_paise), 0) as incentive_rate_per_hour_paise
                FROM salary_structures s
                JOIN employees e ON s.employee_id = e.id
                LEFT JOIN client_companies c ON COALESCE(s.client_id, e.current_client_id) = c.id
                ${whereClause}`,
          args,
        },
        this.c
      ),
      queryAll<SalaryStructureRow>(
        {
          sql: `SELECT s.*, 
                       e.name as employee_name, 
                       e.employee_code,
                       e.designation,
                       e.department,
                       c.name as client_name
                FROM salary_structures s
                JOIN employees e ON s.employee_id = e.id
                LEFT JOIN client_companies c ON COALESCE(s.client_id, e.current_client_id) = c.id
                ${whereClause}
                ORDER BY s.is_active DESC, e.employee_code ASC
                LIMIT ? OFFSET ?`,
          args: [...args, limit, offset],
        },
        this.c
      ),
    ]);

    const total = Number(countRes?.count || 0);
    const totals = {
      count: total,
      basicPaise: Number(countRes?.basic_paise || 0),
      daPaise: Number(countRes?.da_paise || 0),
      hraPaise: Number(countRes?.hra_paise || 0),
      otherAllowancePaise: Number(countRes?.other_allowance_paise || 0),
      elWagesPaise: Number(countRes?.el_wages_paise || 0),
      conveyancePaise: Number(countRes?.conveyance_paise || 0),
      variableTransportPaise: Number(countRes?.variable_transport_paise || 0),
      washingAllowancePaise: Number(countRes?.washing_allowance_paise || 0),
      totalActualEarningsPaise: Number(countRes?.total_actual_earnings_paise || 0),
      ratePerDayPaise: Number(countRes?.rate_per_day_paise || 0),
      incentiveRatePerHourPaise: Number(countRes?.incentive_rate_per_hour_paise || 0),
    };

    // Batch-fetch components for all returned structures in chunked IN (...) queries
    if (rows.length > 0) {
      const componentsByStruct = new Map<string, SalaryStructureComponentRow[]>();
      const CHUNK_SIZE = 400; // Safe margin below SQLite's 999 bind parameter limit
      const structureIds = rows.map((r) => r.id);

      for (let i = 0; i < structureIds.length; i += CHUNK_SIZE) {
        const chunk = structureIds.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(', ');
        const components = await queryAll<SalaryStructureComponentRow>(
          {
            sql: `SELECT * FROM salary_structure_components
                  WHERE structure_id IN (${placeholders})
                  ORDER BY structure_id ASC, sort_order ASC`,
            args: chunk,
          },
          this.c
        );
        for (const comp of components) {
          let list = componentsByStruct.get(comp.structure_id);
          if (!list) {
            list = [];
            componentsByStruct.set(comp.structure_id, list);
          }
          list.push(comp);
        }
      }

      for (const row of rows) {
        const comps = componentsByStruct.get(row.id) || [];
        row.components = comps;
        if (!row.conveyance_paise || Number(row.conveyance_paise) === 0) {
          const convComp = comps.find((c) => c.code === 'conveyance');
          if (convComp && Number(convComp.amount_paise) > 0) {
            (row as any).conveyance_paise = Number(convComp.amount_paise);
          }
        }
        row.variable_transport_paise = getComponentAmountPaise(row, 'variable_transport');
        row.washing_allowance_paise = getComponentAmountPaise(row, 'washing_allowance');
        row.configured_components = getConfiguredComponentCodes(row);
      }
    }

    return { structures: rows, total, totals };
  }

  /**
   * Find single structure by ID with components
   */
  async findById(id: string): Promise<SalaryStructureRow | null> {
    const structure = await queryOne<SalaryStructureRow>(
      {
        sql: `SELECT s.*, 
                     e.name as employee_name, 
                     e.employee_code,
                     e.designation,
                     e.department,
                     c.name as client_name
              FROM salary_structures s
              JOIN employees e ON s.employee_id = e.id
              LEFT JOIN client_companies c ON COALESCE(s.client_id, e.current_client_id) = c.id
              WHERE s.id = ?`,
        args: [id],
      },
      this.c
    );

    if (!structure) return null;

    const components = await queryAll<SalaryStructureComponentRow>(
      {
        sql: 'SELECT * FROM salary_structure_components WHERE structure_id = ? ORDER BY sort_order ASC',
        args: [id],
      },
      this.c
    );

    const enriched: SalaryStructureRow = {
      ...structure,
      components,
      variable_transport_paise: getComponentAmountPaise({ ...structure, components }, 'variable_transport'),
      washing_allowance_paise: getComponentAmountPaise({ ...structure, components }, 'washing_allowance'),
      configured_components: getConfiguredComponentCodes({ ...structure, components }),
    };
    return enriched;
  }

  /**
   * Find active effective structure for employee at given date
   */
  async findEffectiveForEmployee(employeeId: string, date: string): Promise<SalaryStructureRow | null> {
    const normalizedDate = date.length === 7 ? `${date}-01` : date;

    const structure = await queryOne<SalaryStructureRow>(
      {
        sql: `SELECT s.*, 
                     e.name as employee_name, 
                     e.employee_code,
                     e.designation,
                     e.department,
                     c.name as client_name
              FROM salary_structures s
              JOIN employees e ON s.employee_id = e.id
              LEFT JOIN client_companies c ON COALESCE(s.client_id, e.current_client_id) = c.id
              WHERE s.employee_id = ?
                AND s.status = 'active'
                AND s.effective_from <= ?
                AND (s.effective_to IS NULL OR s.effective_to >= ?)
              ORDER BY s.version DESC, s.effective_from DESC
              LIMIT 1`,
        args: [employeeId, normalizedDate, normalizedDate],
      },
      this.c
    );

    if (!structure) return null;

    const components = await queryAll<SalaryStructureComponentRow>(
      {
        sql: 'SELECT * FROM salary_structure_components WHERE structure_id = ? ORDER BY sort_order ASC',
        args: [structure.id],
      },
      this.c
    );

    return {
      ...structure,
      components,
      variable_transport_paise: getComponentAmountPaise({ ...structure, components }, 'variable_transport'),
      washing_allowance_paise: getComponentAmountPaise({ ...structure, components }, 'washing_allowance'),
      configured_components: getConfiguredComponentCodes({ ...structure, components }),
    };
  }

  /**
   * Create or replace employee salary structure
   */
  async createStructure(data: {
    employeeId: string;
    clientId?: string | null;
    salaryType?: SalaryType;
    baseRatePaise?: number;
    basicPaise?: number;
    daPaise?: number;
    hraPaise?: number;
    otherAllowancePaise?: number;
    elWagesPaise?: number;
    conveyancePaise?: number;
    variableTransportPaise?: number;
    washingAllowancePaise?: number;
    totalActualEarningsPaise?: number;
    ratePerDayPaise?: number;
    incentiveRatePerHourPaise?: number;
    grossSalaryPaise?: number;
    totalDeductionsPaise?: number;
    netSalaryPaise?: number;
    employerCostPaise?: number;
    effectiveFrom: string;
    effectiveTo?: string | null;
    status?: SalaryStructureStatus;
    remarks?: string | null;
    approvedBy?: string | null;
    components?: Array<{
      code: string;
      name: string;
      category: 'earning' | 'deduction' | 'employer_contribution';
      calcType: 'fixed' | 'percentage' | 'formula';
      amountPaise: number;
      percentage?: number;
      baseComponentCode?: string | null;
      formulaExpression?: string | null;
      isAttendanceDependent?: boolean;
      isStatutory?: boolean;
      sortOrder?: number;
    }>;
  }): Promise<SalaryStructureRow> {
    const now = new Date().toISOString();
    const id = `sal_${data.employeeId}_${Date.now()}`;

    // Resolve client if not passed
    let clientId = data.clientId || null;
    if (!clientId) {
      const emp = await queryOne<{ current_client_id: string | null }>(
        { sql: 'SELECT current_client_id FROM employees WHERE id = ?', args: [data.employeeId] },
        this.c
      );
      clientId = emp?.current_client_id || null;
    }

    // Extract component values from components array if not provided directly
    const compBasic = data.components?.find((c) => c.code.toLowerCase() === 'basic')?.amountPaise;
    const compDa = data.components?.find((c) => c.code.toLowerCase() === 'da')?.amountPaise;
    const compHra = data.components?.find((c) => c.code.toLowerCase() === 'hra')?.amountPaise;
    const compOther = data.components?.find((c) => c.code.toLowerCase() === 'other_allowance')?.amountPaise;
    const compEl = data.components?.find((c) => c.code.toLowerCase() === 'el_wages')?.amountPaise;
    const compConv = data.components?.find((c) => c.code.toLowerCase() === 'conveyance')?.amountPaise;
    const compVarTransport = data.components?.find((c) => c.code.toLowerCase() === 'variable_transport')?.amountPaise;
    const compWashing = data.components?.find((c) => c.code.toLowerCase() === 'washing_allowance')?.amountPaise;

    const basic = Math.max(0, Math.round(data.basicPaise !== undefined ? data.basicPaise : compBasic || 0));
    const da = Math.max(0, Math.round(data.daPaise !== undefined ? data.daPaise : compDa || 0));
    const hra = Math.max(0, Math.round(data.hraPaise !== undefined ? data.hraPaise : compHra || 0));
    const other = Math.max(0, Math.round(data.otherAllowancePaise !== undefined ? data.otherAllowancePaise : compOther || 0));
    const el = Math.max(0, Math.round(data.elWagesPaise !== undefined ? data.elWagesPaise : compEl || 0));
    const conveyance = Math.max(0, Math.round(data.conveyancePaise !== undefined ? data.conveyancePaise : compConv || 0));
    const variableTransport = Math.max(0, Math.round(data.variableTransportPaise !== undefined ? data.variableTransportPaise : compVarTransport || 0));
    const washingAllowance = Math.max(0, Math.round(data.washingAllowancePaise !== undefined ? data.washingAllowancePaise : compWashing || 0));

    const totalActualEarnings = data.totalActualEarningsPaise !== undefined
      ? Math.round(data.totalActualEarningsPaise)
      : basic + da + hra + other + el + conveyance + variableTransport + washingAllowance;

    let ratePerDay = Math.max(0, Math.round(data.ratePerDayPaise || 0));
    let incRatePerHour = Math.max(0, Math.round(data.incentiveRatePerHourPaise || 0));

    // If ratePerDay or incRatePerHour are 0 or not provided, calculate them automatically using the active formula
    if (ratePerDay === 0 || incRatePerHour === 0) {
      const basicRupees = basic / 100;
      const daRupees = da / 100;
      const totalActualRupees = totalActualEarnings / 100;
      const basicPlusDaRupees = basicRupees + daRupees;

      const calc = calculateReferenceRates({
        actualBasic: basicRupees,
        actualDa: daRupees,
        basicPlusDa: basicPlusDaRupees,
        actualHra: hra / 100,
        actualOtherAllowance: other / 100,
        actualElWages: el / 100,
        totalActual: totalActualRupees,
        scheduledWorkingDays: 26,
      });

      if (ratePerDay === 0 && calc.ratePerDay > 0) {
        ratePerDay = Math.round(calc.ratePerDay * 100);
      }
      if (incRatePerHour === 0 && calc.incentiveRatePerHour > 0) {
        incRatePerHour = Math.round(calc.incentiveRatePerHour * 100);
      }
    }

    const grossSalary = data.grossSalaryPaise !== undefined ? Math.round(data.grossSalaryPaise) : totalActualEarnings;
    const baseRate = data.baseRatePaise !== undefined ? Math.round(data.baseRatePaise) : grossSalary;
    const deductions = Math.max(0, Math.round(data.totalDeductionsPaise || 0));
    const netSalary = data.netSalaryPaise !== undefined ? Math.round(data.netSalaryPaise) : Math.max(0, grossSalary - deductions);
    const employerCost = data.employerCostPaise !== undefined ? Math.round(data.employerCostPaise) : grossSalary;

    // Resolve valid user ID for approvedBy to satisfy foreign key (approved_by -> users.id)
    let approvedByUserId: string | null = null;
    if (data.approvedBy) {
      const u = await queryOne<{ id: string }>(
        { sql: 'SELECT id FROM users WHERE id = ? OR email = ? LIMIT 1', args: [data.approvedBy, data.approvedBy] },
        this.c
      );
      approvedByUserId = u?.id || null;
    }
    if (!approvedByUserId) {
      const defaultAdmin = await queryOne<{ id: string }>({ sql: 'SELECT id FROM users LIMIT 1', args: [] }, this.c);
      approvedByUserId = defaultAdmin?.id || null;
    }

    // Get previous active structure to supersede it and increment version
    const prev = await this.findEffectiveForEmployee(data.employeeId, data.effectiveFrom);
    let version = prev ? prev.version + 1 : 1;

    if (data.status === 'active' || !data.status) {
      // Ensure no overlapping active structure (including earlier/later effective_from) remains active
      const maxRow = await queryOne<{ max_ver: number | null }>(
        {
          sql: `SELECT MAX(version) as max_ver FROM salary_structures WHERE employee_id = ?`,
          args: [data.employeeId],
        },
        this.c
      );
      if (maxRow?.max_ver && maxRow.max_ver >= version) {
        version = maxRow.max_ver + 1;
      }

      const effectiveToCheck = data.effectiveTo || '9999-12-31';
      await execute(
        {
          sql: `UPDATE salary_structures
                SET status = 'superseded', is_active = 0, effective_to = COALESCE(effective_to, ?), updated_at = ?
                WHERE employee_id = ? AND is_active = 1
                  AND COALESCE(effective_from_date, effective_from) <= ?
                  AND COALESCE(effective_to, '9999-12-31') >= ?`,
          args: [data.effectiveFrom, now, data.employeeId, effectiveToCheck, data.effectiveFrom],
        },
        this.c
      );
    }

    if (prev && (data.status === 'active' || !data.status)) {
      await execute(
        {
          sql: `UPDATE salary_structures 
                SET status = 'superseded', is_active = 0, effective_to = ?, updated_at = ? 
                WHERE id = ?`,
          args: [data.effectiveFrom, now, prev.id],
        },
        this.c
      );

      // Create an automatic revision log for the historical transition
      const revId = `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await execute(
        {
          sql: `INSERT INTO salary_revisions (
            id, structure_id, employee_id, client_id, revision_number, effective_date,
            previous_gross_paise, new_gross_paise, previous_components_json, new_components_json,
            reason, changed_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            revId,
            prev.id,
            data.employeeId,
            clientId,
            version,
            data.effectiveFrom,
            prev.gross_salary_paise,
            grossSalary,
            JSON.stringify(prev.components || []),
            JSON.stringify(data.components || []),
            data.remarks || 'Salary Structure Created/Updated',
            approvedByUserId || data.approvedBy || 'admin-local',
            now,
          ],
        },
        this.c
      );
    }

    const isActive = (data.status || 'active') === 'active' ? 1 : 0;
    const ssCols = await queryAll<{ name: string }>({ sql: `PRAGMA table_info(salary_structures)`, args: [] }, this.c);
    const hasConveyanceCol = ssCols.some((c) => c.name === 'conveyance_paise');

    if (hasConveyanceCol) {
      await execute(
        {
          sql: `INSERT INTO salary_structures (
            id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
            basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, conveyance_paise, total_actual_earnings_paise,
            rate_per_day_paise, incentive_rate_per_hour_paise,
            total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date,
            effective_to, status, is_active, version, remarks, approved_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            id,
            data.employeeId,
            clientId,
            data.salaryType || 'monthly_fixed',
            baseRate,
            grossSalary,
            basic,
            da,
            hra,
            other,
            el,
            conveyance,
            totalActualEarnings,
            ratePerDay,
            incRatePerHour,
            deductions,
            netSalary,
            employerCost,
            data.effectiveFrom,
            data.effectiveFrom,
            data.effectiveTo || null,
            data.status || 'active',
            isActive,
            version,
            data.remarks || null,
            approvedByUserId,
            now,
            now,
          ],
        },
        this.c
      );
    } else {
      await execute(
        {
          sql: `INSERT INTO salary_structures (
            id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
            basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise,
            rate_per_day_paise, incentive_rate_per_hour_paise,
            total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date,
            effective_to, status, is_active, version, remarks, approved_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            id,
            data.employeeId,
            clientId,
            data.salaryType || 'monthly_fixed',
            baseRate,
            grossSalary,
            basic,
            da,
            hra,
            other,
            el,
            totalActualEarnings,
            ratePerDay,
            incRatePerHour,
            deductions,
            netSalary,
            employerCost,
            data.effectiveFrom,
            data.effectiveFrom,
            data.effectiveTo || null,
            data.status || 'active',
            isActive,
            version,
            data.remarks || null,
            approvedByUserId,
            now,
            now,
          ],
        },
        this.c
      );
    }

    // Build dynamic configured components when not passed explicitly
    const componentsToInsert = data.components && data.components.length > 0
      ? data.components
      : [
          ...(basic > 0 ? [{ code: 'basic', name: 'Basic', category: 'earning' as const, calcType: 'fixed' as const, amountPaise: basic, formulaExpression: 'configured', sortOrder: 1 }] : []),
          ...(da > 0 ? [{ code: 'da', name: 'DA (Dearness Allowance)', category: 'earning' as const, calcType: 'fixed' as const, amountPaise: da, formulaExpression: 'configured', sortOrder: 2 }] : []),
          ...(hra > 0 ? [{ code: 'hra', name: 'HRA (House Rent Allowance)', category: 'earning' as const, calcType: 'fixed' as const, amountPaise: hra, formulaExpression: 'configured', sortOrder: 3 }] : []),
          ...(variableTransport > 0 ? [{ code: 'variable_transport', name: 'Variable Transport Allowance', category: 'earning' as const, calcType: 'formula' as const, amountPaise: variableTransport, formulaExpression: 'configured', sortOrder: 4 }] : []),
          ...(washingAllowance > 0 ? [{ code: 'washing_allowance', name: 'Washing Allowance', category: 'earning' as const, calcType: 'formula' as const, amountPaise: washingAllowance, formulaExpression: 'configured', sortOrder: 5 }] : []),
          ...(other > 0 ? [{ code: 'other_allowance', name: 'Other Allowance', category: 'earning' as const, calcType: 'fixed' as const, amountPaise: other, formulaExpression: 'configured', sortOrder: 6 }] : []),
          ...(el > 0 ? [{ code: 'el_wages', name: 'EL Wages', category: 'earning' as const, calcType: 'fixed' as const, amountPaise: el, formulaExpression: 'configured', sortOrder: 7 }] : []),
          ...(conveyance > 0
            ? [{ code: 'conveyance', name: 'Conveyance Allowance', category: 'earning' as const, calcType: 'fixed' as const, amountPaise: conveyance, formulaExpression: 'configured', sortOrder: 8 }]
            : []),
        ];

    for (let idx = 0; idx < componentsToInsert.length; idx++) {
      const cmp = componentsToInsert[idx];
      await execute(
        {
          sql: `INSERT INTO salary_structure_components (
            id, structure_id, code, name, category, calc_type, amount_paise,
            percentage, base_component_code, formula_expression,
            is_attendance_dependent, is_statutory, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            `cmp_${id}_${cmp.code}`,
            id,
            cmp.code,
            cmp.name,
            cmp.category,
            cmp.calcType,
            cmp.amountPaise || 0,
            cmp.percentage || 0.0,
            cmp.baseComponentCode || null,
            cmp.formulaExpression || null,
            cmp.isAttendanceDependent === false ? 0 : 1,
            cmp.isStatutory ? 1 : 0,
            cmp.sortOrder !== undefined ? cmp.sortOrder : idx + 1,
          ],
        },
        this.c
      );
    }

    const created = await this.findById(id);
    if (!created) throw new Error('Failed to create salary structure');
    return created;
  }

  /**
   * Create an explicit salary revision record & upgrade salary structure
   */
  async createRevision(data: {
    structureId: string;
    effectiveDate: string;
    reason: string;
    changedBy: string;
    basicPaise?: number;
    daPaise?: number;
    hraPaise?: number;
    otherAllowancePaise?: number;
    elWagesPaise?: number;
    newGrossPaise?: number;
  }): Promise<{ revision: SalaryRevisionRow; newStructure: SalaryStructureRow }> {
    const current = await this.findById(data.structureId);
    if (!current) throw new Error('Salary structure not found');

    const basic = data.basicPaise !== undefined ? Math.round(data.basicPaise) : current.basic_paise;
    const da = data.daPaise !== undefined ? Math.round(data.daPaise) : current.da_paise;
    const hra = data.hraPaise !== undefined ? Math.round(data.hraPaise) : current.hra_paise;
    const other = data.otherAllowancePaise !== undefined ? Math.round(data.otherAllowancePaise) : current.other_allowance_paise;
    const el = data.elWagesPaise !== undefined ? Math.round(data.elWagesPaise) : current.el_wages_paise;

    const totalActualEarnings = basic + da + hra + other + el;
    const newGross = data.newGrossPaise !== undefined ? Math.round(data.newGrossPaise) : totalActualEarnings;

    const now = new Date().toISOString();
    const revId = `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    let approvedByUserId: string | null = null;
    if (data.changedBy) {
      const u = await queryOne<{ id: string }>(
        { sql: 'SELECT id FROM users WHERE id = ? OR email = ? LIMIT 1', args: [data.changedBy, data.changedBy] },
        this.c
      );
      approvedByUserId = u?.id || null;
    }
    if (!approvedByUserId) {
      const defaultAdmin = await queryOne<{ id: string }>({ sql: 'SELECT id FROM users LIMIT 1', args: [] }, this.c);
      approvedByUserId = defaultAdmin?.id || null;
    }

    const prevComponents = current.components || [
      { code: 'basic', name: 'Basic', amount_paise: current.basic_paise },
      { code: 'da', name: 'DA (Dearness Allowance)', amount_paise: current.da_paise },
      { code: 'hra', name: 'HRA (House Rent Allowance)', amount_paise: current.hra_paise },
      { code: 'other_allowance', name: 'Other Allowance', amount_paise: current.other_allowance_paise },
      { code: 'el_wages', name: 'EL Wages', amount_paise: current.el_wages_paise },
    ];

    const newComponents = [
      { code: 'basic', name: 'Basic', amount_paise: basic },
      { code: 'da', name: 'DA (Dearness Allowance)', amount_paise: da },
      { code: 'hra', name: 'HRA (House Rent Allowance)', amount_paise: hra },
      { code: 'other_allowance', name: 'Other Allowance', amount_paise: other },
      { code: 'el_wages', name: 'EL Wages', amount_paise: el },
    ];

    // Supersede current
    await execute(
      {
        sql: `UPDATE salary_structures 
              SET status = 'superseded', is_active = 0, effective_to = ?, updated_at = ? 
              WHERE id = ?`,
        args: [data.effectiveDate, now, current.id],
      },
      this.c
    );

    // Insert new versioned structure
    const newStructureId = `sal_${current.employee_id}_${Date.now()}`;
    const nextVersion = current.version + 1;

    await execute(
      {
        sql: `INSERT INTO salary_structures (
          id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
          basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise,
          rate_per_day_paise, incentive_rate_per_hour_paise,
          total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date,
          effective_to, status, is_active, version, remarks, approved_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'active', 1, ?, ?, ?, ?, ?)`,
        args: [
          newStructureId,
          current.employee_id,
          current.client_id,
          current.salary_type,
          newGross,
          newGross,
          basic,
          da,
          hra,
          other,
          el,
          totalActualEarnings,
          current.rate_per_day_paise || 0,
          current.incentive_rate_per_hour_paise || 0,
          current.total_deductions_paise,
          Math.max(0, newGross - current.total_deductions_paise),
          newGross,
          data.effectiveDate,
          data.effectiveDate,
          nextVersion,
          data.reason,
          approvedByUserId,
          now,
          now,
        ],
      },
      this.c
    );

    // Insert new components
    for (let i = 0; i < newComponents.length; i++) {
      const c = newComponents[i];
      await execute(
        {
          sql: `INSERT INTO salary_structure_components (
            id, structure_id, code, name, category, calc_type, amount_paise,
            percentage, base_component_code, formula_expression,
            is_attendance_dependent, is_statutory, sort_order
          ) VALUES (?, ?, ?, ?, 'earning', 'fixed', ?, 0, NULL, NULL, 1, 0, ?)`,
          args: [`cmp_${newStructureId}_${c.code}`, newStructureId, c.code, c.name, c.amount_paise, i + 1],
        },
        this.c
      );
    }

    // Insert revision log
    await execute(
      {
        sql: `INSERT INTO salary_revisions (
          id, structure_id, employee_id, client_id, revision_number, effective_date,
          previous_gross_paise, new_gross_paise, previous_components_json, new_components_json,
          reason, changed_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          revId,
          newStructureId,
          current.employee_id,
          current.client_id,
          nextVersion,
          data.effectiveDate,
          current.gross_salary_paise,
          newGross,
          JSON.stringify(prevComponents),
          JSON.stringify(newComponents),
          data.reason,
          approvedByUserId,
          now,
        ],
      },
      this.c
    );

    const revision = await queryOne<SalaryRevisionRow>(
      { sql: 'SELECT * FROM salary_revisions WHERE id = ?', args: [revId] },
      this.c
    );
    const newStructure = await this.findById(newStructureId);

    if (!revision || !newStructure) throw new Error('Failed to create revision');
    return { revision, newStructure };
  }

  /**
   * List all salary revisions
   */
  async listRevisions(options?: {
    employeeId?: string;
    clientId?: string;
    limit?: number;
  }): Promise<SalaryRevisionRow[]> {
    const conditions: string[] = [];
    const args: any[] = [];

    if (options?.employeeId) {
      conditions.push('r.employee_id = ?');
      args.push(options.employeeId);
    }

    if (options?.clientId && options.clientId !== 'all') {
      conditions.push('(r.client_id = ? OR e.current_client_id = ?)');
      args.push(options.clientId, options.clientId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = options?.limit || 1000;

    const rows = await queryAll<SalaryRevisionRow>(
      {
        sql: `SELECT r.*,
                     e.employee_code,
                     e.name as employee_name,
                     c.name as client_name
              FROM salary_revisions r
              JOIN employees e ON r.employee_id = e.id
              LEFT JOIN client_companies c ON COALESCE(r.client_id, e.current_client_id) = c.id
              ${whereClause}
              ORDER BY r.created_at DESC
              LIMIT ?`,
        args: [...args, limit],
      },
      this.c
    );

    return rows;
  }

  /**
   * Get Monthly Salary Inputs (Variables) for a given month (YYYY-MM).
   * Compares active Salary Master with monthly overrides.
   * If no override exists, defaults to Master value (hasOverride = false).
   */
  async getMonthlyInputs(month: string, clientId?: string | null): Promise<MonthlySalaryInput[]> {
    // 1. Get overridable component definitions
    const defs = await queryAll<{ code: string; name: string }>(
      {
        sql: `SELECT code, name FROM salary_component_definitions WHERE is_overridable = 1 AND is_active = 1 ORDER BY sort_order ASC`,
      },
      this.c
    );

    const targetComponents = defs.length > 0 ? defs : [
      { code: 'other_allowance', name: 'Other Allowance' },
      { code: 'el_wages', name: 'EL Wages' },
    ];

    // 2. Fetch all active employees (optionally filtered by client) with their active salary structure
    const clientCondition = clientId && clientId !== 'all' ? 'AND e.current_client_id = ?' : '';
    const clientArgs = clientId && clientId !== 'all' ? [clientId] : [];

    const employees = await queryAll<{
      id: string;
      employee_code: string;
      name: string;
      current_client_id: string;
      client_name: string;
      structure_id: string | null;
      basic_paise: number;
      da_paise: number;
      hra_paise: number;
      other_allowance_paise: number;
      el_wages_paise: number;
    }>(
      {
        sql: `SELECT e.id, 
                     e.employee_code, 
                     e.name, 
                     e.current_client_id,
                     c.name as client_name,
                     s.id as structure_id,
                     COALESCE(s.basic_paise, 0) as basic_paise,
                     COALESCE(s.da_paise, 0) as da_paise,
                     COALESCE(s.hra_paise, 0) as hra_paise,
                     COALESCE(s.other_allowance_paise, 0) as other_allowance_paise,
                     COALESCE(s.el_wages_paise, 0) as el_wages_paise
              FROM employees e
              LEFT JOIN client_companies c ON e.current_client_id = c.id
              LEFT JOIN salary_structures s ON e.id = s.employee_id AND s.is_active = 1
              WHERE e.status = 'active' ${clientCondition}
              ORDER BY e.employee_code ASC`,
        args: clientArgs,
      },
      this.c
    );

    // 3. Fetch existing overrides for this month
    const overrides = await queryAll<MonthlySalaryInputRow>(
      {
        sql: `SELECT * FROM monthly_salary_inputs WHERE month = ?`,
        args: [month],
      },
      this.c
    );

    const overrideMap = new Map<string, MonthlySalaryInputRow>();
    for (const ov of overrides) {
      overrideMap.set(`${ov.employee_id}_${ov.component_code}`, ov);
    }

    // 4. Build output list
    const results: MonthlySalaryInput[] = [];

    for (const emp of employees) {
      for (const comp of targetComponents) {
        // Master amount
        let masterPaise = 0;
        if (comp.code === 'other_allowance') {
          masterPaise = emp.other_allowance_paise;
        } else if (comp.code === 'el_wages') {
          masterPaise = emp.el_wages_paise;
        } else {
          masterPaise = 0;
        }

        const masterAmount = masterPaise / 100;
        const ov = overrideMap.get(`${emp.id}_${comp.code}`);

        if (ov) {
          const overrideAmount = ov.override_amount_paise / 100;
          results.push({
            id: ov.id,
            month,
            employeeId: emp.id,
            employeeCode: emp.employee_code,
            employeeName: emp.name,
            clientId: emp.current_client_id || '',
            clientName: emp.client_name,
            componentCode: comp.code,
            componentName: comp.name,
            masterAmount,
            overrideAmount,
            difference: overrideAmount - masterAmount,
            hasOverride: true,
            remarks: ov.remarks || undefined,
            createdBy: ov.created_by || undefined,
            createdAt: ov.created_at,
            updatedAt: ov.updated_at,
          });
        } else {
          // Fallback to Salary Master (no override entered)
          results.push({
            id: `temp_${emp.id}_${comp.code}_${month}`,
            month,
            employeeId: emp.id,
            employeeCode: emp.employee_code,
            employeeName: emp.name,
            clientId: emp.current_client_id || '',
            clientName: emp.client_name,
            componentCode: comp.code,
            componentName: comp.name,
            masterAmount,
            overrideAmount: masterAmount,
            difference: 0,
            hasOverride: false,
            remarks: undefined,
          });
        }
      }
    }

    return results;
  }

  /**
   * Upsert a single monthly salary input override
   */
  async saveMonthlyInput(data: {
    month: string;
    employeeId: string;
    clientId?: string;
    componentCode: string;
    overrideAmountPaise: number;
    masterAmountPaise?: number;
    remarks?: string;
    createdBy?: string;
  }): Promise<void> {
    const now = new Date().toISOString();

    let clientId = data.clientId;
    if (!clientId) {
      const emp = await queryOne<{ current_client_id: string }>(
        { sql: 'SELECT current_client_id FROM employees WHERE id = ?', args: [data.employeeId] },
        this.c
      );
      clientId = emp?.current_client_id || '';
    }

    // Lookup master amount if not supplied
    let masterPaise = data.masterAmountPaise;
    if (masterPaise === undefined) {
      const struct = await queryOne<any>(
        {
          sql: `SELECT basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise 
                FROM salary_structures 
                WHERE employee_id = ? AND is_active = 1`,
          args: [data.employeeId],
        },
        this.c
      );
      if (data.componentCode === 'other_allowance') {
        masterPaise = struct?.other_allowance_paise || 0;
      } else if (data.componentCode === 'el_wages') {
        masterPaise = struct?.el_wages_paise || 0;
      } else {
        masterPaise = 0;
      }
    }

    const id = `msi_${data.month}_${data.employeeId}_${data.componentCode}`;

    await execute(
      {
        sql: `INSERT INTO monthly_salary_inputs (
          id, month, employee_id, client_id, component_code, master_amount_paise,
          override_amount_paise, remarks, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(month, employee_id, component_code) DO UPDATE SET
          override_amount_paise = excluded.override_amount_paise,
          master_amount_paise = excluded.master_amount_paise,
          remarks = excluded.remarks,
          created_by = excluded.created_by,
          updated_at = excluded.updated_at`,
        args: [
          id,
          data.month,
          data.employeeId,
          clientId,
          data.componentCode,
          Math.round(masterPaise || 0),
          Math.round(data.overrideAmountPaise),
          data.remarks || null,
          data.createdBy || null,
          now,
          now,
        ],
      },
      this.c
    );
  }

  /**
   * Reset / Delete a monthly override so it falls back cleanly to Master
   */
  async deleteMonthlyInput(month: string, employeeId: string, componentCode: string): Promise<void> {
    await execute(
      {
        sql: `DELETE FROM monthly_salary_inputs WHERE month = ? AND employee_id = ? AND component_code = ?`,
        args: [month, employeeId, componentCode],
      },
      this.c
    );
  }

  /**
   * Bulk save monthly salary inputs (used for Excel upload)
   */
  async bulkSaveMonthlyInputs(
    inputs: Array<{
      month: string;
      employeeId: string;
      clientId?: string;
      componentCode: string;
      overrideAmountPaise: number;
      remarks?: string;
      createdBy?: string;
    }>
  ): Promise<{ savedCount: number }> {
    for (const item of inputs) {
      await this.saveMonthlyInput(item);
    }
    return { savedCount: inputs.length };
  }

  /**
   * List all component definitions
   */
  async listComponentDefinitions(clientId?: string): Promise<Array<SalaryComponentDefinition & {
    policyStatus?: 'global_default' | 'company_custom' | 'inactive';
    ruleMode?: string;
    visualRulesJson?: string | null;
  }>> {
    const rows = await queryAll<any>(
      {
        sql: `SELECT * FROM salary_component_definitions ORDER BY sort_order ASC`,
      },
      this.c
    );

    // Batch-load active formula versions so company-scoped views never N+1 query
    const versionRows = await queryAll<any>(
      {
        sql: `SELECT * FROM salary_component_formula_versions
              ORDER BY version DESC, created_at DESC`,
      },
      this.c
    ).catch(() => [] as any[]);

    const targetScope = clientId && clientId !== 'all' ? clientId : 'all';
    const companyVersionByCode = new Map<string, any>();
    const globalVersionByCode = new Map<string, any>();
    for (const v of versionRows) {
      if (v.is_active === 0) continue;
      if (v.client_scope === targetScope && targetScope !== 'all' && !companyVersionByCode.has(v.component_code)) {
        companyVersionByCode.set(v.component_code, v);
      } else if ((v.client_scope === 'all' || !v.client_scope) && !globalVersionByCode.has(v.component_code)) {
        globalVersionByCode.set(v.component_code, v);
      }
    }

    const mapped = rows.map((r) => {
      const companyVer = targetScope !== 'all' ? companyVersionByCode.get(r.code) : undefined;
      const globalVer = globalVersionByCode.get(r.code);
      const effectiveVer = companyVer || globalVer;

      const resolvedFormulaText = effectiveVer?.formula_text ?? r.formula_text ?? undefined;
      const resolvedFormulaDefJson = effectiveVer?.formula_definition_json ?? r.formula_definition_json ?? undefined;

      let formulaDef: any = undefined;
      if (resolvedFormulaDefJson) {
        try {
          formulaDef = JSON.parse(resolvedFormulaDefJson);
        } catch {}
      }

      const policyStatus: 'global_default' | 'company_custom' | 'inactive' =
        r.is_active === 0
          ? 'inactive'
          : companyVer
          ? 'company_custom'
          : 'global_default';

      return {
        id: r.id,
        code: r.code,
        name: r.name,
        category: r.category,
        inputMethod: r.input_method,
        isOverridable: r.is_overridable === 1,
        description: r.description || undefined,
        formulaText: resolvedFormulaText,
        formulaDefinitionJson: resolvedFormulaDefJson,
        formulaDefinition: formulaDef,
        clientScope: companyVer ? companyVer.client_scope : (globalVer?.client_scope || r.client_scope || 'all'),
        effectiveFrom: effectiveVer?.effective_from || r.effective_from || undefined,
        effectiveTo: effectiveVer?.effective_to || r.effective_to || undefined,
        formulaVersion: effectiveVer?.version || r.formula_version || 1,
        sortOrder: r.sort_order,
        isActive: r.is_active === 1,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        policyStatus,
        ruleMode: effectiveVer?.rule_mode || 'advanced',
        visualRulesJson: effectiveVer?.visual_rules_json || null,
      };
    });

    // Ensure Conveyance is always available in Formula Studio without requiring a DB migration
    if (!mapped.some((m) => m.code === 'conveyance')) {
      const companyVer = targetScope !== 'all' ? companyVersionByCode.get('conveyance') : undefined;
      const globalVer = globalVersionByCode.get('conveyance');
      const effectiveVer = companyVer || globalVer;
      const defaultConvExpr = 'ROUND((actual_conveyance / 30) * payable_days, 0)';
      let convDef: any = undefined;
      if (effectiveVer?.formula_definition_json) {
        try {
          convDef = JSON.parse(effectiveVer.formula_definition_json);
        } catch {}
      }
      mapped.splice(
        Math.min(5, mapped.length),
        0,
        {
          id: 'cmp_conveyance_virtual',
          code: 'conveyance',
          name: 'Earned Conveyance Allowance',
          category: 'earning',
          inputMethod: 'formula',
          isOverridable: true,
          description: 'Conveyance allowance pro-rated on 30 days',
          formulaText: effectiveVer?.formula_text ?? defaultConvExpr,
          formulaDefinitionJson: effectiveVer?.formula_definition_json,
          formulaDefinition: convDef,
          clientScope: companyVer ? companyVer.client_scope : (globalVer?.client_scope || 'all'),
          effectiveFrom: effectiveVer?.effective_from || '2026-01-01',
          effectiveTo: effectiveVer?.effective_to || undefined,
          formulaVersion: effectiveVer?.version || 1,
          sortOrder: 55,
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          policyStatus: companyVer ? 'company_custom' : 'global_default',
          ruleMode: effectiveVer?.rule_mode || 'visual',
          visualRulesJson: effectiveVer?.visual_rules_json || null,
        }
      );
    }

    return mapped;
  }

  /**
   * Update component definition (input method, overridability, description, and formula configuration)
   */
  async updateComponentDefinition(
    code: string,
    data: {
      inputMethod?: ComponentInputMethod;
      isOverridable?: boolean;
      description?: string;
      formulaText?: string;
      formulaDefinitionJson?: string;
      clientScope?: string;
      effectiveFrom?: string;
      effectiveTo?: string;
      ruleMode?: string;
      visualRulesJson?: string | null;
      changeReason?: string;
      updatedBy?: string;
      saveMode?: 'draft' | 'activate';
      isActive?: boolean;
    }
  ): Promise<{ version?: number }> {
    const now = new Date().toISOString();
    const targetScope = data.clientScope || 'all';
    const isGlobalUpdate = targetScope === 'all';
    const isDraft = data.saveMode === 'draft';
    const versionActiveFlag = isDraft ? 0 : (data.isActive === false ? 0 : 1);

    // CRITICAL: Never overwrite the global salary_component_definitions row when saving a company-specific override or a Draft
    if (isGlobalUpdate && !isDraft) {
      const sets: string[] = ['updated_at = ?'];
      const args: any[] = [now];

      if (data.inputMethod !== undefined) {
        sets.push('input_method = ?');
        args.push(data.inputMethod);
      }

      if (data.isOverridable !== undefined) {
        sets.push('is_overridable = ?');
        args.push(data.isOverridable ? 1 : 0);
      }

      if (data.description !== undefined) {
        sets.push('description = ?');
        args.push(data.description);
      }

      if (data.formulaText !== undefined) {
        sets.push('formula_text = ?');
        args.push(data.formulaText);
      }

      if (data.formulaDefinitionJson !== undefined) {
        sets.push('formula_definition_json = ?');
        args.push(data.formulaDefinitionJson);
      }

      if (data.clientScope !== undefined && data.clientScope === 'all') {
        sets.push('client_scope = ?');
        args.push(data.clientScope);
      }

      if (data.effectiveFrom !== undefined) {
        sets.push('effective_from = ?');
        args.push(data.effectiveFrom);
      }

      if (data.effectiveTo !== undefined) {
        sets.push('effective_to = ?');
        args.push(data.effectiveTo);
      }

      args.push(code);

      await execute(
        {
          sql: `UPDATE salary_component_definitions SET ${sets.join(', ')} WHERE code = ?`,
          args,
        },
        this.c
      );
    }

    // If formula was configured or changed, maintain formula version history
    if (data.formulaText !== undefined || data.formulaDefinitionJson !== undefined) {
      try {
        if (code === 'conveyance') {
          await execute(
            {
              sql: `INSERT OR IGNORE INTO salary_component_definitions (
                id, code, name, category, input_method, is_overridable, description, sort_order, is_active, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
              args: [
                'cmp_def_conveyance',
                'conveyance',
                'Earned Conveyance Allowance',
                'earning',
                'formula',
                1,
                'Conveyance allowance pro-rated on 30 days',
                55,
                now,
                now,
              ],
            },
            this.c
          );
        }

        const vRow = await queryOne<{ max_v: number }>(
          {
            sql: `SELECT COALESCE(MAX(version), 0) as max_v FROM salary_component_formula_versions WHERE component_code = ?`,
            args: [code],
          },
          this.c
        );
        const nextVersion = (vRow?.max_v || 0) + 1;
        const vId = `fver_${code}_v${nextVersion}_${Date.now()}`;

        if (isGlobalUpdate && !isDraft) {
          await execute(
            {
              sql: `UPDATE salary_component_definitions SET formula_version = ? WHERE code = ?`,
              args: [nextVersion, code],
            },
            this.c
          );
        }

        let fName = `${code} formula`;
        if (data.formulaDefinitionJson) {
          try {
            const parsed = JSON.parse(data.formulaDefinitionJson);
            if (parsed.formulaName) fName = parsed.formulaName;
          } catch {}
        }

        await execute(
          {
            sql: `INSERT INTO salary_component_formula_versions (
              id, component_code, version, formula_name, formula_text,
              formula_definition_json, client_scope, effective_from, effective_to,
              is_active, rule_mode, visual_rules_json,
              change_reason, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              vId,
              code,
              nextVersion,
              fName,
              data.formulaText || '',
              data.formulaDefinitionJson || '{}',
              targetScope,
              data.effectiveFrom || '2026-01-01',
              data.effectiveTo || null,
              versionActiveFlag,
              data.ruleMode || 'advanced',
              data.visualRulesJson || null,
              isDraft
                ? data.changeReason || 'Saved as Draft via Visual Formula Builder'
                : data.changeReason || 'Formula updated via Tab C Formula Builder',
              data.updatedBy || 'admin',
              now,
            ],
          },
          this.c
        );

        // Audit log entry
        await execute(
          {
            sql: `INSERT INTO audit_logs (
              id, user_id, user_email, action, module, record_id, client_id,
              previous_value_json, new_value_json, reason, ip_address, timestamp
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              data.updatedBy || 'admin',
              data.updatedBy || 'admin',
              'UPDATE_COMPONENT_FORMULA',
              'salary_components',
              code,
              isGlobalUpdate ? null : targetScope,
              null,
              JSON.stringify({
                code,
                clientScope: targetScope,
                effectiveFrom: data.effectiveFrom || '2026-01-01',
                effectiveTo: data.effectiveTo || null,
                formulaText: data.formulaText,
                inputMethod: data.inputMethod,
                ruleMode: data.ruleMode || 'advanced',
                version: nextVersion,
              }),
              data.changeReason || 'Formula configuration updated',
              '127.0.0.1',
              now,
            ],
          },
          this.c
        ).catch(() => {});

        return { version: nextVersion };
      } catch (e) {
        console.warn('Failed to record formula version history:', e);
      }
    }
    return {};
  }

  /**
   * Rollback a component formula to a historical version by creating a new sequential version
   */
  async rollbackComponentFormulaVersion(params: {
    code: string;
    targetVersionId: string;
    clientScope?: string;
    changeReason: string;
    updatedBy: string;
  }): Promise<{ newVersion: number }> {
    const target = await queryOne<any>(
      {
        sql: `SELECT * FROM salary_component_formula_versions WHERE id = ? AND component_code = ?`,
        args: [params.targetVersionId, params.code],
      },
      this.c
    );
    if (!target) {
      throw new Error('Target formula version not found');
    }
    const scope = params.clientScope || target.client_scope || 'all';
    const res = await this.updateComponentDefinition(params.code, {
      formulaText: target.formula_text,
      formulaDefinitionJson: target.formula_definition_json,
      clientScope: scope,
      effectiveFrom: target.effective_from || '2026-01-01',
      effectiveTo: target.effective_to || undefined,
      ruleMode: target.rule_mode || 'advanced',
      visualRulesJson: target.visual_rules_json || null,
      changeReason: params.changeReason || `Rollback to v${target.version}`,
      updatedBy: params.updatedBy,
    });
    return { newVersion: res.version || 1 };
  }

  async activateFormulaVersion(params: {
    code: string;
    targetVersionId: string;
    updatedBy: string;
  }): Promise<{ version: number }> {
    const target = await queryOne<any>(
      {
        sql: `SELECT * FROM salary_component_formula_versions WHERE id = ? AND component_code = ?`,
        args: [params.targetVersionId, params.code],
      },
      this.c
    );
    if (!target) {
      throw new Error('Draft formula version not found');
    }
    await execute(
      {
        sql: `UPDATE salary_component_formula_versions SET is_active = 1 WHERE id = ?`,
        args: [params.targetVersionId],
      },
      this.c
    );
    if (target.client_scope === 'all') {
      await execute(
        {
          sql: `UPDATE salary_component_definitions SET formula_text = ?, formula_definition_json = ?, formula_version = ?, updated_at = ? WHERE code = ?`,
          args: [target.formula_text, target.formula_definition_json, target.version, new Date().toISOString(), params.code],
        },
        this.c
      );
    }
    return { version: target.version };
  }

  /**
   * Reset a company override back to Global Default by deactivating active company-scoped versions
   */
  async deactivateCompanyFormulaOverride(params: {
    code: string;
    clientScope: string;
    changeReason: string;
    updatedBy: string;
  }): Promise<void> {
    if (!params.clientScope || params.clientScope === 'all') {
      throw new Error('Cannot deactivate global default scope');
    }
    const now = new Date().toISOString();
    await execute(
      {
        sql: `UPDATE salary_component_formula_versions
              SET is_active = 0
              WHERE component_code = ? AND client_scope = ?`,
        args: [params.code, params.clientScope],
      },
      this.c
    );
    await execute(
      {
        sql: `INSERT INTO audit_logs (
          id, user_id, user_email, action, module, record_id, client_id,
          previous_value_json, new_value_json, reason, ip_address, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          params.updatedBy,
          params.updatedBy,
          'RESET_COMPONENT_FORMULA_TO_GLOBAL',
          'salary_components',
          params.code,
          params.clientScope,
          null,
          JSON.stringify({ code: params.code, clientScope: params.clientScope, isActive: 0 }),
          params.changeReason || 'Reset company formula override to Global Default',
          '127.0.0.1',
          now,
        ],
      },
      this.c
    ).catch(() => {});
  }

  /**
   * List formula version history for a component
   */
  async listComponentFormulaVersions(code: string, clientScope?: string): Promise<Array<{
    id: string;
    componentCode: string;
    version: number;
    formulaName: string;
    formulaText: string;
    formulaDefinitionJson: string;
    clientScope: string;
    effectiveFrom: string | null;
    effectiveTo: string | null;
    isActive: boolean;
    ruleMode: string;
    visualRulesJson: string | null;
    changeReason: string | null;
    createdBy: string;
    createdAt: string;
  }>> {
    const scopeFilter = clientScope ? `AND (client_scope = ? OR client_scope = 'all')` : '';
    const args = clientScope ? [code, clientScope] : [code];
    const rows = await queryAll<any>(
      {
        sql: `SELECT id, component_code as componentCode, version, formula_name as formulaName,
                     formula_text as formulaText, formula_definition_json as formulaDefinitionJson,
                     COALESCE(client_scope, 'all') as clientScope,
                     effective_from as effectiveFrom, effective_to as effectiveTo,
                     COALESCE(is_active, 1) as isActive,
                     COALESCE(rule_mode, 'advanced') as ruleMode,
                     visual_rules_json as visualRulesJson,
                     change_reason as changeReason, created_by as createdBy, created_at as createdAt
              FROM salary_component_formula_versions
              WHERE component_code = ? ${scopeFilter}
              ORDER BY version DESC, created_at DESC`,
        args,
      },
      this.c
    );
    return rows.map((r) => ({
      ...r,
      isActive: r.isActive === 1 || r.isActive === true,
    }));
  }

  /**
   * Compute Phase 4 Salary KPIs
   */
  async getKPIs(
    clientId?: string | null,
    allowedClientIds?: string[]
  ): Promise<{
    totalConfigured: number;
    totalActiveEmployees: number;
    totalMonthlyGrossPaise: number;
    averageMonthlyGrossPaise: number;
    revisionsThisMonth: number;
    overridesCount: number;
  }> {
    let clientCondition = '';
    let clientArgs: any[] = [];
    if (clientId && clientId !== 'all') {
      clientCondition = 'AND e.current_client_id = ?';
      clientArgs = [clientId];
    } else if (allowedClientIds !== undefined) {
      if (allowedClientIds.length === 0) {
        clientCondition = 'AND 1 = 0';
      } else {
        const placeholders = allowedClientIds.map(() => '?').join(', ');
        clientCondition = `AND e.current_client_id IN (${placeholders})`;
        clientArgs = [...allowedClientIds];
      }
    }

    const currentMonth = new Date().toISOString().slice(0, 7);
    const [empRes, structRes, revRes, ovRes] = await Promise.all([
      queryOne<{ total: number }>(
        {
          sql: `SELECT COUNT(*) as total FROM employees e WHERE e.status = 'active' ${clientCondition}`,
          args: clientArgs,
        },
        this.c
      ),
      queryOne<{ total: number; sum_gross: number }>(
        {
          sql: `SELECT COUNT(*) as total, COALESCE(SUM(s.total_actual_earnings_paise), 0) as sum_gross
                FROM salary_structures s
                JOIN employees e ON s.employee_id = e.id
                WHERE s.is_active = 1 ${clientCondition}`,
          args: clientArgs,
        },
        this.c
      ),
      queryOne<{ count: number }>(
        {
          sql: `SELECT COUNT(*) as count 
                FROM salary_revisions r
                JOIN employees e ON r.employee_id = e.id
                WHERE r.created_at LIKE ? ${clientCondition}`,
          args: [`${currentMonth}%`, ...clientArgs],
        },
        this.c
      ),
      queryOne<{ count: number }>(
        {
          sql: `SELECT COUNT(*) as count 
                FROM monthly_salary_inputs m
                JOIN employees e ON m.employee_id = e.id
                WHERE m.month = ? ${clientCondition}`,
          args: [currentMonth, ...clientArgs],
        },
        this.c
      ),
    ]);

    const totalConfigured = structRes?.total || 0;
    const totalActiveEmployees = empRes?.total || 0;
    const totalMonthlyGrossPaise = structRes?.sum_gross || 0;
    const averageMonthlyGrossPaise = totalConfigured > 0 ? Math.round(totalMonthlyGrossPaise / totalConfigured) : 0;

    return {
      totalConfigured,
      totalActiveEmployees,
      totalMonthlyGrossPaise,
      averageMonthlyGrossPaise,
      revisionsThisMonth: revRes?.count || 0,
      overridesCount: ovRes?.count || 0,
    };
  }

  /**
   * Recalculates Rate Per Day and/or Incentive Rate Per Hour for all active salary structures
   * using the latest configured component formulas.
   */
  async recalculateSalaryStructureReferenceRates(options?: {
    componentCode?: string;
    formulaText?: string;
  }): Promise<{ updatedCount: number }> {
    const compDefs = await this.listComponentDefinitions();
    const rateDef = compDefs.find((c) => c.code === 'rate_per_day');
    const incDef = compDefs.find((c) => c.code === 'incentive_rate_per_hour');

    const rateFormula =
      options?.componentCode === 'rate_per_day'
        ? options.formulaText || rateDef?.formulaText
        : rateDef?.formulaText;
    const incFormula =
      options?.componentCode === 'incentive_rate_per_hour'
        ? options.formulaText || incDef?.formulaText
        : incDef?.formulaText;

    const rows = await queryAll<any>(
      {
        sql: `SELECT id, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise, rate_per_day_paise, incentive_rate_per_hour_paise
              FROM salary_structures WHERE is_active = 1`,
        args: [],
      },
      this.c
    );

    let updatedCount = 0;
    const now = new Date().toISOString();

    for (const row of rows) {
      const actualBasic = (row.basic_paise || 0) / 100;
      const actualDa = (row.da_paise || 0) / 100;
      const actualHra = (row.hra_paise || 0) / 100;
      const actualOther = (row.other_allowance_paise || 0) / 100;
      const actualEl = (row.el_wages_paise || 0) / 100;
      const totalActual = (row.total_actual_earnings_paise || 0) / 100;
      const basicPlusDa = actualBasic + actualDa;

      const calculated = calculateReferenceRates({
        actualBasic,
        actualDa,
        basicPlusDa,
        actualHra,
        actualOtherAllowance: actualOther,
        actualElWages: actualEl,
        totalActual,
        scheduledWorkingDays: 26,
        ratePerDayFormula: rateFormula,
        incentiveRateFormula: incFormula,
      });

      const newRatePaise = Math.round(calculated.ratePerDay * 100);
      const newIncPaise = Math.round(calculated.incentiveRatePerHour * 100);

      await execute(
        {
          sql: `UPDATE salary_structures
                SET rate_per_day_paise = ?, incentive_rate_per_hour_paise = ?, updated_at = ?
                WHERE id = ?`,
          args: [newRatePaise, newIncPaise, now, row.id],
        },
        this.c
      );
      updatedCount++;
    }

    return { updatedCount };
  }
}
