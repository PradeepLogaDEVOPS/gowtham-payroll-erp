import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';

export interface ClientContractRow {
  id: string;
  client_id: string;
  client_name?: string;
  contract_number: string;
  billing_model: 'fixed_monthly' | 'per_employee' | 'per_day' | 'per_hour' | 'cost_plus_service_charge' | 'custom';
  service_charge_percent: number;
  fixed_monthly_amount_paise: number;
  ot_billing_rate_multiplier: number;
  start_date: string;
  end_date: string | null;
  status: 'active' | 'expired' | 'terminated';
  created_at: string;
  updated_at: string;
}

export interface ClientInvoiceRow {
  id: string;
  invoice_number: string;
  client_id: string;
  client_name?: string;
  contract_id: string;
  billing_period: string;
  invoice_date: string;
  due_date: string;
  subtotal_paise: number;
  cgst_rate: number;
  cgst_amount_paise: number;
  sgst_rate: number;
  sgst_amount_paise: number;
  igst_rate: number;
  igst_amount_paise: number;
  total_amount_paise: number;
  paid_amount_paise: number;
  outstanding_balance_paise: number;
  status: 'draft' | 'sent' | 'partially_paid' | 'paid' | 'overdue' | 'cancelled';
  created_at: string;
  updated_at: string;
  items?: ClientInvoiceItemRow[];
}

export interface ClientInvoiceItemRow {
  id: string;
  invoice_id: string;
  description: string;
  headcount: number;
  quantity: number;
  unit_rate_paise: number;
  amount_paise: number;
}

export interface ClientReceiptRow {
  id: string;
  invoice_id: string;
  invoice_number?: string;
  client_id: string;
  receipt_number: string;
  amount_paise: number;
  payment_date: string;
  payment_mode: 'bank_transfer' | 'cheque' | 'neft_rtgs' | 'upi';
  reference_number: string;
  notes: string | null;
  received_by: string;
  created_at: string;
}

