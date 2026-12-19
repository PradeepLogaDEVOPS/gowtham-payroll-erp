import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  generateEmployeeTemplate,
  generateImportErrorsExcel,
  parseEmployeeImportFile,
} from '../lib/excel/employeeImport';
import {
  normalizeExcelDate,
  normalizeIndianMobile,
  resolveClientCompany,
  type ClientRef,
} from '../lib/validations/import';

const TEST_CLIENTS: ClientRef[] = [
  {
    id: 'comp_paharpur',
    code: 'CC-001',
    name: 'Paharpur',
    status: 'active',
  },
  {
    id: 'comp_ashok',
    code: 'CC-002',
    name: 'Ashok Leyland',
    status: 'active',
  },
  {
    id: 'comp_inactive',
    code: 'CC-003',
    name: 'Inactive Client Ltd',
    status: 'inactive',
  },
];

function makeWorkbookBuffer(sheets: Array<{ name: string; rows: unknown[][] }>): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  const u8 = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return u8;
}

describe('Employee Excel Import & Multi-Client Mapping Suite', () => {
  it('1. Standard template generates and parses cleanly without errors', async () => {
    const blob = await generateEmployeeTemplate({
      clientCode: 'CC-002',
      companyName: 'Ashok Leyland',
    });
    const buf = await blob.arrayBuffer();
    const res = await parseEmployeeImportFile(buf, { clients: TEST_CLIENTS });

    expect(res.totalRows).toBe(1);
    expect(res.errors).toHaveLength(0);
    expect(res.valid).toHaveLength(1);
    expect(res.valid[0].resolvedClient?.id).toBe('comp_ashok');
    expect(res.valid[0].resolvedClient?.code).toBe('CC-002');
  });

  it('2. Contractor Master Data Template style: title banner rows, blank rows, extra columns, and 121 rows parse with 0 errors', async () => {
    const rows: unknown[][] = [
      ['GOWTHAM ENTERPRISES - CONTRACTOR MASTER DATA TEMPLATE 2017'],
      [''],
      ['Generated for Client Onboarding', '', 'Confidential'],
      [
        'Sl. No.',
        'Emp. ID',
        'Old Code',
        'Client Code',
        'Company Name',
        'Contractor Name',
        'Gender',
        'D.O.B',
        'D.O.J',
        'Designation',
        'Dept.',
        'Mob. No.',
        'Extra Blank Column',
        'Remarks',
      ],
    ];

    for (let i = 1; i <= 121; i++) {
      const isAshok = i > 60;
      rows.push([
        i,
        `AL-2017-${String(i).padStart(3, '0')}`,
        `OLD-${i}`,
        isAshok ? 'CC-002' : 'CC-001',
        isAshok ? 'Ashok Leyland' : 'Paharpur',
        `Employee Worker ${i}`,
        i % 5 === 0 ? '' : 'Male', // Blank gender allowed (optional)
        '15-05-1990',
        '01-Aug-2017',
        'Technician',
        'Operations',
        9840100000 + i, // numeric mobile
        '',
        'Contractor Master 2017',
      ]);
      if (i % 40 === 0) {
        rows.push(['', '', '', '', '', '', '', '', '', '', '', '', '', '']); // Blank row interspersed
      }
    }

    const buf = makeWorkbookBuffer([
      { name: 'Instructions', rows: [['Please fill sheet 2']] },
      { name: 'Contractor Master', rows },
    ]);

    const res = await parseEmployeeImportFile(buf, { clients: TEST_CLIENTS });

    expect(res.detectedSheetName).toBe('Contractor Master');
    expect(res.detectedHeaderRow).toBe(4);
    expect(res.totalRows).toBe(121);
    expect(res.errors).toHaveLength(0);
    expect(res.valid).toHaveLength(121);

    const paharpurCount = res.valid.filter((v) => v.resolvedClient?.id === 'comp_paharpur').length;
    const ashokCount = res.valid.filter((v) => v.resolvedClient?.id === 'comp_ashok').length;
    expect(paharpurCount).toBe(60);
    expect(ashokCount).toBe(61);
  });

  it('3. Multi-client mapping: never defaults unmatched/unknown companies to clients[0]', async () => {
    const buf = makeWorkbookBuffer([
      {
        name: 'Employees',
        rows: [
          ['Employee Name', 'DOJ', 'Designation', 'Department', 'Client Code', 'Company Name', 'Mobile'],
          ['Valid Ashok', '2025-01-10', 'Fitter', 'Maint', 'CC-002', '', '9840123456'],
          ['Valid By Name', '2025-01-10', 'Fitter', 'Maint', '', 'Ashok Leyland', '9840123457'],
          ['Unknown Company', '2025-01-10', 'Fitter', 'Maint', 'CC-999', 'Unknown Co', '9840123458'],
          ['Conflicting Code/Name', '2025-01-10', 'Fitter', 'Maint', 'CC-002', 'Paharpur', '9840123459'],
          ['Inactive Client', '2025-01-10', 'Fitter', 'Maint', 'CC-003', '', '9840123460'],
        ],
      },
    ]);

    const res = await parseEmployeeImportFile(buf, { clients: TEST_CLIENTS });
    expect(res.valid).toHaveLength(2);
    expect(res.valid.every((v) => v.resolvedClient?.id === 'comp_ashok')).toBe(true);
    expect(res.errors).toHaveLength(3);
    expect(res.errors[0].message).toContain('Unknown Client Code "CC-999"');
    expect(res.errors[1].message).toContain('Conflicting company values');
    expect(res.errors[2].message).toContain('inactive');
  });

  it('4. Selected default client is used ONLY when row omits company and conflicts are rejected', () => {
    const okDefault = resolveClientCompany({}, TEST_CLIENTS, 'comp_ashok');
    expect(okDefault.ok).toBe(true);
    expect(okDefault.client?.id).toBe('comp_ashok');
    expect(okDefault.source).toBe('selected_default');

    const conflict = resolveClientCompany({ clientCode: 'CC-001' }, TEST_CLIENTS, 'comp_ashok');
    expect(conflict.ok).toBe(false);
    expect(conflict.error).toContain('Client mismatch');
  });

  it('5. Normalizes Excel date serials, DD/MM/YYYY, DD-MMM-YYYY, and rejects invalid dates', () => {
    expect(normalizeExcelDate(42950)).toEqual({ value: '2017-08-03', valid: true });
    expect(normalizeExcelDate('15/08/2017')).toEqual({ value: '2017-08-15', valid: true });
    expect(normalizeExcelDate('05-Jan-2025')).toEqual({ value: '2025-01-05', valid: true });
    expect(normalizeExcelDate('2025-02-10')).toEqual({ value: '2025-02-10', valid: true });
    expect(normalizeExcelDate('31-02-2025').valid).toBe(false);
  });

  it('6. Normalizes mobile numbers stored as text, numeric, scientific notation, +91, and 0-prefixed', () => {
    expect(normalizeIndianMobile(9840123456)).toBe('9840123456');
    expect(normalizeIndianMobile('+91 98401 23456')).toBe('9840123456');
    expect(normalizeIndianMobile('09840123456')).toBe('9840123456');
    expect(normalizeIndianMobile('9.84012E+09')).toMatch(/^984012/);
  });

  it('7. Excel source Employee IDs: blank or duplicate source IDs still generate unique client-based ERP IDs', async () => {
    const buf = makeWorkbookBuffer([
      {
        name: 'Employees',
        rows: [
          ['ERP Employee ID', 'Employee Name', 'DOJ', 'Designation', 'Department', 'Client Code', 'Mobile'],
          ['EMP-100', 'Worker One', '2025-01-10', 'Fitter', 'Maint', 'CC-002', '9840123456'],
          ['EMP-100', 'Worker Two (Dup Source ID)', '2025-01-10', 'Fitter', 'Maint', 'CC-002', '9840123457'],
          ['', 'Worker Three (Blank Source ID)', '2025-01-10', 'Fitter', 'Maint', 'CC-002', '9840123458'],
        ],
      },
    ]);

    const res = await parseEmployeeImportFile(buf, {
      clients: TEST_CLIENTS,
      existingEmployees: [
        { employee_code: 'ASE001', old_code: 'EMP-100', name: 'Existing Same Client', current_client_id: 'comp_ashok', current_client_name: 'Ashok Leyland' },
      ],
    });

    expect(res.errors).toHaveLength(0);
    expect(res.valid).toHaveLength(3);
    expect(res.valid.map((v) => v.previewErpId)).toEqual(['ASE002', 'ASE003', 'ASE004']);
    expect(res.valid[0].externalEmployeeId).toBe('EMP-100');
    expect(res.valid[2].externalEmployeeId).toBeUndefined();
  });

  it('8. Missing mandatory fields report exact Excel row numbers, column names, and generates Error Excel', async () => {
    const buf = makeWorkbookBuffer([
      {
        name: 'Employees',
        rows: [
          ['Employee Name', 'DOJ', 'Designation', 'Department', 'Client Code', 'Mobile'],
          ['A', '', '', 'Ops', 'CC-001', '12345'],
        ],
      },
    ]);

    const res = await parseEmployeeImportFile(buf, { clients: TEST_CLIENTS });
    expect(res.valid).toHaveLength(0);
    expect(res.errors.length).toBeGreaterThanOrEqual(4);
    expect(res.errors.every((e) => e.rowNumber === 2)).toBe(true);
    expect(res.errors.every((e) => Boolean(e.suggestion))).toBe(true);

    const errBlob = await generateImportErrorsExcel(res.errors);
    const errWb = XLSX.read(await errBlob.arrayBuffer(), { type: 'array' });
    expect(errWb.SheetNames).toContain('Import Errors');
    const errRows = XLSX.utils.sheet_to_json(errWb.Sheets['Import Errors']) as Array<Record<string, any>>;
    expect(errRows.length).toBe(res.errors.length);
    expect(errRows[0]['Original Row #']).toBe(2);
    expect(errRows[0]['Error Description']).toBeTruthy();
    expect(errRows[0]['Suggested Correction']).toBeTruthy();
  });
});
