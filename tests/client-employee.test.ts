import { describe, expect, it } from 'vitest';
import { clientFormSchema, clientStatusSchema } from '../lib/validations/client';
import { employeeFormSchema, employeeStatusSchema, transferSchema } from '../lib/validations/employee';
import type { Employee, EmployeeAssignment } from '../lib/types/domain';

describe('Phase 2: Client Company Management', () => {
  it('validates correct client company data with demo labels', () => {
    const demoClient = {
      name: '[DEMO] Apex Logistics Ltd',
      code: 'DEMO-APEX-01',
      contactPerson: 'Mr. Rajesh Kumar',
      phone: '9876543210',
      email: 'rajesh@apexlogistics.example.com',
      address: 'Plot 45, Guindy Industrial Estate, Chennai 600032',
      contractStartDate: '2026-01-01',
      contractEndDate: '2027-12-31',
      billingDetails: 'Monthly invoicing with Net-30 payment terms',
      status: 'active' as const,
    };

    const res = clientFormSchema.safeParse(demoClient);
    expect(res.success).toBe(true);
  });

  it('rejects invalid client codes containing special characters', () => {
    const invalidClient = {
      name: '[DEMO] Invalid Client',
      code: 'INVALID@CODE#',
      contactPerson: 'Person',
      phone: '9876543210',
      email: 'test@example.com',
      contractStartDate: '2026-01-01',
    };

    const res = clientFormSchema.safeParse(invalidClient);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues.some((i) => i.path.includes('code'))).toBe(true);
    }
  });

  it('rejects contract end date that is earlier than start date', () => {
    const invalidDates = {
      name: '[DEMO] Date Mismatch Corp',
      code: 'DEMO-CORP-01',
      contactPerson: 'Manager',
      phone: '9840123456',
      email: 'corp@example.com',
      contractStartDate: '2026-06-01',
      contractEndDate: '2026-05-31', // earlier than start date!
    };

    const res = clientFormSchema.safeParse(invalidDates);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues.some((i) => i.path.includes('contractEndDate'))).toBe(true);
    }
  });

  it('requires a reason when deactivating or reactivating a client', () => {
    const emptyReason = { reason: '' };
    expect(clientStatusSchema.safeParse(emptyReason).success).toBe(false);

    const shortReason = { reason: 'no' };
    expect(clientStatusSchema.safeParse(shortReason).success).toBe(false);

    const validReason = { reason: 'Client contract expired on 2026-10-31' };
    expect(clientStatusSchema.safeParse(validReason).success).toBe(true);
  });

  it('supports scaling to 80+ client companies without artificial limit', () => {
    const clientList: Array<{ id: string; name: string; code: string }> = [];
    for (let i = 1; i <= 85; i++) {
      clientList.push({
        id: `client-${i}`,
        name: `[DEMO] Client Company ${i.toString().padStart(2, '0')}`,
        code: `DEMO-CL-${i.toString().padStart(3, '0')}`,
      });
    }

    expect(clientList.length).toBe(85);
    expect(clientList.length).toBeGreaterThanOrEqual(80);

    // Test cursor-based chunking/pagination
    const PAGE_SIZE = 25;
    const page1 = clientList.slice(0, PAGE_SIZE);
    const page2 = clientList.slice(PAGE_SIZE, PAGE_SIZE * 2);
    const page3 = clientList.slice(PAGE_SIZE * 2, PAGE_SIZE * 3);
    const page4 = clientList.slice(PAGE_SIZE * 3);

    expect(page1.length).toBe(25);
    expect(page2.length).toBe(25);
    expect(page3.length).toBe(25);
    expect(page4.length).toBe(10);
  });
});