export class ContractBillingRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  // --- CONTRACTS ---
  async getContractsForClient(clientId: string): Promise<ClientContractRow[]> {
    return queryAll<ClientContractRow>(
      {
        sql: `SELECT k.*, c.name as client_name
              FROM client_contracts k
              JOIN client_companies c ON k.client_id = c.id
              WHERE k.client_id = ?
              ORDER BY k.start_date DESC`,
        args: [clientId],
      },
      this.c
    );
  }

  async createContract(data: {
    clientId: string;
    contractNumber: string;
    billingModel: ClientContractRow['billing_model'];
    serviceChargePercent?: number;
    fixedMonthlyAmountPaise?: number;
    otBillingRateMultiplier?: number;
    startDate: string;
    endDate?: string | null;
  }): Promise<ClientContractRow> {
    const id = `cnt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const now = new Date().toISOString();

    await execute(
      {
        sql: `INSERT INTO client_contracts (
          id, client_id, contract_number, billing_model, service_charge_percent,
          fixed_monthly_amount_paise, ot_billing_rate_multiplier, start_date, end_date,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        args: [
          id,
          data.clientId,
          data.contractNumber.trim(),
          data.billingModel,
          data.serviceChargePercent || 0.0,
          data.fixedMonthlyAmountPaise || 0,
          data.otBillingRateMultiplier || 1.0,
          data.startDate,
          data.endDate || null,
          now,
          now,
        ],
      },
      this.c
    );

    const created = await queryOne<ClientContractRow>(
      { sql: 'SELECT * FROM client_contracts WHERE id = ?', args: [id] },
      this.c
    );
    if (!created) throw new Error('Failed to create client contract');
    return created;
  }

  // --- INVOICES ---
  async generateNextInvoiceNumber(): Promise<string> {
    const year = new Date().getFullYear();
    const row = await queryOne<{ max_num: string }>(
      {
        sql: `SELECT invoice_number as max_num FROM client_invoices
              WHERE invoice_number LIKE ? ORDER BY invoice_number DESC LIMIT 1`,
        args: [`GE-INV-${year}-%`],
      },
      this.c
    );

    if (!row || !row.max_num) {
      return `GE-INV-${year}-0001`;
    }

    const match = row.max_num.match(/GE-INV-\d+-(\d+)/);
    const nextNum = match ? parseInt(match[1], 10) + 1 : 1;
    return `GE-INV-${year}-${String(nextNum).padStart(4, '0')}`;
  }

  async findInvoiceById(id: string): Promise<ClientInvoiceRow | null> {
    const invoice = await queryOne<ClientInvoiceRow>(
      {
        sql: `SELECT i.*, c.name as client_name
              FROM client_invoices i
              JOIN client_companies c ON i.client_id = c.id
              WHERE i.id = ?`,
        args: [id],
      },
      this.c
    );
    if (!invoice) return null;

    const items = await queryAll<ClientInvoiceItemRow>(
      { sql: 'SELECT * FROM client_invoice_items WHERE invoice_id = ?', args: [id] },
      this.c
    );

    return { ...invoice, items };
  }

  async listInvoices(options?: { clientId?: string; status?: string }): Promise<ClientInvoiceRow[]> {
    let sql = `SELECT i.*, c.name as client_name
               FROM client_invoices i
               JOIN client_companies c ON i.client_id = c.id
               WHERE 1=1`;
    const args: any[] = [];

    if (options?.clientId && options.clientId !== 'all') {
      sql += ' AND i.client_id = ?';
      args.push(options.clientId);
    }

    if (options?.status) {
      sql += ' AND i.status = ?';
      args.push(options.status);
    }

    sql += ' ORDER BY i.invoice_date DESC, i.created_at DESC';
    return queryAll<ClientInvoiceRow>({ sql, args }, this.c);
  }

  async createInvoice(data: {
    clientId: string;
    contractId: string;
    billingPeriod: string;
    invoiceDate: string;
    dueDate: string;
    cgstRate?: number;
    sgstRate?: number;
    igstRate?: number;
    items: Array<{
      description: string;
      headcount?: number;
      quantity: number;
      unitRatePaise: number;
    }>;
  }): Promise<ClientInvoiceRow> {
    const id = `inv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const invoiceNumber = await this.generateNextInvoiceNumber();
    const now = new Date().toISOString();

    let subtotalPaise = 0;
    const computedItems = data.items.map((it) => {
      const amountPaise = Math.round(it.quantity * it.unitRatePaise);
      subtotalPaise += amountPaise;
      return {
        ...it,
        amountPaise,
      };
    });

    const cgstRate = data.cgstRate || 0.0;
    const sgstRate = data.sgstRate || 0.0;
    const igstRate = data.igstRate || 0.0;

    const cgstAmountPaise = Math.round(subtotalPaise * (cgstRate / 100));
    const sgstAmountPaise = Math.round(subtotalPaise * (sgstRate / 100));
    const igstAmountPaise = Math.round(subtotalPaise * (igstRate / 100));

    const totalAmountPaise = subtotalPaise + cgstAmountPaise + sgstAmountPaise + igstAmountPaise;

    await execute(
      {
        sql: `INSERT INTO client_invoices (
          id, invoice_number, client_id, contract_id, billing_period, invoice_date, due_date,
          subtotal_paise, cgst_rate, cgst_amount_paise, sgst_rate, sgst_amount_paise,
          igst_rate, igst_amount_paise, total_amount_paise, paid_amount_paise,
          outstanding_balance_paise, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'draft', ?, ?)`,
        args: [
          id,
          invoiceNumber,
          data.clientId,
          data.contractId,
          data.billingPeriod,
          data.invoiceDate,
          data.dueDate,
          subtotalPaise,
          cgstRate,
          cgstAmountPaise,
          sgstRate,
          sgstAmountPaise,
          igstRate,
          igstAmountPaise,
          totalAmountPaise,
          totalAmountPaise, // initial outstanding = total
          now,
          now,
        ],
      },
      this.c
    );

    for (const it of computedItems) {
      await execute(
        {
          sql: `INSERT INTO client_invoice_items (
            id, invoice_id, description, headcount, quantity, unit_rate_paise, amount_paise
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          args: [
            `ini_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            id,
            it.description,
            it.headcount || 1,
            it.quantity,
            it.unitRatePaise,
            it.amountPaise,
          ],
        },
        this.c
      );
    }

    const created = await this.findInvoiceById(id);
    if (!created) throw new Error('Failed to create invoice');
    return created;
  }

  // --- RECEIPTS (COLLECTIONS) ---
  async recordReceipt(data: {
    invoiceId: string;
    clientId: string;
    amountPaise: number;
    paymentDate: string;
    paymentMode: ClientReceiptRow['payment_mode'];
    referenceNumber: string;
    notes?: string | null;
    receivedBy: string;
  }): Promise<ClientReceiptRow> {
    const id = `rcp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const receiptNumber = `GE-RCP-${Date.now().toString().slice(-6)}`;
    const now = new Date().toISOString();

    await execute(
      {
        sql: `INSERT INTO client_receipts (
          id, invoice_id, client_id, receipt_number, amount_paise, payment_date,
          payment_mode, reference_number, notes, received_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          data.invoiceId,
          data.clientId,
          receiptNumber,
          data.amountPaise,
          data.paymentDate,
          data.paymentMode,
          data.referenceNumber,
          data.notes || null,
          data.receivedBy,
          now,
        ],
      },
      this.c
    );

    // Update invoice paid amount and outstanding balance
    const invoice = await this.findInvoiceById(data.invoiceId);
    if (invoice) {
      const newPaid = invoice.paid_amount_paise + data.amountPaise;
      const newOutstanding = Math.max(0, invoice.total_amount_paise - newPaid);
      const newStatus = newOutstanding === 0 ? 'paid' : 'partially_paid';

      await execute(
        {
          sql: `UPDATE client_invoices 
                SET paid_amount_paise = ?, outstanding_balance_paise = ?, status = ?, updated_at = ?
                WHERE id = ?`,
          args: [newPaid, newOutstanding, newStatus, now, data.invoiceId],
        },
        this.c
      );
    }

    const receipt = await queryOne<ClientReceiptRow>(
      { sql: 'SELECT * FROM client_receipts WHERE id = ?', args: [id] },
      this.c
    );
    if (!receipt) throw new Error('Failed to record receipt');
    return receipt;
  }
}
