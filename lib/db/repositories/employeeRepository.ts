import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';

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

  async generateNextCode(): Promise<string> {
    const row = await queryOne<{ max_code: string }>(
      {
        sql: `SELECT employee_code as max_code FROM employees 
              WHERE employee_code LIKE 'GE-EMP-%' 
              ORDER BY employee_code DESC LIMIT 1`,
        args: [],
      },
      this.c
    );

    if (!row || !row.max_code) {
      return 'GE-EMP-0001';
    }

    const match = row.max_code.match(/GE-EMP-(\d+)/);
    if (!match) return 'GE-EMP-0001';

    const num = parseInt(match[1], 10) + 1;
    return `GE-EMP-${String(num).padStart(4, '0')}`;
  }

  async findById(id: string): Promise<EmployeeRow | null> {
    return queryOne<EmployeeRow>(
      {
        sql: `SELECT e.*, c.name as current_client_name 
              FROM employees e 
              LEFT JOIN client_companies c ON e.current_client_id = c.id 
              WHERE e.id = ?`,
        args: [id],
      },
      this.c
    );
  }

  async findByCode(code: string): Promise<EmployeeRow | null> {
    return queryOne<EmployeeRow>(
      {
        sql: `SELECT e.*, c.name as current_client_name 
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
    status?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ employees: EmployeeRow[]; total: number }> {
    let sql = `SELECT e.*, c.name as current_client_name 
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

    const totalRow = await queryOne<{ total: number }>({ sql: countSql, args: countArgs }, this.c);
    const total = totalRow?.total || 0;

    sql += ' ORDER BY e.name ASC';
    if (options?.limit) {
      sql += ' LIMIT ?';
      args.push(options.limit);
      if (options.offset) {
        sql += ' OFFSET ?';
        args.push(options.offset);
      }
    }

    const employees = await queryAll<EmployeeRow>({ sql, args }, this.c);
    return { employees, total };
  }

  async create(data: Partial<EmployeeRow> & { name: string; date_of_joining: string; designation: string; department: string; mobile: string }): Promise<EmployeeRow> {
    const id = data.id || `emp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const code = data.employee_code || (await this.generateNextCode());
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

    await execute(
      {
        sql: `INSERT INTO employees (
          id, employee_code, old_code, current_client_id, name, gender, date_of_birth, date_of_joining,
          father_name, husband_name, designation, department, work_location, mobile, email,
          pan, aadhar_card, blood_group, bank_account_no, ifsc_code, bank_name,
          esi_number, uan, pf_number, present_address, permanent_address, qualification,
          reporting_head, status, actual_gross_salary_paise, notice_given_date, spot_resignation_date,
          relieving_date, reason_for_leaving, remarks, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?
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
        ],
      },
      this.c
    );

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
    const allowed = [
      'employee_code', 'old_code', 'current_client_id', 'name', 'gender', 'date_of_birth',
      'date_of_joining', 'father_name', 'husband_name', 'designation', 'department',
      'work_location', 'mobile', 'email', 'pan', 'aadhar_card', 'blood_group',
      'bank_account_no', 'ifsc_code', 'bank_name', 'esi_number', 'uan', 'pf_number',
      'present_address', 'permanent_address', 'qualification', 'reporting_head',
      'status', 'actual_gross_salary_paise', 'notice_given_date', 'spot_resignation_date',
      'relieving_date', 'reason_for_leaving', 'remarks'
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
}
