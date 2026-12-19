import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  CLIENT_MASTER_COLUMNS,
  parseEmployeeImportFile,
} from '../lib/excel/employeeImport';
import type { ClientRef } from '../lib/validations/import';

const CLIENTS: ClientRef[] = [
  { id: 'c_paharpur', code: 'CC-001', name: 'Paharpur', status: 'active' },
  { id: 'c_ashok', code: 'CC-002', name: 'Ashok Leyland', status: 'active' },
];

function makeXlsx(rows: unknown[][], sheetName = 'Sheet1'): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('Universal Multi-Client Employee Excel Import (Master_Data, Contractor 2017 & Custom)', () => {
  it('A. Master_Data.xlsx (36-column structure): detects columns, maps with high confidence, and previews all rows', async () => {
    const headers = [...CLIENT_MASTER_COLUMNS];
    const row1 = [
      1, 'EMP-001', 'OLD-01', 'Paharpur', 'K. Ramesh', 'Male', '1991-04-12', '2024-06-01',
      'K. Mani', '', 'Technician', 'Operations', 'Chennai', 'Active', '18500',
      '', '', '', '', '', 'ITI', '9840123456', 'ramesh@test.com', 'ABCDE1234F',
      '123456789012', 'O+', '12345678901', 'HDFC0001234', 'HDFC Bank',
      '3100123456', '100123456789', 'TN/MAS/001', 'Chennai 600001', 'Madurai', 'Ravi', 'OK',
    ];
    const buf = makeXlsx([headers, row1], 'Employee Master');
    const res = await parseEmployeeImportFile(buf, { clients: CLIENTS });

    expect(res.columnMappings.length).toBe(36);
    expect(res.columnMappings.filter((m) => m.confidence === 'high').length).toBeGreaterThanOrEqual(34);
    expect(res.totalRows).toBe(1);
    expect(res.errors).toHaveLength(0);
    expect(res.valid).toHaveLength(1);
    expect(res.valid[0].resolvedClient?.id).toBe('c_paharpur');
    expect(res.valid[0].data.employeeId).toBe('EMP-001');
  });

  it('B. Contractor Master Data Template-2017.xlsx (18-column structure): maps aliases, handles blank optional fields, and flags malformed dates per row', async () => {
    const contractorHeaders = [
      'S.No',
      'Emp.No',
      'Emp Name',
      'Organization\nName',
      'Area of Work',
      'Designation (if any)',
      'Date of Birth',
      'Date of Joining',
      'Mobile No',
      'PF.No',
      'ESI .no',
      'PAN',
      'Adhar No',
      'Blood Group',
      'Email',
      'Father Name',
      'Residential Address',
      'Remarks',
    ];

    const buf = makeXlsx([
      [''], // blank row above headers
      ['CONTRACTOR MASTER DATA TEMPLATE - 2017'],
      contractorHeaders,
      // Row 4: Valid contractor row with optional fields blank
      [
        1, 'AL-101', 'Suresh Babu', 'Ashok Leyland', 'Body Shop', 'Welder',
        '15/08/1990', '01.07.2017', 9840987654, 'TN/123/001', '3100998877',
        '', '', '', '', '', 'Ennore, Chennai', '',
      ],
      // Row 5: Malformed DOJ should flag ONLY Row 5 without rejecting Row 4
      [
        2, 'AL-102', 'Vijay Kumar', 'Ashok Leyland', 'Paint Shop', 'Painter',
        '', '31/02/2020', '9840112233', '', '', '', '', '', '', '', '', '',
      ],
    ]);

    const res = await parseEmployeeImportFile(buf, {
      clients: CLIENTS,
      defaultClientId: 'c_ashok',
    });

    expect(res.detectedHeaderRow).toBe(3);
    expect(res.columnMappings.length).toBe(18);

    const mapByHeader = new Map(res.columnMappings.map((m) => [m.excelHeader, m]));
    expect(mapByHeader.get('Emp.No')?.erpField).toBe('employeeId');
    expect(mapByHeader.get('Emp Name')?.erpField).toBe('name');
    expect(mapByHeader.get('Organization Name')?.erpField).toBe('companyName');
    expect(mapByHeader.get('Area of Work')?.erpField).toBe('department');
    expect(mapByHeader.get('Designation (if any)')?.erpField).toBe('designation');
    expect(mapByHeader.get('PF.No')?.erpField).toBe('pfNo');
    expect(mapByHeader.get('ESI .no')?.erpField).toBe('esiNo');
    expect(mapByHeader.get('Adhar No')?.erpField).toBe('aadharCard');

    // Row 4 valid, Row 5 flagged for malformed date
    expect(res.totalRows).toBe(2);
    expect(res.valid).toHaveLength(1);
    expect(res.valid[0].data.employeeId).toBe('AL-101');
    expect(res.valid[0].data.dob).toBe('1990-08-15');
    expect(res.valid[0].data.doj).toBe('2017-07-01');
    expect(res.valid[0].data.department).toBe('Body Shop');
    expect(res.valid[0].resolvedClient?.id).toBe('c_ashok');

    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].rowNumber).toBe(5);
    expect(res.errors[0].column).toBe('Date of Joining');
    expect(res.errors[0].actualValue).toBe('31/02/2020');
  });

  it('C. Third Custom Workbook (reordered headers, custom header names + manual override & company mismatch warning)', async () => {
    const customHeaders = [
      'Contact Number',
      'Worker Name',
      'Staff ID',
      'Date Joined',
      'Job Title',
      'Section',
      'Custom Org Field',
    ];
    const buf = makeXlsx([
      customHeaders,
      ['+91 9840555666', 'Anand Raj', '0045', '2025-02-01', 'Helper', 'Logistics', 'Paharpur'],
    ]);

    // User manually maps 'Custom Org Field' -> 'companyName' and selects target client 'Ashok Leyland'
    const res = await parseEmployeeImportFile(buf, {
      clients: CLIENTS,
      defaultClientId: 'c_ashok',
      customColumnMapping: {
        'Custom Org Field': 'companyName',
      },
    });

    expect(res.valid).toHaveLength(1);
    // Leading zeros preserved in Staff ID
    expect(res.valid[0].data.employeeId).toBe('0045');
    // Company mismatch warning flagged because file says 'Paharpur' while target is 'Ashok Leyland'
    expect(res.hasCompanyMismatch).toBe(true);
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0].type).toBe('company_mismatch');
    expect(res.warnings[0].actualValue).toBe('Paharpur');
  });

  it('D. Blank optional fields (Mobile, PAN, Bank Ac no) pass; non-empty invalid PAN flags with exact actualValue', async () => {
    const headers = [
      'Employee ID',
      'Company Name',
      'Employee Name',
      'DOJ',
      'Designation',
      'Department',
      'Mobile',
      'Pan No',
      'Bank Ac no',
    ];
    const buf = makeXlsx([
      headers,
      ['GE16229', 'Ashok Leyland', 'B.ANOTONY', 42826, 'HELPER', 'SCRAP YARD', '', '', ''],
      ['GE2826', 'Ashok Leyland', 'T.M.NAGARAJAN', 41365, 'SUPERVISOR', 'NON HOUSE KEEPING', '9840527873', 'AMEPN650K', '1234567890'],
    ]);

    const res = await parseEmployeeImportFile(buf, { clients: CLIENTS });
    expect(res.columnMappings.every((m) => Boolean(m.erpField))).toBe(true);
    expect(res.columnMappings.find((m) => m.excelHeader === 'Bank Ac no')?.erpField).toBe('bankAccountNo');
    expect(res.valid).toHaveLength(1);
    expect(res.valid[0].data.employeeId).toBe('GE16229');
    expect(res.valid[0].data.mobile).toBe('');
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].rowNumber).toBe(3);
    expect(res.errors[0].column).toBe('PAN No');
    expect(res.errors[0].actualValue).toBe('AMEPN650K');
  });
});
