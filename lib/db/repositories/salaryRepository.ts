import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient, batch } from '../sqlite';
import type { SalaryType, SalaryStructureStatus } from '@/lib/types/domain';

export interface SalaryStructureRow {
  id: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  client_id: string | null;
  client_name?: string | null;
  salary_type: SalaryType;
  base_rate_paise: number;
  gross_salary_paise: number;
  total_deductions_paise: number;
  net_salary_paise: number;
  employer_cost_paise: number;
  effective_from: string;
  effective_to: string | null;
  status: SalaryStructureStatus;
  version: number;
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

export class SalaryRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async findById(id: string): Promise<SalaryStructureRow | null> {
    const structure = await queryOne<SalaryStructureRow>(
      {
        sql: `SELECT s.*, e.name as employee_name, e.employee_code, c.name as client_name
              FROM salary_structures s
              JOIN employees e ON s.employee_id = e.id
              LEFT JOIN client_companies c ON s.client_id = c.id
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

    return { ...structure, components };
  }

  async findEffectiveForEmployee(employeeId: string, date: string): Promise<SalaryStructureRow | null> {
    const normalizedDate = date.length === 7 ? `${date}-01` : date;

    const structure = await queryOne<SalaryStructureRow>(
      {
        sql: `SELECT s.*, e.name as employee_name, e.employee_code, c.name as client_name
              FROM salary_structures s
              JOIN employees e ON s.employee_id = e.id
              LEFT JOIN client_companies c ON s.client_id = c.id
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

    return { ...structure, components };
  }

  async createStructure(data: {
    employeeId: string;
    clientId?: string | null;
    salaryType: SalaryType;
    baseRatePaise: number;
    grossSalaryPaise: number;
    totalDeductionsPaise: number;
    netSalaryPaise: number;
    employerCostPaise: number;
    effectiveFrom: string;
    effectiveTo?: string | null;
    status?: SalaryStructureStatus;
    approvedBy?: string | null;
    components: Array<{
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
    const id = `sal_${data.employeeId}_v${Date.now()}`;

    // Get previous active structure to supersede it and increment version
    const prev = await this.findEffectiveForEmployee(data.employeeId, data.effectiveFrom);
    const version = prev ? prev.version + 1 : 1;

    if (prev && (data.status === 'active' || !data.status)) {
      await execute(
        {
          sql: `UPDATE salary_structures 
                SET status = 'superseded', effective_to = ?, updated_at = ? 
                WHERE id = ?`,
          args: [data.effectiveFrom, now, prev.id],
        },
        this.c
      );
    }

    await execute(
      {
        sql: `INSERT INTO salary_structures (
          id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
          total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from,
          effective_to, status, version, approved_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          data.employeeId,
          data.clientId || null,
          data.salaryType,
          data.baseRatePaise,
          data.grossSalaryPaise,
          data.totalDeductionsPaise,
          data.netSalaryPaise,
          data.employerCostPaise,
          data.effectiveFrom,
          data.effectiveTo || null,
          data.status || 'active',
          version,
          data.approvedBy || null,
          now,
          now,
        ],
      },
      this.c
    );

    // Insert normalized components
    for (let idx = 0; idx < data.components.length; idx++) {
      const c = data.components[idx];
      await execute(
        {
          sql: `INSERT INTO salary_structure_components (
            id, structure_id, code, name, category, calc_type, amount_paise,
            percentage, base_component_code, formula_expression,
            is_attendance_dependent, is_statutory, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            `cmp_${id}_${c.code}`,
            id,
            c.code,
            c.name,
            c.category,
            c.calcType,
            c.amountPaise || 0,
            c.percentage || 0.0,
            c.baseComponentCode || null,
            c.formulaExpression || null,
            c.isAttendanceDependent === false ? 0 : 1,
            c.isStatutory ? 1 : 0,
            c.sortOrder !== undefined ? c.sortOrder : idx,
          ],
        },
        this.c
      );
    }

    const created = await this.findById(id);
    if (!created) throw new Error('Failed to create salary structure');
    return created;
  }
}
