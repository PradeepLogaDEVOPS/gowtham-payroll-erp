import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import * as XLSX from 'xlsx';
import { createClient, type Client } from '@libsql/client';
import { ClientRepository } from '../lib/db/repositories/clientRepository';
import { EmployeeRepository } from '../lib/db/repositories/employeeRepository';
import { parseEmployeeImportFile } from '../lib/excel/employeeImport';
import { deriveClientPrefix, formatErpEmployeeId } from '../lib/employees/idGenerator';

describe('Client-Wise Automatic Employee ID Generation (Verification Suite)', () => {
  let tmpDbPath: string;
  let db: Client;
  let clientRepo: ClientRepository;
  let empRepo: EmployeeRepository;
  let paharpurId: string;
  let ammegaId: string;

  beforeAll(async () => {
    tmpDbPath = path.join(os.tmpdir(), `gowtham_empid_v2_${Date.now()}.sqlite`);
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
      employeeIdPrefix: 'PPE',
      contactPerson: 'Admin',
      phone: '9840000001',
      email: 'paharpur@test.com',
      status: 'active',
    });
    const ammega = await clientRepo.create({
      code: 'CC-003',
      name: 'Ammega',
      employeeIdPrefix: 'AME',
      contactPerson: 'HR',
      phone: '9840000003',
      email: 'ammega@test.com',
      status: 'active',
    });

    paharpurId = paharpur.id;
    ammegaId = ammega.id;
  });

  afterAll(() => {
    try {
      db.close();
      if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
    } catch {}
  });

  async function runImportBatch(rows: unknown[][], defaultClientId: string) {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const clients = (await clientRepo.list({ status: 'all' })).map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      employeeIdPrefix: c.employee_id_prefix,
      status: c.status,
    }));
    const existingIdentities = await empRepo.listEmployeeIdentities();

    const parsed = await parseEmployeeImportFile(buf, {
      clients,
      defaultClientId,
      existingEmployees: existingIdentities,
    });

    const createdCodes: string[] = [];
    for (const v of parsed.valid) {
      const created = await empRepo.create({
        old_code: v.externalEmployeeId || null,
        current_client_id: v.resolvedClient!.id,
        name: v.data.name,
        date_of_joining: v.data.doj,
        designation: v.data.designation,
        department: v.data.department,
        mobile: v.data.mobile || '',
      });
      createdCodes.push(created.employee_code);
    }

    return { parsed, createdCodes };
  }

  it('1. Import 5 employees into empty Paharpur -> PPE001..PPE005', async () => {
    const { parsed, createdCodes } = await runImportBatch(
      [
        ['Employee ID', 'Employee Name', 'DOJ', 'Designation', 'Department', 'Mobile'],
        ['EXT-1', 'Paharpur Worker 1', '2025-01-01', 'Tech', 'Ops', '9840111111'],
        ['EXT-2', 'Paharpur Worker 2', '2025-01-01', 'Tech', 'Ops', '9840111112'],
        ['EXT-3', 'Paharpur Worker 3', '2025-01-01', 'Tech', 'Ops', '9840111113'],
        ['EXT-4', 'Paharpur Worker 4', '2025-01-01', 'Tech', 'Ops', '9840111114'],
        ['EXT-5', 'Paharpur Worker 5', '2025-01-01', 'Tech', 'Ops', '9840111115'],
      ],
      paharpurId
    );

    expect(parsed.errors).toHaveLength(0);
    expect(parsed.valid.map((v) => v.previewErpId)).toEqual([
      'PPE001',
      'PPE002',
      'PPE003',
      'PPE004',
      'PPE005',
    ]);
    expect(createdCodes).toEqual(['PPE001', 'PPE002', 'PPE003', 'PPE004', 'PPE005']);
  });

  it('2. Import 3 employees into Ammega -> AME001..AME003', async () => {
    const { parsed, createdCodes } = await runImportBatch(
      [
        ['Employee ID', 'Employee Name', 'DOJ', 'Designation', 'Department', 'Mobile'],
        ['A-01', 'Ammega Worker 1', '2025-02-01', 'Operator', 'Production', '9840222221'],
        ['A-02', 'Ammega Worker 2', '2025-02-01', 'Operator', 'Production', '9840222222'],
        ['A-03', 'Ammega Worker 3', '2025-02-01', 'Operator', 'Production', '9840222223'],
      ],
      ammegaId
    );

    expect(parsed.errors).toHaveLength(0);
    expect(createdCodes).toEqual(['AME001', 'AME002', 'AME003']);
  });

  it('3. Import 2 more employees into Paharpur -> continues from PPE006', async () => {
    const { parsed, createdCodes } = await runImportBatch(
      [
        ['Employee ID', 'Employee Name', 'DOJ', 'Designation', 'Department', 'Mobile'],
        ['EXT-6', 'Paharpur Worker 6', '2025-03-01', 'Tech', 'Ops', '9840111116'],
        ['EXT-7', 'Paharpur Worker 7', '2025-03-01', 'Tech', 'Ops', '9840111117'],
      ],
      paharpurId
    );

    expect(parsed.errors).toHaveLength(0);
    expect(createdCodes).toEqual(['PPE006', 'PPE007']);
  });

  it('4. Import Excel containing duplicate & blank source Employee IDs -> generates unique ERP IDs anyway', async () => {
    const { parsed, createdCodes } = await runImportBatch(
      [
        ['Employee ID', 'Employee Name', 'DOJ', 'Designation', 'Department', 'Mobile'],
        ['DUP-99', 'Ammega Dup Source 1', '2025-03-05', 'Helper', 'Stores', '9840333331'],
        ['DUP-99', 'Ammega Dup Source 2', '2025-03-05', 'Helper', 'Stores', '9840333332'],
        ['', 'Ammega Blank Source 3', '2025-03-05', 'Helper', 'Stores', '9840333333'],
      ],
      ammegaId
    );

    expect(parsed.errors).toHaveLength(0);
    expect(createdCodes).toEqual(['AME004', 'AME005', 'AME006']);
  });

  it('5. Manual employee creation continues the correct client sequence (PPE008, AME007) and supports 1000+', async () => {
    const paharpurManual = await empRepo.create({
      current_client_id: paharpurId,
      name: 'Paharpur Manual',
      date_of_joining: '2025-04-01',
      designation: 'Supervisor',
      department: 'Ops',
      mobile: '9840444441',
    });
    const ammegaManual = await empRepo.create({
      current_client_id: ammegaId,
      name: 'Ammega Manual',
      date_of_joining: '2025-04-01',
      designation: 'Supervisor',
      department: 'Production',
      mobile: '9840444442',
    });

    expect(paharpurManual.employee_code).toBe('PPE008');
    expect(ammegaManual.employee_code).toBe('AME007');
    expect(deriveClientPrefix('Paharpur', null)).toBe('PPE');
    expect(deriveClientPrefix('Gowtham Enterprises', null)).toBe('GEE');
    expect(deriveClientPrefix('Ammega', null)).toBe('AME');
    expect(formatErpEmployeeId('PPE', 1000)).toBe('PPE1000');
  });
});
