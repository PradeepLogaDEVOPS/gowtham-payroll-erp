import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';
import type { PayrollRunStatus } from '@/lib/types/domain';
import { ConflictError } from '@/lib/auth/serverAuth';

export interface PayrollRunRow {
  id: string;
  payroll_period: string; // YYYY-MM
  client_id: string;
  client_name?: string;
  status: PayrollRunStatus;
  total_gross_paise: number;
  total_earned_gross_paise: number;
  total_deductions_paise: number;
  total_net_payable_paise: number;
  total_employer_cost_paise: number;
  employee_count: number;
  finalized_by: string | null;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayrollEmployeeDetailRow {
  id: string;
  payroll_run_id: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  structure_id: string;
  fixed_gross_paise: number;
  earned_gross_paise: number;
  total_deductions_paise: number;
  net_payable_paise: number;
  employer_cost_paise: number;
  present_days: number;
  absent_days: number;
  half_days: number;
  paid_leaves: number;
  weekly_offs: number;
  holidays: number;
  payable_days: number;
  ot_hours: number;
  snapshot_json: string;
  created_at: string;
}

export class PayrollRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async findRunById(id: string): Promise<PayrollRunRow | null> {
    return queryOne<PayrollRunRow>(
      {
        sql: `SELECT p.*, c.name as client_name
              FROM payroll_runs p
              JOIN client_companies c ON p.client_id = c.id
              WHERE p.id = ?`,
        args: [id],
      },
      this.c
    );
  }

  async findRunByPeriodAndClient(period: string, clientId: string): Promise<PayrollRunRow | null> {
    return queryOne<PayrollRunRow>(
      {
        sql: `SELECT p.*, c.name as client_name
              FROM payroll_runs p
              JOIN client_companies c ON p.client_id = c.id
              WHERE p.payroll_period = ? AND p.client_id = ?`,
        args: [period, clientId],
      },
      this.c
    );
  }

  async listRuns(options?: { clientId?: string; status?: string }): Promise<PayrollRunRow[]> {
    let sql = `SELECT p.*, c.name as client_name
               FROM payroll_runs p
               JOIN client_companies c ON p.client_id = c.id
               WHERE 1=1`;
    const args: any[] = [];

    if (options?.clientId && options.clientId !== 'all') {
      sql += ' AND p.client_id = ?';
      args.push(options.clientId);
    }

    if (options?.status) {
      sql += ' AND p.status = ?';
      args.push(options.status);
    }

    sql += ' ORDER BY p.payroll_period DESC, p.created_at DESC';
    return queryAll<PayrollRunRow>({ sql, args }, this.c);
  }

  async getEmployeeDetails(runId: string): Promise<PayrollEmployeeDetailRow[]> {
    return queryAll<PayrollEmployeeDetailRow>(
      {
        sql: `SELECT d.*, e.name as employee_name, e.employee_code
              FROM payroll_employee_details d
              JOIN employees e ON d.employee_id = e.id
              WHERE d.payroll_run_id = ?
              ORDER BY e.name ASC`,
        args: [runId],
      },
      this.c
    );
  }

  /**
   * Read-only historical salary lookup for a single employee across finalized/locked/paid payroll runs.
   * Never returns draft or non-finalized runs.
   */
  async getEmployeeSalaryHistory(params: {
    clientId?: string;
    employeeId: string;
  }): Promise<
    Array<
      PayrollEmployeeDetailRow & {
        period: string;
        run_status: string;
        run_client_id: string | null;
        client_name: string | null;
        finalized_at: string | null;
      }
    >
  > {
    const conditions: string[] = [
      'd.employee_id = ?',
      "pr.status IN ('finalized', 'locked', 'paid')",
    ];
    const args: any[] = [params.employeeId];
    if (params.clientId && params.clientId !== 'all') {
      conditions.push('pr.client_id = ?');
      args.push(params.clientId);
    }
    return queryAll(
      {
        sql: `SELECT d.*, e.name as employee_name, e.employee_code,
                     pr.payroll_period as period, pr.status as run_status,
                     pr.client_id as run_client_id, c.name as client_name,
                     pr.finalized_at
              FROM payroll_employee_details d
              JOIN payroll_runs pr ON d.payroll_run_id = pr.id
              JOIN employees e ON d.employee_id = e.id
              LEFT JOIN client_companies c ON pr.client_id = c.id
              WHERE ${conditions.join(' AND ')}
              ORDER BY pr.payroll_period DESC, pr.created_at DESC`,
        args,
      },
      this.c
    );
  }

