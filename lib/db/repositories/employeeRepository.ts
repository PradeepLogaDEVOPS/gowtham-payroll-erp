import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, batch, getDatabaseClient } from '../sqlite';
import {
  deriveClientPrefix,
  extractSequenceForPrefix,
  formatErpEmployeeId,
} from '@/lib/employees/idGenerator';

/**
 * Compares ERP Employee IDs by prefix and numeric suffix (e.g. PPE001 < PPE009 < PPE010 < PPE100).
 */
export function compareEmployeeCodesNumeric(a: string, b: string): number {
  const codeA = String(a || '').trim().toUpperCase();
  const codeB = String(b || '').trim().toUpperCase();
  const matchA = codeA.match(/^(.*?)(\d+)$/);
  const matchB = codeB.match(/^(.*?)(\d+)$/);

  if (matchA && matchB) {
    const prefixCmp = matchA[1].localeCompare(matchB[1]);
    if (prefixCmp !== 0) return prefixCmp;
    const numCmp = parseInt(matchA[2], 10) - parseInt(matchB[2], 10);
    if (numCmp !== 0) return numCmp;
  } else if (matchA && !matchB) {
    return -1;
  } else if (!matchA && matchB) {
    return 1;
  }
  return codeA.localeCompare(codeB);
}

const NUMERIC_EMPLOYEE_CODE_ORDER_SQL = `CASE WHEN LENGTH(RTRIM(e.employee_code, '0123456789')) < LENGTH(e.employee_code) THEN 0 ELSE 1 END ASC, RTRIM(e.employee_code, '0123456789') ASC, CAST(SUBSTR(e.employee_code, LENGTH(RTRIM(e.employee_code, '0123456789')) + 1) AS INTEGER) ASC, e.employee_code ASC`;

export interface EmployeeRow {
  id: string;
  employee_code: string;
  old_code: string | null;
  current_client_id: string | null;
  current_client_name?: string | null;
  name: string;
  gender: string | null;
  date_of_birth: string | null;
  date_of_joining: string;
  father_name: string | null;
  husband_name: string | null;
  designation: string;
  department: string;
  work_location: string | null;
  mobile: string;
  email: string | null;
  pan: string | null;
  aadhar_card: string | null;
  blood_group: string | null;
  bank_account_no: string | null;
  ifsc_code: string | null;
  bank_name: string | null;
  esi_number: string | null;
  uan: string | null;
  pf_number: string | null;
  pf_applicable?: 0 | 1 | null;
  esi_applicable?: 0 | 1 | null;
  company_default_pf_applicable?: 0 | 1 | null;
  company_default_esi_applicable?: 0 | 1 | null;
  present_address: string | null;
  permanent_address: string | null;
  qualification: string | null;
  reporting_head: string | null;
  status: 'active' | 'inactive' | 'resigned' | 'relieved' | 'archived';
  actual_gross_salary_paise: number;
  notice_given_date: string | null;
  spot_resignation_date: string | null;
  relieving_date: string | null;
  reason_for_leaving: string | null;
  remarks: string | null;
  created_at: string;
  updated_at: string;
}

export class EmployeeRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async generateNextCode(clientId?: string): Promise<string> {
    if (clientId && clientId !== 'all') {
      const clientRow = await queryOne<{
        id: string;
        code: string;
        name: string;
        employee_id_prefix?: string | null;
      }>(
        {
          sql: 'SELECT id, code, name, employee_id_prefix FROM client_companies WHERE id = ? LIMIT 1',
          args: [clientId],
        },
        this.c
      );

      if (clientRow) {
        const prefix = deriveClientPrefix(
          clientRow.name,
          clientRow.employee_id_prefix,
          clientRow.code
        );
        const rows = await queryAll<{ employee_code: string }>(
          {
            sql: `SELECT employee_code FROM employees 
                  WHERE current_client_id = ? OR UPPER(employee_code) LIKE ?`,
            args: [clientId, `${prefix}%`],
          },
          this.c
        );

        let maxNum = 0;
        const usedSet = new Set<string>();
        for (const r of rows) {
          const codeUpper = r.employee_code.trim().toUpperCase();
          usedSet.add(codeUpper);
          const seq = extractSequenceForPrefix(codeUpper, prefix);
          if (seq > maxNum) maxNum = seq;
        }

        let nextSeq = maxNum + 1;
        let candidate = formatErpEmployeeId(prefix, nextSeq);
        while (usedSet.has(candidate)) {
          nextSeq++;
          candidate = formatErpEmployeeId(prefix, nextSeq);
        }
        return candidate;
      }
    }

