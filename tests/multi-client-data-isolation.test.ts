import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import * as XLSX from 'xlsx';
import { createClient, type Client } from '@libsql/client';
import { EmployeeRepository } from '../lib/db/repositories/employeeRepository';
import { ClientRepository } from '../lib/db/repositories/clientRepository';
import { parseEmployeeImportFile } from '../lib/excel/employeeImport';

describe('Multi-Client Employee Data Isolation & Workflows (Phase 5 & 6)', () => {
  let tmpDbPath: string;
  let db: Client;
  let clientRepo: ClientRepository;
  let empRepo: EmployeeRepository;
  let paharpurId: string;
  let ashokId: string;

  beforeAll(async () => {
    tmpDbPath = path.join(os.tmpdir(), `gowtham_isolation_${Date.now()}.sqlite`);
    db = createClient({ url: `file:${tmpDbPath}` });

    await db.execute(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        employee_id_prefix TEXT,
        contact_person TEXT,
        phone TEXT,
        email TEXT,
        address TEXT,
        gstin TEXT,
        contract_start_date TEXT,
        contract_end_date TEXT,
        billing_details TEXT,
        status TEXT DEFAULT 'active',
        created_at TEXT,
        updated_at TEXT
      )
    `);

    await db.execute(`
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT UNIQUE NOT NULL,
        old_code TEXT,
        current_client_id TEXT REFERENCES client_companies(id),
        name TEXT NOT NULL,
        gender TEXT,
        date_of_birth TEXT,
        date_of_joining TEXT NOT NULL,
        father_name TEXT,
        husband_name TEXT,
        designation TEXT NOT NULL,
        department TEXT NOT NULL,
        work_location TEXT,
        mobile TEXT NOT NULL,
        email TEXT,
        pan TEXT,
        aadhar_card TEXT,
        blood_group TEXT,
        bank_account_no TEXT,
        ifsc_code TEXT,
        bank_name TEXT,
        esi_number TEXT,
        uan TEXT,
        pf_number TEXT,
        present_address TEXT,
        permanent_address TEXT,
        qualification TEXT,
        reporting_head TEXT,
        status TEXT DEFAULT 'active',
        actual_gross_salary_paise INTEGER DEFAULT 0,
        notice_given_date TEXT,
        spot_resignation_date TEXT,
        relieving_date TEXT,
        reason_for_leaving TEXT,
        remarks TEXT,
        created_at TEXT,
        updated_at TEXT
      )
    `);

    await db.execute(`
      CREATE TABLE employee_deployments (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        location TEXT,
        designation TEXT,
        department TEXT,
        start_date TEXT,
        end_date TEXT,
        status TEXT,
        transfer_reason TEXT,
        created_at TEXT,
        updated_at TEXT
      )
    `);

    clientRepo = new ClientRepository(db);
    empRepo = new EmployeeRepository(db);

    const paharpur = await clientRepo.create({
      code: 'CC-001',
      name: 'Paharpur',
      contactPerson: 'Admin',
      phone: '9840000001',
      email: 'paharpur@test.com',
      status: 'active',
    });
    const ashok = await clientRepo.create({
      code: 'CC-002',
      name: 'Ashok Leyland',
      contactPerson: 'HR',
      phone: '9840000002',
      email: 'ashok@test.com',
      status: 'active',
    });

    paharpurId = paharpur.id;
    ashokId = ashok.id;

    // Seed 2 Paharpur employees
    await empRepo.create({
      employee_code: 'EMP0001',
      current_client_id: paharpurId,
      name: 'Paharpur Worker One',
      date_of_joining: '2024-01-10',
      designation: 'Technician',
      department: 'Operations',
      mobile: '9840111111',
      status: 'active',
    });
    await empRepo.create({
      employee_code: 'EMP0002',
      current_client_id: paharpurId,
      name: 'Paharpur Worker Two',
      date_of_joining: '2024-02-15',
      designation: 'Supervisor',
      department: 'Operations',
      mobile: '9840222222',
      status: 'inactive',
    });
  });

  afterAll(() => {
    try {
      db.close();
      if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
    } catch {}
  });

  it('TEST A: Selecting Paharpur returns ONLY Paharpur employees', async () => {
    const res = await empRepo.list({ clientId: paharpurId });
    expect(res.total).toBe(2);
    expect(res.employees.every((e) => e.current_client_id === paharpurId)).toBe(true);
  });

  it('TEST B: Adding an employee under Ashok Leyland isolates it from Paharpur', async () => {
    const created = await empRepo.create({
      employee_code: 'AL0001',
      current_client_id: ashokId,
      name: 'Ashok Leyland New Hire',
      date_of_joining: '2025-03-01',
      designation: 'Fitter',
      department: 'Assembly',
      mobile: '9840333333',
      status: 'active',
    });

    expect(created.current_client_id).toBe(ashokId);
    expect(created.current_client_name).toBe('Ashok Leyland');

    const ashokList = await empRepo.list({ clientId: ashokId });
    expect(ashokList.total).toBe(1);
    expect(ashokList.employees[0].employee_code).toBe('AL0001');

    const paharpurList = await empRepo.list({ clientId: paharpurId });
    expect(paharpurList.total).toBe(2);
    expect(paharpurList.employees.some((e) => e.employee_code === 'AL0001')).toBe(false);
  });

  it('TEST C: Multi-row Excel import for Ashok Leyland leaves Paharpur unchanged', async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['ERP Employee ID', 'Client Code', 'Company Name', 'Employee Name', 'DOJ', 'Designation', 'Department', 'Mobile'],
      ['AL0002', 'CC-002', 'Ashok Leyland', 'Ashok Worker Two', '2025-04-01', 'Welder', 'Body Shop', '9840444444'],
      ['AL0003', 'CC-002', 'Ashok Leyland', 'Ashok Worker Three', '2025-04-02', 'Painter', 'Paint Shop', '9840555555'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const clients = (await clientRepo.list({ status: 'all' })).map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      status: c.status,
    }));

    const parsed = await parseEmployeeImportFile(buf, {
      clients,
      defaultClientId: ashokId,
    });

    expect(parsed.errors).toHaveLength(0);
    expect(parsed.valid).toHaveLength(2);
    expect(parsed.valid.every((v) => v.resolvedClient?.id === ashokId)).toBe(true);

    for (const row of parsed.valid) {
      await empRepo.create({
        employee_code: row.data.employeeId,
        current_client_id: row.resolvedClient!.id,
        name: row.data.name,
        date_of_joining: row.data.doj,
        designation: row.data.designation,
        department: row.data.department,
        mobile: row.data.mobile,
        status: 'active',
      });
    }

    const ashokList = await empRepo.list({ clientId: ashokId });
    expect(ashokList.total).toBe(3);

    const paharpurList = await empRepo.list({ clientId: paharpurId });
    expect(paharpurList.total).toBe(2);
  });

  it('TEST D: Switching clients, search, status filter, pagination, and allowedClientIds isolation work accurately', async () => {
    const all = await empRepo.list({});
    expect(all.total).toBe(5);

    const paharpurActive = await empRepo.list({ clientId: paharpurId, status: 'active' });
    expect(paharpurActive.total).toBe(1);

    const ashokSearch = await empRepo.list({ clientId: ashokId, search: 'Welder' });
    // search filters by name, employee_code, old_code, mobile, pan, id
    const ashokByName = await empRepo.list({ clientId: ashokId, search: 'Ashok Worker Two' });
    expect(ashokByName.total).toBe(1);
    expect(ashokSearch.total).toBe(0);

    const paged = await empRepo.list({ clientId: ashokId, limit: 2, offset: 0 });
    expect(paged.total).toBe(3);
    expect(paged.employees).toHaveLength(2);

    // Non-superAdmin restricted to Ashok Leyland only even when clientId='all'
    const restricted = await empRepo.list({ allowedClientIds: [ashokId] });
    expect(restricted.total).toBe(3);
    expect(restricted.employees.every((e) => e.current_client_id === ashokId)).toBe(true);
  });

  it('TEST E: Editing an existing employee preserves its client association', async () => {
    const existing = await empRepo.findByCode('AL0001');
    expect(existing).not.toBeNull();

    const updated = await empRepo.update(existing!.id, {
      designation: 'Senior Fitter',
      current_client_id: existing!.current_client_id,
    });

    expect(updated.designation).toBe('Senior Fitter');
    expect(updated.current_client_id).toBe(ashokId);
  });
});