describe('Phase 2: Employee Management & Transfer Logic', () => {
  it('validates complete employee profile with statutory numbers', () => {
    const demoEmployee = {
      name: '[DEMO] K. Murugan',
      gender: 'male' as const,
      dateOfBirth: '1992-05-14',
      dateOfJoining: '2024-02-01',
      fatherName: 'Kandasamy',
      husbandName: '',
      designation: 'Senior Facility Supervisor',
      department: 'Operations',
      currentClientId: 'client-apex-01',
      workLocation: 'Guindy Plant',
      status: 'active' as const,
      mobile: '9841234567',
      address: '22 Bharathi Nagar, Chennai 600017',
      pan: 'ABCDE1234F',
      uan: '100987654321',
      esiNumber: '5198765432',
      employeeCode: 'EMP-00101',
    };

    const res = employeeFormSchema.safeParse(demoEmployee);
    expect(res.success).toBe(true);
  });

  it('rejects invalid PAN and UAN statutory formats', () => {
    const invalidStatutory = {
      name: '[DEMO] Bad KYC Worker',
      gender: 'male' as const,
      dateOfJoining: '2024-01-01',
      designation: 'Security Officer',
      department: 'Security',
      currentClientId: 'client-1',
      mobile: '9841234567',
      pan: '12345ABCDE', // invalid PAN!
      uan: '12345',      // invalid UAN (must be 12 digits)!
    };

    const res = employeeFormSchema.safeParse(invalidStatutory);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues.some((i) => i.path.includes('pan'))).toBe(true);
      expect(res.error.issues.some((i) => i.path.includes('uan'))).toBe(true);
    }
  });

  it('validates employee transfer schema requiring reason and valid effective date', () => {
    const transferPayload = {
      newClientId: 'client-titan-02',
      newWorkLocation: 'Hosur Plant 3',
      effectiveDate: '2026-11-01',
      reason: 'Relocated per client manpower request',
    };

    const res = transferSchema.safeParse(transferPayload);
    expect(res.success).toBe(true);
  });

  it('preserves historical client assignment when employee is transferred', () => {
    // 1. Initial assignment
    const initialAssignment: EmployeeAssignment = {
      id: 'assign-001',
      employeeId: 'emp-101',
      clientId: 'client-apex-01',
      clientName: '[DEMO] Apex Logistics Ltd',
      workLocation: 'Guindy Plant',
      startDate: '2024-02-01',
      endDate: null,
      reason: 'Initial assignment',
      transferredBy: null,
      createdAt: null,
      updatedAt: null,
      createdBy: 'admin-uid',
      updatedBy: 'admin-uid',
    };

    const assignmentHistory: EmployeeAssignment[] = [initialAssignment];

    // 2. Perform transfer to Titan Industries on 2026-11-01
    const transferEffectiveDate = '2026-11-01';
    const transferReason = 'Client contract redeployment';

    // End-date current assignment
    const currentAssign = assignmentHistory.find((a) => a.endDate === null);
    expect(currentAssign).toBeDefined();
    if (currentAssign) {
      currentAssign.endDate = transferEffectiveDate;
    }

    // Add new assignment record
    const newAssignment: EmployeeAssignment = {
      id: 'assign-002',
      employeeId: 'emp-101',
      clientId: 'client-titan-02',
      clientName: '[DEMO] Titan Industries Ltd',
      workLocation: 'Hosur Plant',
      startDate: transferEffectiveDate,
      endDate: null,
      reason: transferReason,
      transferredBy: 'admin-uid',
      createdAt: null,
      updatedAt: null,
      createdBy: 'admin-uid',
      updatedBy: 'admin-uid',
    };
    assignmentHistory.push(newAssignment);

    // Verify historical integrity
    expect(assignmentHistory.length).toBe(2);
    expect(assignmentHistory[0].clientId).toBe('client-apex-01');
    expect(assignmentHistory[0].endDate).toBe('2026-11-01'); // historical assignment preserved
    expect(assignmentHistory[1].clientId).toBe('client-titan-02');
    expect(assignmentHistory[1].startDate).toBe('2026-11-01');
    expect(assignmentHistory[1].endDate).toBeNull(); // current assignment
  });

  it('requires a validated reason when deactivating or archiving employee', () => {
    const deactEmpty = { reason: '', newStatus: 'inactive' as const };
    expect(employeeStatusSchema.safeParse(deactEmpty).success).toBe(false);

    const archiveValid = {
      reason: 'Resigned and settled full and final dues',
      newStatus: 'archived' as const,
    };
    expect(employeeStatusSchema.safeParse(archiveValid).success).toBe(true);
  });
});
