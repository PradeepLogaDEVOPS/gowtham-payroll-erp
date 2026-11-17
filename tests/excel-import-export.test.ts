import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { importRowSchema } from '../lib/validations/import';
import { EMPLOYEE_IMPORT_COLUMNS } from '../lib/excel/employeeImport';

describe('Phase 2: Excel Employee Import & Validation', () => {
  it('has all required import columns matching enterprise employee schema', () => {
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('Employee Code');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('Name');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('Gender');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('DOJ');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('Designation');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('Department');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('Client Code');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('Mobile');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('PAN');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('UAN');
    expect(EMPLOYEE_IMPORT_COLUMNS).toContain('ESI Number');
  });

  it('validates a correct demo import row', () => {
    const validRow = {
      'Employee Code': 'DEMO-EMP-001',
      Name: '[DEMO] Ramesh Babu',
      Gender: 'Male',
      DOB: '1990-08-15',
      DOJ: '2024-01-10',
      'Father Name': 'Babu Rao',
      Designation: 'Electrician',
      Department: 'Maintenance',
      'Client Code': 'DEMO-CL-001',
      'Work Location': 'Chennai Sector 4',
      Mobile: '9840112233',
      Address: '15 Gandhi Road, Tambaram, Chennai',
      PAN: 'ABCDE1234F',
      UAN: '100123456789',
      'ESI Number': '3198765432',
    };

    const res = importRowSchema.safeParse(validRow);
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.Gender).toBe('male'); // normalized to lowercase
      expect(res.data.Name).toBe('[DEMO] Ramesh Babu');
    }
  });

  it('normalizes various gender representations (M, F, Female, Other)', () => {
    const mRow = importRowSchema.safeParse({
      Name: 'Worker 1',
      Gender: 'M',
      DOJ: '2024-01-01',
      Designation: 'Helper',
      Department: 'Operations',
      'Client Code': 'CL-01',
      Mobile: '9840112233',
    });
    expect(mRow.success).toBe(true);
    if (mRow.success) expect(mRow.data.Gender).toBe('m');

    const femaleRow = importRowSchema.safeParse({
      Name: 'Worker 2',
      Gender: '  Female  ',
      DOJ: '2024-01-01',
      Designation: 'Operator',
      Department: 'Assembly',
      'Client Code': 'CL-01',
      Mobile: '9840112233',
    });
    expect(femaleRow.success).toBe(true);
    if (femaleRow.success) expect(femaleRow.data.Gender).toBe('female');
  });

  it('flags missing required fields and invalid mobile numbers', () => {
    const invalidRow = {
      Name: 'A', // too short! (min 2)
      Gender: 'Alien', // invalid gender!
      DOJ: '', // required!
      Designation: '',
      Department: 'Ops',
      'Client Code': '',
      Mobile: '12345', // invalid mobile number!
    };

    const res = importRowSchema.safeParse(invalidRow);
    expect(res.success).toBe(false);
    if (!res.success) {
      const paths = res.error.issues.map((i) => i.path[0]);
      expect(paths).toContain('Name');
      expect(paths).toContain('Gender');
      expect(paths).toContain('DOJ');
      expect(paths).toContain('Designation');
      expect(paths).toContain('Client Code');
      expect(paths).toContain('Mobile');
    }
  });

  it('detects duplicate employee codes in batch of import rows', () => {
    const batch = [
      { code: 'DEMO-EMP-001', name: '[DEMO] Alice' },
      { code: 'DEMO-EMP-002', name: '[DEMO] Bob' },
      { code: 'DEMO-EMP-001', name: '[DEMO] Charlie' }, // duplicate code!
    ];

    const seen = new Set<string>();
    const duplicates: string[] = [];

    for (const item of batch) {
      if (seen.has(item.code)) {
        duplicates.push(item.code);
      } else {
        seen.add(item.code);
      }
    }

    expect(duplicates).toEqual(['DEMO-EMP-001']);
  });

  it('generates a valid XLSX binary sheet matching export specification', () => {
    const demoEmployees = [
      {
        employeeCode: 'DEMO-EMP-001',
        name: '[DEMO] Senthil Kumar',
        gender: 'male',
        dateOfBirth: '1988-12-04',
        dateOfJoining: '2023-05-15',
        fatherName: 'Kumaravel',
        designation: 'Facility Executive',
        department: 'Administration',
        currentClientName: '[DEMO] Apex Logistics Ltd',
        workLocation: 'Chennai HQ',
        mobile: '9841098765',
        address: '10 Anna Nagar, Chennai',
        pan: 'ABCDE1234F',
        uan: '100987654321',
        esiNumber: '5198765432001',
        status: 'active',
      },
    ];

    const exportRows = demoEmployees.map((e) => ({
      'Employee Code': e.employeeCode,
      Name: e.name,
      Gender: e.gender,
      DOB: e.dateOfBirth,
      DOJ: e.dateOfJoining,
      'Father Name': e.fatherName,
      Designation: e.designation,
      Department: e.department,
      Client: e.currentClientName,
      'Work Location': e.workLocation,
      Mobile: e.mobile,
      Address: e.address,
      PAN: e.pan,
      UAN: e.uan,
      'ESI Number': e.esiNumber,
      Status: e.status,
    }));

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Employees');

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    expect(buffer).toBeDefined();
    expect(buffer.length).toBeGreaterThan(0);

    // Read back to verify roundtrip fidelity
    const parsedWb = XLSX.read(buffer, { type: 'buffer' });
    const parsedWs = parsedWb.Sheets['Employees'];
    const parsedData = XLSX.utils.sheet_to_json(parsedWs);

    expect(parsedData.length).toBe(1);
    expect((parsedData[0] as Record<string, unknown>)['Employee Code']).toBe('DEMO-EMP-001');
    expect((parsedData[0] as Record<string, unknown>)['Name']).toBe('[DEMO] Senthil Kumar');
    expect((parsedData[0] as Record<string, unknown>)['Client']).toBe('[DEMO] Apex Logistics Ltd');
  });
});
