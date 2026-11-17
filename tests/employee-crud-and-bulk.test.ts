import { describe, it, expect, beforeEach } from 'vitest';
import { EmployeeRepository } from '../lib/db/repositories/employeeRepository';
import { ClientRepository } from '../lib/db/repositories/clientRepository';
import { getDatabaseClient } from '../lib/db/sqlite';
import { initDatabase } from '../lib/db/schema';
import type { Client } from '@libsql/client';

describe('Employee Creation, Listing and Bulk Import Verification', () => {
  let client: Client;
  let empRepo: EmployeeRepository;
  let clientRepo: ClientRepository;

  beforeEach(async () => {
    client = getDatabaseClient(':memory:');
    await initDatabase(client);
    empRepo = new EmployeeRepository(client);
    clientRepo = new ClientRepository(client);

    // Create a client company
    await clientRepo.create({
      id: 'test-client-1',
      code: 'PARHA-01',
      name: 'parhapur',
      contactPerson: 'Pradeep',
      phone: '9840000000',
      email: 'pradeep@example.com',
      status: 'active',
    });
  });

  it('1. should create employee with all fields, correct casing, and link to client', async () => {
    const created = await empRepo.create({
      employee_code: 'PAR-EMP-001',
      name: 'Ramesh Kumar',
      gender: 'Male', // should be lowercased to 'male'
      status: 'Active' as any, // should be lowercased to 'active'
      date_of_joining: '2026-01-01',
      designation: 'Security Officer',
      department: 'Security',
      mobile: '9840123456',
      pan: 'abcde1234f', // should be uppercased
      ifsc_code: 'hdfc0001234', // should be uppercased
      current_client_id: 'test-client-1',
      actual_gross_salary_paise: 2500000,
    });

    expect(created.id).toBeDefined();
    expect(created.employee_code).toBe('PAR-EMP-001');
    expect(created.gender).toBe('male');
    expect(created.status).toBe('active');
    expect(created.pan).toBe('ABCDE1234F');
    expect(created.ifsc_code).toBe('HDFC0001234');
    expect(created.current_client_name).toBe('parhapur');

    // Verify findById
    const found = await empRepo.findById(created.id);
    expect(found).not.toBeNull();
    expect(found?.name).toBe('Ramesh Kumar');

    // Verify client headcount updated
    const updatedClient = await clientRepo.findById('test-client-1');
    expect(updatedClient?.employee_count).toBe(1);
    expect(updatedClient?.active_employee_count).toBe(1);
  });

  it('2. should list employees by client and by id search', async () => {
    const emp = await empRepo.create({
      employee_code: 'PAR-EMP-002',
      name: 'Anitha Devi',
      gender: 'female',
      date_of_joining: '2026-02-01',
      designation: 'Supervisor',
      department: 'Operations',
      mobile: '9840123457',
      current_client_id: 'test-client-1',
    });

    // List by clientId
    const listRes = await empRepo.list({ clientId: 'test-client-1' });
    expect(listRes.total).toBe(1);
    expect(listRes.employees[0].name).toBe('Anitha Devi');

    // Search by exact ID
    const searchById = await empRepo.list({ search: emp.id });
    expect(searchById.total).toBe(1);
    expect(searchById.employees[0].id).toBe(emp.id);

    // Search by code
    const searchByCode = await empRepo.list({ search: 'PAR-EMP-002' });
    expect(searchByCode.total).toBe(1);
  });

  it('3. should update employee details and status cleanly', async () => {
    const emp = await empRepo.create({
      employee_code: 'PAR-EMP-003',
      name: 'Suresh Raina',
      gender: 'male',
      date_of_joining: '2026-03-01',
      designation: 'Guard',
      department: 'Security',
      mobile: '9840123458',
      current_client_id: 'test-client-1',
    });

    const updated = await empRepo.update(emp.id, {
      status: 'inactive' as any,
      designation: 'Senior Guard',
    });

    expect(updated.status).toBe('inactive');
    expect(updated.designation).toBe('Senior Guard');

    const updatedClient = await clientRepo.findById('test-client-1');
    expect(updatedClient?.employee_count).toBe(1);
    expect(updatedClient?.active_employee_count).toBe(0);
  });
});
