import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';
import { sortClientsByCode } from '@/lib/utils/clientSorting';

export interface ClientCompanyRow {
  id: string;
  code: string;
  name: string;
  employee_id_prefix?: string | null;
  contact_person: string;
  phone: string;
  email: string;
  address: string | null;
  gstin: string | null;
  contract_start_date: string | null;
  contract_end_date: string | null;
  billing_details: string | null;
  status: 'active' | 'inactive';
  default_pf_applicable?: 0 | 1 | null;
  default_esi_applicable?: 0 | 1 | null;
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
    const [row, counts] = await Promise.all([
      queryOne<ClientCompanyRow>(
        { sql: 'SELECT * FROM client_companies WHERE id = ?', args: [id] },
        this.c
      ),
      queryOne<{ total: number; active: number }>(
        {
          sql: `SELECT 
                  COUNT(*) as total,
                  SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active
                FROM employees 
                WHERE current_client_id = ?`,
          args: [id],
        },
        this.c
      ),
    ]);
    if (!row) return null;
    return {
      ...row,
      employee_count: counts?.total || 0,
      active_employee_count: counts?.active || 0,
    };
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
    const rows = await queryAll<ClientCompanyRow>({ sql, args }, this.c);
    return sortClientsByCode(rows);
  }

  async create(data: {
    id?: string;
    code: string;
    name: string;
    employeeIdPrefix?: string;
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
              (id, code, name, employee_id_prefix, contact_person, phone, email, address, gstin, contract_start_date, contract_end_date, billing_details, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          data.code.trim().toUpperCase(),
          data.name.trim(),
          data.employeeIdPrefix ? data.employeeIdPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : null,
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
    employeeIdPrefix: string | null;
    contactPerson: string;
    phone: string;
    email: string;
    address: string;
    gstin: string;
    contractStartDate: string;
    contractEndDate: string;
    billingDetails: string;
    status: 'active' | 'inactive';
    defaultPfApplicable: 0 | 1 | null;
    defaultEsiApplicable: 0 | 1 | null;
  }>): Promise<ClientCompanyRow> {
    const fields: string[] = [];
    const args: any[] = [];

    const hasApplicabilityCols =
      data.defaultPfApplicable !== undefined || data.defaultEsiApplicable !== undefined
        ? await queryAll<{ name: string }>({ sql: `PRAGMA table_info(client_companies)`, args: [] }, this.c).then(
            (cols) => cols.some((c) => c.name === 'default_pf_applicable')
          )
        : false;

    if (data.code !== undefined) { fields.push('code = ?'); args.push(data.code.trim().toUpperCase()); }
    if (data.name !== undefined) { fields.push('name = ?'); args.push(data.name.trim()); }
    if (data.employeeIdPrefix !== undefined) {
      const clean = data.employeeIdPrefix ? data.employeeIdPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
      fields.push('employee_id_prefix = ?');
      args.push(clean);
    }
    if (data.contactPerson !== undefined) { fields.push('contact_person = ?'); args.push(data.contactPerson.trim()); }
    if (data.phone !== undefined) { fields.push('phone = ?'); args.push(data.phone.trim()); }
    if (data.email !== undefined) { fields.push('email = ?'); args.push(data.email.trim().toLowerCase()); }
    if (data.address !== undefined) { fields.push('address = ?'); args.push(data.address); }
    if (data.gstin !== undefined) { fields.push('gstin = ?'); args.push(data.gstin); }
    if (data.contractStartDate !== undefined) { fields.push('contract_start_date = ?'); args.push(data.contractStartDate); }
    if (data.contractEndDate !== undefined) { fields.push('contract_end_date = ?'); args.push(data.contractEndDate); }
    if (data.billingDetails !== undefined) { fields.push('billing_details = ?'); args.push(data.billingDetails); }
    if (data.status !== undefined) { fields.push('status = ?'); args.push(data.status); }
    if (hasApplicabilityCols && data.defaultPfApplicable !== undefined) {
      fields.push('default_pf_applicable = ?');
      args.push(data.defaultPfApplicable);
    }
    if (hasApplicabilityCols && data.defaultEsiApplicable !== undefined) {
      fields.push('default_esi_applicable = ?');
      args.push(data.defaultEsiApplicable);
    }

    fields.push('updated_at = ?');
    args.push(new Date().toISOString());

    args.push(id);
    await execute({ sql: `UPDATE client_companies SET ${fields.join(', ')} WHERE id = ?`, args }, this.c);

    const updated = await this.findById(id);
    if (!updated) throw new Error('Client company not found');
    return updated;
  }
}