    // Fallback global sequential format when no client is specified
    const rows = await queryAll<{ employee_code: string }>(
      {
        sql: `SELECT employee_code FROM employees WHERE UPPER(employee_code) LIKE 'EMP%'`,
        args: [],
      },
      this.c
    );

    let maxNum = 0;
    for (const r of rows) {
      const match = r.employee_code.trim().match(/^EMP(\d+)$/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }

    const nextNum = maxNum + 1;
    return `EMP${String(nextNum).padStart(4, '0')}`;
  }

  async listEmployeeCodes(): Promise<string[]> {
    const rows = await queryAll<{ employee_code: string }>(
      { sql: 'SELECT employee_code FROM employees ORDER BY employee_code ASC', args: [] },
      this.c
    );
    return rows.map((row) => row.employee_code);
  }

  async listEmployeeIdentities(allowedClientIds?: string[]): Promise<
    Array<{
      id: string;
      employee_code: string;
      old_code: string | null;
      name: string;
      current_client_id: string | null;
      current_client_name: string | null;
    }>
  > {
    let whereClause = '';
    const args: any[] = [];
    if (allowedClientIds !== undefined) {
      if (allowedClientIds.length === 0) {
        return [];
      }
      const placeholders = allowedClientIds.map(() => '?').join(', ');
      whereClause = `WHERE e.current_client_id IN (${placeholders})`;
      args.push(...allowedClientIds);
    }
    return queryAll(
      {
        sql: `SELECT e.id, e.employee_code, e.old_code, e.name, e.current_client_id, c.name as current_client_name
              FROM employees e
              LEFT JOIN client_companies c ON e.current_client_id = c.id
              ${whereClause}
              ORDER BY ${NUMERIC_EMPLOYEE_CODE_ORDER_SQL}`,
        args,
      },
      this.c
    );
  }

  async listForAttendanceMatching(clientId?: string): Promise<
    Array<{
      id: string;
      employee_code: string;
      old_code: string | null;
      name: string;
      current_client_id: string | null;
      status: string;
    }>
  > {
    if (clientId && clientId !== 'all') {
      return queryAll(
        {
          sql: `SELECT id, employee_code, old_code, name, current_client_id, status
                FROM employees
                WHERE current_client_id = ?`,
          args: [clientId],
        },
        this.c
      );
    }
    return queryAll(
      {
        sql: `SELECT id, employee_code, old_code, name, current_client_id, status FROM employees`,
        args: [],
      },
      this.c
    );
  }

  private async getApplicabilitySchemaFlags(): Promise<{
    hasEmpCols: boolean;
    hasClientCols: boolean;
  }> {
    const [empCols, clientCols] = await Promise.all([
      queryAll<{ name: string }>({ sql: `PRAGMA table_info(employees)`, args: [] }, this.c),
      queryAll<{ name: string }>({ sql: `PRAGMA table_info(client_companies)`, args: [] }, this.c),
    ]);
    return {
      hasEmpCols: empCols.some((c) => c.name === 'pf_applicable') && empCols.some((c) => c.name === 'esi_applicable'),
      hasClientCols:
        clientCols.some((c) => c.name === 'default_pf_applicable') &&
        clientCols.some((c) => c.name === 'default_esi_applicable'),
    };
  }

  async findById(id: string): Promise<EmployeeRow | null> {
    const { hasClientCols } = await this.getApplicabilitySchemaFlags();
    const clientDefaultsSql = hasClientCols
      ? ', c.default_pf_applicable as company_default_pf_applicable, c.default_esi_applicable as company_default_esi_applicable'
      : '';
    return queryOne<EmployeeRow>(
      {
        sql: `SELECT e.*, c.name as current_client_name${clientDefaultsSql}
              FROM employees e 
              LEFT JOIN client_companies c ON e.current_client_id = c.id 
              WHERE e.id = ?`,
        args: [id],
      },
      this.c
    );
  }

