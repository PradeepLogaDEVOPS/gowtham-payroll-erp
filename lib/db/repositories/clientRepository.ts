import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';

export interface ClientCompanyRow {
  id: string;
  code: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string | null;
  gstin: string | null;
  contract_start_date: string | null;
  contract_end_date: string | null;
  billing_details: string | null;
  status: 'active' | 'inactive';
  created_at: string;
  updated_at: string;
  employee_count?: number;
  active_employee_count?: number;
}

export class ClientRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async findById(id: string): Promise<ClientCompanyRow | null> {
    const row = await queryOne<ClientCompanyRow>(
      { sql: 'SELECT * FROM client_companies WHERE id = ?', args: [id] },
      this.c
    );
    if (!row) return null;
    return this.attachHeadcounts(row);
  }

  async findByCode(code: string): Promise<ClientCompanyRow | null> {
    return queryOne<ClientCompanyRow>(
      { sql: 'SELECT * FROM client_companies WHERE UPPER(code) = UPPER(?)', args: [code.trim()] },
      this.c
    );
  }

  private async attachHeadcounts(row: ClientCompanyRow): Promise<ClientCompanyRow> {
    const counts = await queryOne<{ total: number; active: number }>(
      {
        sql: `SELECT 
                COUNT(*) as total,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active
              FROM employees 
              WHERE current_client_id = ?`,
        args: [row.id],
      },
      this.c
    );
    return {
      ...row,
      employee_count: counts?.total || 0,
      active_employee_count: counts?.active || 0,
    };
  }

  async list(options?: { status?: 'active' | 'inactive' | 'all'; search?: string }): Promise<ClientCompanyRow[]> {
    // Single query with LEFT JOIN eliminates the N+1 query problem across 80+ client companies
    let sql = `SELECT c.*,
                      COALESCE(e.total_count, 0) as employee_count,
                      COALESCE(e.active_count, 0) as active_employee_count
               FROM client_companies c
               LEFT JOIN (
                 SELECT current_client_id,
                        COUNT(*) as total_count,
                        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_count
                 FROM employees
                 GROUP BY current_client_id
               ) e ON c.id = e.current_client_id
               WHERE 1=1`;
    const args: any[] = [];

    if (options?.status && options.status !== 'all') {
      sql += ' AND c.status = ?';
      args.push(options.status);
    }

    if (options?.search) {
      sql += ' AND (c.name LIKE ? OR c.code LIKE ? OR c.contact_person LIKE ?)';
      const term = `%${options.search.trim()}%`;
      args.push(term, term, term);
    }

    sql += ' ORDER BY c.name ASC';
    return queryAll<ClientCompanyRow>({ sql, args }, this.c);
  }

  async create(data: {
    id?: string;
    code: string;
    name: string;
    contactPerson: string;
    phone: string;
    email: string;
    address?: string;
    gstin?: string;
    contractStartDate?: string;
    contractEndDate?: string;
    billingDetails?: string;
    status?: 'active' | 'inactive';
  }): Promise<ClientCompanyRow> {
    const id = data.id || `comp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    await execute(
      {
        sql: `INSERT INTO client_companies 
              (id, code, name, contact_person, phone, email, address, gstin, contract_start_date, contract_end_date, billing_details, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          data.code.trim().toUpperCase(),
          data.name.trim(),
          data.contactPerson.trim(),
          data.phone.trim(),
          data.email.trim().toLowerCase(),
          data.address || null,
          data.gstin?.trim() || null,
          data.contractStartDate || null,
          data.contractEndDate || null,
          data.billingDetails || null,
          data.status || 'active',
          now,
          now,
        ],
      },
      this.c
    );

    const created = await this.findById(id);
    if (!created) throw new Error('Failed to create client company');
    return created;
  }

  async update(id: string, data: Partial<{
    code: string;
    name: string;
    contactPerson: string;
    phone: string;
    email: string;
    address: string;
    gstin: string;
    contractStartDate: string;
    contractEndDate: string;
    billingDetails: string;
    status: 'active' | 'inactive';
  }>): Promise<ClientCompanyRow> {
    const fields: string[] = [];
    const args: any[] = [];

    if (data.code !== undefined) { fields.push('code = ?'); args.push(data.code.trim().toUpperCase()); }
    if (data.name !== undefined) { fields.push('name = ?'); args.push(data.name.trim()); }
    if (data.contactPerson !== undefined) { fields.push('contact_person = ?'); args.push(data.contactPerson.trim()); }
    if (data.phone !== undefined) { fields.push('phone = ?'); args.push(data.phone.trim()); }
    if (data.email !== undefined) { fields.push('email = ?'); args.push(data.email.trim().toLowerCase()); }
    if (data.address !== undefined) { fields.push('address = ?'); args.push(data.address); }
    if (data.gstin !== undefined) { fields.push('gstin = ?'); args.push(data.gstin); }
    if (data.contractStartDate !== undefined) { fields.push('contract_start_date = ?'); args.push(data.contractStartDate); }
    if (data.contractEndDate !== undefined) { fields.push('contract_end_date = ?'); args.push(data.contractEndDate); }
    if (data.billingDetails !== undefined) { fields.push('billing_details = ?'); args.push(data.billingDetails); }
    if (data.status !== undefined) { fields.push('status = ?'); args.push(data.status); }

    fields.push('updated_at = ?');
    args.push(new Date().toISOString());

    args.push(id);
    await execute({ sql: `UPDATE client_companies SET ${fields.join(', ')} WHERE id = ?`, args }, this.c);

    const updated = await this.findById(id);
    if (!updated) throw new Error('Client company not found');
    return updated;
  }
}
