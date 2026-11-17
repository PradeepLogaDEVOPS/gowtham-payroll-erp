import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';

export interface EmployeeSalaryPaymentRow {
  id: string;
  payroll_run_id: string;
  payroll_period?: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  bank_name?: string | null;
  bank_account_no?: string | null;
  ifsc_code?: string | null;
  net_salary_paise: number;
  amount_paid_paise: number;
  pending_amount_paise: number;
  payment_status: 'pending' | 'processing' | 'partial' | 'paid' | 'failed';
  payment_method: 'bank_transfer' | 'cheque' | 'cash' | 'neft_rtgs' | null;
  transaction_reference: string | null;
  payment_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export class PaymentRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async listPaymentsForRun(runId: string): Promise<EmployeeSalaryPaymentRow[]> {
    return queryAll<EmployeeSalaryPaymentRow>(
      {
        sql: `SELECT p.*, e.name as employee_name, e.employee_code,
                     e.bank_name, e.bank_account_no, e.ifsc_code
              FROM employee_salary_payments p
              JOIN employees e ON p.employee_id = e.id
              WHERE p.payroll_run_id = ?
              ORDER BY e.name ASC`,
        args: [runId],
      },
      this.c
    );
  }

  async recordDisbursement(data: {
    runId: string;
    employeeId: string;
    amountPaidPaise: number;
    paymentMethod: 'bank_transfer' | 'cheque' | 'cash' | 'neft_rtgs';
    transactionReference: string;
    paymentDate: string;
    notes?: string | null;
  }): Promise<EmployeeSalaryPaymentRow> {
    const now = new Date().toISOString();

    const payment = await queryOne<EmployeeSalaryPaymentRow>(
      {
        sql: 'SELECT * FROM employee_salary_payments WHERE payroll_run_id = ? AND employee_id = ?',
        args: [data.runId, data.employeeId],
      },
      this.c
    );

    if (!payment) throw new Error('Payment record not found for this employee and payroll run');

    const newAmountPaid = payment.amount_paid_paise + data.amountPaidPaise;
    const newPending = Math.max(0, payment.net_salary_paise - newAmountPaid);
    const newStatus = newPending === 0 ? 'paid' : 'partial';

    await execute(
      {
        sql: `UPDATE employee_salary_payments SET
                amount_paid_paise = ?,
                pending_amount_paise = ?,
                payment_status = ?,
                payment_method = ?,
                transaction_reference = ?,
                payment_date = ?,
                notes = ?,
                updated_at = ?
              WHERE payroll_run_id = ? AND employee_id = ?`,
        args: [
          newAmountPaid,
          newPending,
          newStatus,
          data.paymentMethod,
          data.transactionReference.trim(),
          data.paymentDate,
          data.notes || null,
          now,
          data.runId,
          data.employeeId,
        ],
      },
      this.c
    );

    const updated = await queryOne<EmployeeSalaryPaymentRow>(
      {
        sql: `SELECT p.*, e.name as employee_name, e.employee_code
              FROM employee_salary_payments p
              JOIN employees e ON p.employee_id = e.id
              WHERE p.payroll_run_id = ? AND p.employee_id = ?`,
        args: [data.runId, data.employeeId],
      },
      this.c
    );

    if (!updated) throw new Error('Failed to update disbursement record');
    return updated;
  }
}