  async findByCode(code: string): Promise<EmployeeRow | null> {
    const { hasClientCols } = await this.getApplicabilitySchemaFlags();
    const clientDefaultsSql = hasClientCols
      ? ', c.default_pf_applicable as company_default_pf_applicable, c.default_esi_applicable as company_default_esi_applicable'
      : '';
    return queryOne<EmployeeRow>(
      {
        sql: `SELECT e.*, c.name as current_client_name${clientDefaultsSql}
              FROM employees e 
              LEFT JOIN client_companies c ON e.current_client_id = c.id 
              WHERE UPPER(e.employee_code) = UPPER(?)`,
        args: [code.trim()],
      },
      this.c
    );
  }

  async list(options?: {
    clientId?: string;
    allowedClientIds?: string[];
    status?: string;
    search?: string;
    limit?: number;
    offset?: number;
    fields?: 'summary' | 'full';
    sortBy?: 'code' | 'recent';
  }): Promise<{ employees: EmployeeRow[]; total: number }> {
    const { hasEmpCols, hasClientCols } = await this.getApplicabilitySchemaFlags();
    const empAppSql = hasEmpCols ? ', e.pf_applicable, e.esi_applicable' : '';
    const clientAppSql = hasClientCols
      ? ', c.default_pf_applicable as company_default_pf_applicable, c.default_esi_applicable as company_default_esi_applicable'
      : '';
    const selectCols =
      options?.fields === 'summary'
        ? `e.id, e.employee_code, e.old_code, e.current_client_id, e.name, e.designation, e.department, e.work_location, e.status, e.actual_gross_salary_paise, c.name as current_client_name${empAppSql}${clientAppSql}`
        : `e.*, c.name as current_client_name${clientAppSql}`;
    let sql = `SELECT ${selectCols}
               FROM employees e 
               LEFT JOIN client_companies c ON e.current_client_id = c.id 
               WHERE 1=1`;
    let countSql = `SELECT COUNT(*) as total FROM employees e WHERE 1=1`;
    const args: any[] = [];
    const countArgs: any[] = [];

    if (options?.clientId && options.clientId !== 'all') {
      sql += ' AND e.current_client_id = ?';
      countSql += ' AND e.current_client_id = ?';
      args.push(options.clientId);
      countArgs.push(options.clientId);
    } else if (options?.allowedClientIds !== undefined) {
      if (options.allowedClientIds.length === 0) {
        sql += ' AND 1 = 0';
        countSql += ' AND 1 = 0';
      } else {
        const placeholders = options.allowedClientIds.map(() => '?').join(', ');
        sql += ` AND e.current_client_id IN (${placeholders})`;
        countSql += ` AND e.current_client_id IN (${placeholders})`;
        args.push(...options.allowedClientIds);
        countArgs.push(...options.allowedClientIds);
      }
    }

    if (options?.status && options.status !== 'all') {
      sql += ' AND e.status = ?';
      countSql += ' AND e.status = ?';
      args.push(options.status);
      countArgs.push(options.status);
    }

    if (options?.search) {
      const term = `%${options.search.trim()}%`;
      const rawTerm = options.search.trim();
      const filter = ' AND (e.name LIKE ? OR e.employee_code LIKE ? OR e.old_code LIKE ? OR e.mobile LIKE ? OR e.pan LIKE ? OR e.id = ?)';
      sql += filter;
      countSql += filter;
      args.push(term, term, term, term, term, rawTerm);
      countArgs.push(term, term, term, term, term, rawTerm);
    }

    sql +=
      options?.sortBy === 'recent'
        ? ' ORDER BY e.created_at DESC, e.employee_code ASC'
        : ` ORDER BY ${NUMERIC_EMPLOYEE_CODE_ORDER_SQL}, e.name ASC`;
    if (options?.limit) {
      sql += ' LIMIT ?';
      args.push(options.limit);
      if (options.offset) {
        sql += ' OFFSET ?';
        args.push(options.offset);
      }
    }

    const [totalRow, employees] = await Promise.all([
      queryOne<{ total: number }>({ sql: countSql, args: countArgs }, this.c),
      queryAll<EmployeeRow>({ sql, args }, this.c),
    ]);
    const total = totalRow?.total || 0;
    return { employees, total };
  }