  async createOrUpdateRun(run: {
    id: string;
    payrollPeriod: string;
    clientId: string;
    status: PayrollRunStatus;
    totalGrossPaise: number;
    totalEarnedGrossPaise: number;
    totalDeductionsPaise: number;
    totalNetPayablePaise: number;
    totalEmployerCostPaise: number;
    employeeCount: number;
    finalizedBy?: string | null;
    finalizedAt?: string | null;
    details: Array<{
      employeeId: string;
      structureId: string;
      fixedGrossPaise: number;
      earnedGrossPaise: number;
      totalDeductionsPaise: number;
      netPayablePaise: number;
      employerCostPaise: number;
      presentDays: number;
      absentDays: number;
      halfDays: number;
      paidLeaves: number;
      weeklyOffs: number;
      holidays: number;
      payableDays: number;
      otHours: number;
      snapshot: any;
    }>;
  }): Promise<PayrollRunRow> {
    const now = new Date().toISOString();

    // Check if finalized/locked
    const existing = await this.findRunById(run.id);
    if (existing && (existing.status === 'finalized' || existing.status === 'locked')) {
      throw new ConflictError(`Cannot modify finalized or locked payroll run ${run.id}`);
    }

    // Prepare single atomic write-transaction statements
    const statements: Array<{ sql: string; args: any[] }> = [
      {
        sql: `INSERT INTO payroll_runs (
          id, payroll_period, client_id, status, total_gross_paise, total_earned_gross_paise,
          total_deductions_paise, total_net_payable_paise, total_employer_cost_paise,
          employee_count, finalized_by, finalized_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(payroll_period, client_id) DO UPDATE SET
          status = excluded.status,
          total_gross_paise = excluded.total_gross_paise,
          total_earned_gross_paise = excluded.total_earned_gross_paise,
          total_deductions_paise = excluded.total_deductions_paise,
          total_net_payable_paise = excluded.total_net_payable_paise,
          total_employer_cost_paise = excluded.total_employer_cost_paise,
          employee_count = excluded.employee_count,
          finalized_by = excluded.finalized_by,
          finalized_at = excluded.finalized_at,
          updated_at = excluded.updated_at`,
        args: [
          run.id,
          run.payrollPeriod,
          run.clientId,
          run.status,
          run.totalGrossPaise,
          run.totalEarnedGrossPaise,
          run.totalDeductionsPaise,
          run.totalNetPayablePaise,
          run.totalEmployerCostPaise,
          run.employeeCount,
          run.finalizedBy || null,
          run.finalizedAt || null,
          now,
          now,
        ],
      },
      {
        sql: 'DELETE FROM payroll_employee_details WHERE payroll_run_id = ?',
        args: [run.id],
      },
    ];

    for (const d of run.details) {
      const detailId = `prd_${run.id}_${d.employeeId}`;
      statements.push({
        sql: `INSERT INTO payroll_employee_details (
          id, payroll_run_id, employee_id, structure_id, fixed_gross_paise, earned_gross_paise,
          total_deductions_paise, net_payable_paise, employer_cost_paise,
          present_days, absent_days, half_days, paid_leaves, weekly_offs, holidays,
          payable_days, ot_hours, snapshot_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          detailId,
          run.id,
          d.employeeId,
          d.structureId,
          d.fixedGrossPaise,
          d.earnedGrossPaise,
          d.totalDeductionsPaise,
          d.netPayablePaise,
          d.employerCostPaise,
          d.presentDays,
          d.absentDays,
          d.halfDays,
          d.paidLeaves,
          d.weeklyOffs,
          d.holidays,
          d.payableDays,
          d.otHours,
          JSON.stringify(d.snapshot),
          now,
        ],
      });

      // Auto-create/upsert salary payment tracking record
      statements.push({
        sql: `INSERT INTO employee_salary_payments (
          id, payroll_run_id, employee_id, net_salary_paise, amount_paid_paise,
          pending_amount_paise, payment_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 0, ?, 'pending', ?, ?)
        ON CONFLICT(payroll_run_id, employee_id) DO UPDATE SET
          net_salary_paise = excluded.net_salary_paise,
          pending_amount_paise = excluded.net_salary_paise - employee_salary_payments.amount_paid_paise,
          updated_at = excluded.updated_at`,
        args: [
          `pay_${run.id}_${d.employeeId}`,
          run.id,
          d.employeeId,
          d.netPayablePaise,
          d.netPayablePaise,
          now,
          now,
        ],
      });
    }

    // Execute all statements in a single atomic LibSQL write transaction
    await this.c.batch(statements, 'write');

    const created = await this.findRunById(run.id);
    if (!created) throw new Error('Failed to create/update payroll run');
    return created;
  }

  async deleteRun(id: string): Promise<boolean> {
    await this.c.batch(
      [
        { sql: 'DELETE FROM employee_salary_payments WHERE payroll_run_id = ?', args: [id] },
        { sql: 'DELETE FROM payroll_employee_details WHERE payroll_run_id = ?', args: [id] },
        { sql: 'DELETE FROM payroll_runs WHERE id = ?', args: [id] },
      ],
      'write'
    );
    return true;
  }
}
