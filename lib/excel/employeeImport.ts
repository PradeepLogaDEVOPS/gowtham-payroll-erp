import type { ParsedImportRow, RowImportError } from '@/lib/validations/import';
import { importRowSchema, CLIENT_MASTER_COLUMNS } from '@/lib/validations/import';

export { CLIENT_MASTER_COLUMNS };

// Column list supporting both enterprise legacy schema and exact client master fields
export const EMPLOYEE_IMPORT_COLUMNS = [
  'Employee Code',
  'Name',
  'Gender',
  'DOB',
  'DOJ',
  'Father Name',
  'Designation',
  'Department',
  'Client Code',
  'Work Location',
  'Mobile',
  'Address',
  'PAN',
  'UAN',
  'ESI Number',
  ...CLIENT_MASTER_COLUMNS,
] as const;

/**
 * Generate a downloadable Excel template ArrayBuffer with all 36 client master headers.
 */
export async function generateEmployeeTemplate(): Promise<Blob> {
  const XLSX = await import('xlsx');

  const sampleRow = [
    1,                                // Sl No
    'GE-EMP-0001',                    // Employee ID
    'OLD-101',                        // OLD CODE
    'Apex Logistics Parks Pvt Ltd',   // Company Name
    'M. Rajesh Kumar',                // Employee Name
    'Male',                           // Gender
    '1992-05-14',                     // DOB
    '2025-01-05',                     // DOJ
    'Madhavan K',                     // Father Name
    '',                               // Husband Name
    'Facility Supervisor',            // Designation
    'Operations',                     // Department
    'Chennai Guindy',                 // Location
    'Active',                         // Status
    '25000',                          // Actual Gross Salary / Rate
    '',                               // Notice Given Date
    '',                               // Spot Resignation Letter Date
    '',                               // Relieving Date
    '1 Year 3 Months',                // Year And Month Completed
    '',                               // Reason For Leaving
    'Diploma in Electrical',          // Qualification
    '9840123456',                     // Mobile
    'rajesh.kumar@example.com',       // Email
    'ABCDE1234F',                     // PAN No
    '987654321012',                   // AADHAR CARD
    'O+',                             // Blood Group
    '918273645012',                   // Bank Account No
    'HDFC0001234',                    // IFSC Code
    'HDFC Bank',                      // Bank Name
    '31009876540001001',              // ESI No
    '100987654321',                   // UAN No
    'TN/MAS/1009876/0001',            // PF No
    '12, South Usman Rd, T. Nagar, Chennai 600017', // Present Address
    '45, Native Street, Madurai 625001',            // Permanent Address
    'K. Sundaram (Operations Manager)',             // Reporting Head
    'Initial master data migration',                // Remarks
  ];

  const ws = XLSX.utils.aoa_to_sheet([
    [...CLIENT_MASTER_COLUMNS],
    sampleRow,
  ]);

  // Set column widths
  ws['!cols'] = CLIENT_MASTER_COLUMNS.map(() => ({ wch: 22 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Employee Master');

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * Parse an uploaded Excel/CSV file and validate each row against the 36 fields.
 */
export async function parseEmployeeImportFile(file: File): Promise<{
  valid: ParsedImportRow[];
  errors: RowImportError[];
  totalRows: number;
}> {
  const XLSX = await import('xlsx');

  const arrayBuffer = await file.arrayBuffer();
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const raw: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, {
    defval: '',
  });

  const valid: ParsedImportRow[] = [];
  const errors: RowImportError[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const rowNum = i + 2; // 1-indexed (row 1 = header)
    const row = raw[i] as Record<string, unknown>;

    // Normalise cell values to strings or appropriate types
    const normalised: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(row)) {
      if (val === null || val === undefined) {
        normalised[key.trim()] = '';
      } else if (val instanceof Date) {
        normalised[key.trim()] = val.toISOString().split('T')[0];
      } else {
        normalised[key.trim()] = String(val).trim();
      }
    }

    // Check in-file duplicate Employee ID / Code
    const empId =
      String(normalised['Employee ID'] || normalised['Employee Code'] || '').trim().toUpperCase();
    if (empId && seenIds.has(empId)) {
      errors.push({
        rowNumber: rowNum,
        column: 'Employee ID',
        message: `Duplicate Employee ID "${empId}" within this file.`,
      });
      continue;
    }
    if (empId) seenIds.add(empId);

    const result = importRowSchema.safeParse(normalised);
    if (!result.success) {
      for (const issue of result.error.issues) {
        errors.push({
          rowNumber: rowNum,
          column: String(issue.path[0] ?? 'Field'),
          message: issue.message,
        });
      }
    } else {
      valid.push({ rowNumber: rowNum, data: result.data });
    }
  }

  return { valid, errors, totalRows: raw.length };
}

/**
 * Export a list of employees to an Excel file with all 36 exact client headers.
 */
export async function exportEmployeesToExcel(
  employees: Array<Record<string, any>>,
  filename = 'Employee_Master_Export.xlsx'
): Promise<void> {
  const XLSX = await import('xlsx');

  const rows = employees.map((e, index) => {
    const slNo = e.slNo || index + 1;
    const employeeId = e.employeeId || e.employeeCode || '';
    const companyName = e.currentClientName || e.companyName || '';
    const location = e.location || e.workLocation || '';
    const pan = e.panNo || e.pan || '';
    const aadhar = e.aadharCard || '';
    const bankAccount = e.bankAccountNo || e.bank?.accountNumberLast4 || '';
    const ifsc = e.ifscCode || e.bank?.ifsc || '';
    const bankName = e.bankName || e.bank?.bankName || '';
    const esi = e.esiNo || e.esiNumber || '';
    const uan = e.uanNo || e.uan || '';
    const pf = e.pfNo || '';
    const presentAddr = e.presentAddress || e.address || '';
    const permanentAddr = e.permanentAddress || e.address || '';

    return {
      'Sl No': slNo,
      'Employee ID': employeeId,
      'OLD CODE': e.oldCode || '',
      'Company Name': companyName,
      'Employee Name': e.name || '',
      Gender: e.gender ? (String(e.gender).charAt(0).toUpperCase() + String(e.gender).slice(1)) : '',
      DOB: e.dob || e.dateOfBirth || '',
      DOJ: e.doj || e.dateOfJoining || '',
      'Father Name': e.fatherName || '',
      'Husband Name': e.husbandName || '',
      Designation: e.designation || '',
      Department: e.department || '',
      Location: location,
      Status: e.status ? (String(e.status).charAt(0).toUpperCase() + String(e.status).slice(1)) : 'Active',
      'Actual Gross Salary / Rate': e.actualGrossSalary || '',
      'Notice Given Date': e.noticeGivenDate || '',
      'Spot Resignation Letter Date': e.spotResignationDate || '',
      'Relieving Date': e.relievingDate || '',
      'Year And Month Completed': e.yearAndMonthCompleted || '',
      'Reason For Leaving': e.reasonForLeaving || '',
      Qualification: e.qualification || '',
      Mobile: e.mobile || '',
      Email: e.email || '',
      'PAN No': pan,
      'AADHAR CARD': aadhar,
      'Blood Group': e.bloodGroup || '',
      'Bank Account No': bankAccount,
      'IFSC Code': ifsc,
      'Bank Name': bankName,
      'ESI No': esi,
      'UAN No': uan,
      'PF No': pf,
      'Present Address': presentAddr,
      'Permanent Address': permanentAddr,
      'Reporting Head': e.reportingHead || '',
      Remarks: e.remarks || '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows, { header: [...CLIENT_MASTER_COLUMNS] });
  ws['!cols'] = CLIENT_MASTER_COLUMNS.map(() => ({ wch: 22 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Employee Master');
  XLSX.writeFile(wb, filename);
}