  async create(data: Partial<EmployeeRow> & { name: string; date_of_joining: string; designation: string; department: string; mobile: string }): Promise<EmployeeRow> {
    const id = data.id || `emp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    let code = data.employee_code
      ? data.employee_code.trim().toUpperCase()
      : await this.generateNextCode(data.current_client_id || undefined);
    const isAutoCode = !data.employee_code;
    const now = new Date().toISOString();

    const cleanGender = data.gender ? data.gender.toLowerCase().trim() : '';
    const validGenders = ['male', 'female', 'other', ''];
    const finalGender = validGenders.includes(cleanGender)
      ? cleanGender
      : cleanGender.startsWith('m')
      ? 'male'
      : cleanGender.startsWith('f')
      ? 'female'
      : '';

    const cleanStatus = data.status ? data.status.toLowerCase().trim() : 'active';
    const validStatuses = ['active', 'inactive', 'resigned', 'relieved', 'archived'];
    const finalStatus = validStatuses.includes(cleanStatus) ? cleanStatus : 'active';

    const { hasEmpCols } = await this.getApplicabilitySchemaFlags();
    const extraCols = hasEmpCols ? ', pf_applicable, esi_applicable' : '';
    const extraPlaceholders = hasEmpCols ? ', ?, ?' : '';
    const extraArgs = hasEmpCols
      ? [
          data.pf_applicable === 0 || data.pf_applicable === 1 ? data.pf_applicable : null,
          data.esi_applicable === 0 || data.esi_applicable === 1 ? data.esi_applicable : null,
        ]
      : [];

    // Insert with concurrency collision retry loop to strictly prevent duplicate ERP IDs
    let inserted = false;
    let attempts = 0;
    while (!inserted && attempts < 5) {
      attempts++;
      try {
        await execute(
          {
            sql: `INSERT INTO employees (
              id, employee_code, old_code, current_client_id, name, gender, date_of_birth, date_of_joining,
              father_name, husband_name, designation, department, work_location, mobile, email,
              pan, aadhar_card, blood_group, bank_account_no, ifsc_code, bank_name,
              esi_number, uan, pf_number, present_address, permanent_address, qualification,
              reporting_head, status, actual_gross_salary_paise, notice_given_date, spot_resignation_date,
              relieving_date, reason_for_leaving, remarks, created_at, updated_at${extraCols}
            ) VALUES (
              ?, ?, ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?${extraPlaceholders}
            )`,
            args: [
              id,
              code,
              data.old_code || null,
              data.current_client_id || null,
              data.name.trim(),
              finalGender,
              data.date_of_birth || null,
              data.date_of_joining,
              data.father_name || null,
              data.husband_name || null,
              data.designation.trim(),
              data.department.trim(),
              data.work_location || null,
              data.mobile.trim(),
              data.email?.toLowerCase().trim() || null,
              data.pan?.toUpperCase().trim() || null,
              data.aadhar_card?.trim() || null,
              data.blood_group || null,
              data.bank_account_no?.trim() || null,
              data.ifsc_code?.toUpperCase().trim() || null,
              data.bank_name || null,
              data.esi_number?.trim() || null,
              data.uan?.trim() || null,
              data.pf_number?.trim() || null,
              data.present_address || null,
              data.permanent_address || null,
              data.qualification || null,
              data.reporting_head || null,
              finalStatus,
              data.actual_gross_salary_paise || 0,
              data.notice_given_date || null,
              data.spot_resignation_date || null,
              data.relieving_date || null,
              data.reason_for_leaving || null,
              data.remarks || null,
              now,
              now,
              ...extraArgs,
            ],
          },
          this.c
        );
        inserted = true;
      } catch (err: any) {
        if (
          isAutoCode &&
          err?.message &&
          (err.message.includes('UNIQUE constraint failed') || err.message.includes('SQLITE_CONSTRAINT')) &&
          err.message.includes('employee_code')
        ) {
          // Concurrency collision on auto-generated code: generate next available and retry
          code = await this.generateNextCode(data.current_client_id || undefined);
        } else {
          throw err;
        }
      }
    }

    // If client specified, log initial deployment
    if (data.current_client_id) {
      try {
        await execute(
          {
            sql: `INSERT INTO employee_deployments 
                  (id, employee_id, client_id, location, designation, department, start_date, status, transfer_reason, created_at, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 'Initial joining deployment', ?, ?)`,
            args: [
              `dep_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              id,
              data.current_client_id,
              data.work_location || 'Main Site',
              data.designation,
              data.department,
              data.date_of_joining,
              now,
              now,
            ],
          },
          this.c
        );
      } catch (depErr) {
        console.warn('Could not insert initial deployment:', depErr);
      }
    }

    const created = await this.findById(id);
    if (!created) throw new Error('Failed to create employee');
    return created;
  }

  async update(id: string, data: Partial<EmployeeRow>): Promise<EmployeeRow> {
    const { hasEmpCols } = await this.getApplicabilitySchemaFlags();
    const allowed = [
      'employee_code', 'old_code', 'current_client_id', 'name', 'gender', 'date_of_birth',
      'date_of_joining', 'father_name', 'husband_name', 'designation', 'department',
      'work_location', 'mobile', 'email', 'pan', 'aadhar_card', 'blood_group',
      'bank_account_no', 'ifsc_code', 'bank_name', 'esi_number', 'uan', 'pf_number',
      'present_address', 'permanent_address', 'qualification', 'reporting_head',
      'status', 'actual_gross_salary_paise', 'notice_given_date', 'spot_resignation_date',
      'relieving_date', 'reason_for_leaving', 'remarks',
      ...(hasEmpCols ? ['pf_applicable', 'esi_applicable'] : []),
    ];

    const cleanData: any = { ...data };
    if (cleanData.gender !== undefined) {
      const g = cleanData.gender ? cleanData.gender.toLowerCase().trim() : '';
      cleanData.gender = ['male', 'female', 'other', ''].includes(g)
        ? g
        : g.startsWith('m') ? 'male' : g.startsWith('f') ? 'female' : '';
    }
    if (cleanData.status !== undefined) {
      const s = cleanData.status ? cleanData.status.toLowerCase().trim() : 'active';
      cleanData.status = ['active', 'inactive', 'resigned', 'relieved', 'archived'].includes(s) ? s : 'active';
    }
    if (cleanData.pan !== undefined && cleanData.pan) {
      cleanData.pan = cleanData.pan.toUpperCase().trim();
    }
    if (cleanData.ifsc_code !== undefined && cleanData.ifsc_code) {
      cleanData.ifsc_code = cleanData.ifsc_code.toUpperCase().trim();
    }

    const fields: string[] = [];
    const args: any[] = [];

    for (const key of allowed) {
      if (cleanData[key] !== undefined) {
        fields.push(`${key} = ?`);
        args.push(cleanData[key]);
      }
    }

    fields.push('updated_at = ?');
    args.push(new Date().toISOString());

    args.push(id);
    await execute({ sql: `UPDATE employees SET ${fields.join(', ')} WHERE id = ?`, args }, this.c);

    const updated = await this.findById(id);
    if (!updated) throw new Error('Employee not found');
    return updated;
  }

  async bulkUpdateApplicability(params: {
    updates: Array<{
      id: string;
      clientId: string | null;
      prevPf: 0 | 1 | null;
      prevEsi: 0 | 1 | null;
      nextPf: 0 | 1 | null;
      nextEsi: 0 | 1 | null;
    }>;
    actor: { id: string; email: string };
    reason: string;
  }): Promise<{ updatedCount: number }> {
    if (params.updates.length === 0) return { updatedCount: 0 };
    const now = new Date().toISOString();
    const stmts: Array<{ sql: string; args: any[] }> = [];

    for (const u of params.updates) {
      stmts.push({
        sql: `UPDATE employees SET pf_applicable = ?, esi_applicable = ?, updated_at = ? WHERE id = ?`,
        args: [u.nextPf, u.nextEsi, now, u.id],
      });
      stmts.push({
        sql: `INSERT INTO audit_logs (
                id, user_id, user_email, action, module, record_id, client_id,
                previous_value_json, new_value_json, reason, timestamp
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          `audit_emp_app_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          params.actor.id,
          params.actor.email,
          'BULK_UPDATE_STATUTORY_APPLICABILITY',
          'employees',
          u.id,
          u.clientId,
          JSON.stringify({ pf_applicable: u.prevPf, esi_applicable: u.prevEsi }),
          JSON.stringify({ pf_applicable: u.nextPf, esi_applicable: u.nextEsi }),
          params.reason,
          now,
        ],
      });
    }

    await batch(stmts, this.c);
    return { updatedCount: params.updates.length };
  }
}
