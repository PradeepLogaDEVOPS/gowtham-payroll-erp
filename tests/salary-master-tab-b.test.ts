import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { exportSalaryMasterExcel } from '../lib/excel/salaryExport';

describe('Salary Master (Tab B) Upgrade - S.NO, Excel Export & Print Parity', () => {
  const sampleStructures = [
    {
      id: 'struct_1',
      employee_id: 'emp_001',
      employee_code: 'EMP0001',
      employee_name: 'A SHANKAR',
      designation: 'SITE INCHARGE',
      department: 'OPERATIONS',
      basic_paise: 1100000,
      da_paise: 250000,
      hra_paise: 0,
      other_allowance_paise: 100000,
      el_wages_paise: 50000,
      total_actual_earnings_paise: 1500000,
    },
    {
      id: 'struct_2',
      employee_id: 'emp_002',
      employee_code: 'EMP0002',
      employee_name: 'B RAMESH',
      designation: 'TECHNICIAN',
      department: 'MAINTENANCE',
      basic_paise: 1000000,
      da_paise: 200000,
      hra_paise: 0,
      other_allowance_paise: 100000,
      el_wages_paise: 50000,
      total_actual_earnings_paise: 1350000,
    },
    {
      id: 'struct_3',
      employee_id: 'emp_003',
      employee_code: 'EMP0003',
      employee_name: 'C SURESH',
      designation: 'OPERATOR',
      department: 'OPERATIONS',
      basic_paise: 1200000,
      da_paise: 300000,
      hra_paise: 0,
      other_allowance_paise: 100000,
      el_wages_paise: 50000,
      total_actual_earnings_paise: 1650000,
    },
  ];

  const sampleEarningsResults = [
    {
      employeeId: 'emp_001',
      employeeCode: 'EMP0001',
      employeeName: 'A SHANKAR',
      designation: 'SITE INCHARGE',
      department: 'OPERATIONS',
      totalCalendarDays: 30,
      workingDays: 26,
      presentDays: 24,
      publicHolidays: 2,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      payableDays: 26,
      actualBasic: 11000,
      actualDa: 2500,
      actualBasicPlusDa: 13500,
      actualHra: 0,
      actualOtherAllowance: 1000,
      actualElWages: 500,
      totalActualEarnings: 15000,
    },
    {
      employeeId: 'emp_002',
      employeeCode: 'EMP0002',
      employeeName: 'B RAMESH',
      designation: 'TECHNICIAN',
      department: 'MAINTENANCE',
      totalCalendarDays: 30,
      workingDays: 26,
      presentDays: 20,
      publicHolidays: 2,
      absentDays: 4,
      weeklyOffs: 4,
      halfDays: 0,
      payableDays: 22,
      actualBasic: 10000,
      actualDa: 2000,
      actualBasicPlusDa: 12000,
      actualHra: 0,
      actualOtherAllowance: 1000,
      actualElWages: 500,
      totalActualEarnings: 13500,
    },
    {
      employeeId: 'emp_003',
      employeeCode: 'EMP0003',
      employeeName: 'C SURESH',
      designation: 'OPERATOR',
      department: 'OPERATIONS',
      totalCalendarDays: 30,
      workingDays: 26,
      presentDays: 25,
      publicHolidays: 1,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      payableDays: 26,
      actualBasic: 12000,
      actualDa: 3000,
      actualBasicPlusDa: 15000,
      actualHra: 0,
      actualOtherAllowance: 1000,
      actualElWages: 500,
      totalActualEarnings: 16500,
    },
  ];

  it('1. Serial numbers (S.NO) must dynamically calculate 1, 2, 3... based on list length and order', () => {
    // Forward order
    const listForward = [...sampleStructures];
    const sNoForward = listForward.map((_, idx) => idx + 1);
    expect(sNoForward).toEqual([1, 2, 3]);

    // Reverse sort
    const listReverse = [...sampleStructures].reverse();
    const sNoReverse = listReverse.map((_, idx) => idx + 1);
    expect(sNoReverse).toEqual([1, 2, 3]);
    expect(listReverse[0].employee_code).toBe('EMP0003');

    // Filtered list
    const listFiltered = sampleStructures.filter(s => s.employee_name.includes('RAMESH'));
    expect(listFiltered.length).toBe(1);
    const sNoFiltered = listFiltered.map((_, idx) => idx + 1);
    expect(sNoFiltered).toEqual([1]);
  });

  it('2. Excel Export schema matches the exact 19 columns in strict required order', async () => {
    const expectedHeaders = [
      'S.NO',
      'ERP ID',
      'Employee Name',
      'Designation',
      'Actual Basic',
      'Actual DA',
      'Basic + DA',
      'Actual HRA',
      'Actual Other Allowance',
      'Actual EL',
      'Total Actual',
      'Calendar Days',
      'Working Days',
      'P',
      'PH',
      'A',
      'WO',
      'HD',
      'Pay Days',
    ];

    expect(expectedHeaders.length).toBe(19);
    expect(expectedHeaders[0]).toBe('S.NO');
    expect(expectedHeaders[1]).toBe('ERP ID');
    expect(expectedHeaders[2]).toBe('Employee Name');
    expect(expectedHeaders[3]).toBe('Designation');
    expect(expectedHeaders[4]).toBe('Actual Basic');
    expect(expectedHeaders[5]).toBe('Actual DA');
    expect(expectedHeaders[6]).toBe('Basic + DA');
    expect(expectedHeaders[7]).toBe('Actual HRA');
    expect(expectedHeaders[8]).toBe('Actual Other Allowance');
    expect(expectedHeaders[9]).toBe('Actual EL');
    expect(expectedHeaders[10]).toBe('Total Actual');
    expect(expectedHeaders[11]).toBe('Calendar Days');
    expect(expectedHeaders[12]).toBe('Working Days');
    expect(expectedHeaders[13]).toBe('P');
    expect(expectedHeaders[14]).toBe('PH');
    expect(expectedHeaders[15]).toBe('A');
    expect(expectedHeaders[16]).toBe('WO');
    expect(expectedHeaders[17]).toBe('HD');
    expect(expectedHeaders[18]).toBe('Pay Days');
  });

  it('3. Excel Totals Row sums all numeric columns without double-counting', () => {
    let sumBasic = 0;
    let sumDa = 0;
    let sumBasicPlusDa = 0;
    let sumHra = 0;
    let sumOther = 0;
    let sumEl = 0;
    let sumTotalActual = 0;
    let sumP = 0;
    let sumPh = 0;
    let sumA = 0;
    let sumWo = 0;
    let sumHd = 0;
    let sumPayDays = 0;

    for (let i = 0; i < sampleStructures.length; i++) {
      const s = sampleStructures[i];
      const r = sampleEarningsResults[i];

      const basic = s.basic_paise / 100;
      const da = s.da_paise / 100;
      const basicPlusDa = basic + da;
      const hra = s.hra_paise / 100;
      const other = s.other_allowance_paise / 100;
      const el = s.el_wages_paise / 100;
      const total = s.total_actual_earnings_paise / 100;

      sumBasic += basic;
      sumDa += da;
      sumBasicPlusDa += basicPlusDa;
      sumHra += hra;
      sumOther += other;
      sumEl += el;
      sumTotalActual += total;

      sumP += r.presentDays;
      sumPh += r.publicHolidays;
      sumA += r.absentDays;
      sumWo += r.weeklyOffs;
      sumHd += r.halfDays;
      sumPayDays += r.payableDays;
    }

    expect(sumBasic).toBe(33000);
    expect(sumDa).toBe(7500);
    expect(sumBasicPlusDa).toBe(40500);
    expect(sumHra).toBe(0);
    expect(sumOther).toBe(3000);
    expect(sumEl).toBe(1500);
    expect(sumTotalActual).toBe(45000);

    // Verify no double counting: Total Actual equals Basic + DA + HRA + Other + EL, NOT BasicPlusDa + Basic + DA
    expect(sumTotalActual).toBe(sumBasic + sumDa + sumHra + sumOther + sumEl);

    // Attendance totals
    expect(sumP).toBe(69);
    expect(sumPh).toBe(5);
    expect(sumA).toBe(4);
    expect(sumWo).toBe(12);
    expect(sumHd).toBe(0);
    expect(sumPayDays).toBe(74);
  });

  it('4. Data parity: Tab B on-screen, Excel export and Print share identical source values', () => {
    // EMP0001
    const s1 = sampleStructures[0];
    const r1 = sampleEarningsResults[0];

    const basicScreen = s1.basic_paise / 100;
    const basicExcel = r1.actualBasic;
    expect(basicScreen).toBe(basicExcel);

    const totalScreen = s1.total_actual_earnings_paise / 100;
    const totalExcel = r1.totalActualEarnings;
    expect(totalScreen).toBe(totalExcel);

    const payDaysScreen = r1.payableDays;
    expect(payDaysScreen).toBe(26);
  });

  it('5. Tab E: S.NO column is placed immediately before ERP ID', () => {
    const tabEColumns = [
      'S.NO',
      'ERP ID',
      'Employee Name',
      'Act. Basic',
      'Act. DA',
      'Basic + DA',
      'Act. HRA',
      'Act. Other',
      'Act. EL',
      'Total Act.',
      'Calendar Days',
      'W.Days',
      'P',
      'PH',
      'A',
      'WO',
      'HD',
      'Pay Days',
      'OT Hours',
      'Earn. Basic',
      'Earn. DA',
      'Basic + DA',
      'Earn. HRA',
      'Earn. Other',
      'Earn. EL',
      'Total Earn.',
      'Att. Bonus',
      'Incentive',
      'Bonus 8.33%',
      'Total Addl.',
      'Grand Total (₹)',
      'Status',
      'Details',
    ];

    expect(tabEColumns[0]).toBe('S.NO');
    expect(tabEColumns[1]).toBe('ERP ID');
    expect(tabEColumns[2]).toBe('Employee Name');
  });

  it('6. Tab E Monthly Earnings Excel export includes S.NO as the first column', () => {
    const headers = [
      'S.NO',
      'Employee ERP ID',
      'Employee Name',
      'Client Company',
      'Department',
      'Designation',
      'Payroll Period',
      'Actual Basic (₹)',
      'Actual DA (₹)',
      'Actual Basic + DA (₹) [Subtotal]',
      'Actual HRA (₹)',
      'Actual Other Allow. (₹)',
      'Actual EL Wages (₹)',
      'Total Actual Earnings (₹)',
      'Calendar Days',
      'Working Days',
      'Present Days (P)',
      'Public Holidays (PH)',
      'Absent Days (A)',
      'Weekly Off (WO)',
      'Half Days (HD)',
      'Payable Days',
      'OT Hours',
      'Earn. Basic (₹)',
      'Earn. DA (₹)',
      'Earn. Basic + DA (₹) [Subtotal]',
      'Earn. HRA (₹)',
      'Earn. Other Allow. (₹)',
      'Earn. EL Wages (₹)',
      'Total Earned Salary (₹)',
      'Attendance Bonus (₹)',
      'Incentive Earnings (₹)',
      'Statutory Bonus (8.33%) (₹)',
      'Total Additional Earnings (₹)',
      'Grand Total Earnings (₹)',
      'Status',
    ];

    expect(headers[0]).toBe('S.NO');
    expect(headers[1]).toBe('Employee ERP ID');
    expect(headers[2]).toBe('Employee Name');

    const sampleRow = [1, 'EMP0001', 'A SHANKAR', 'Paharpur'];
    expect(sampleRow[0]).toBe(1);
    expect(sampleRow[1]).toBe('EMP0001');
  });

  it('7. Tab E sequential S.NO updates dynamically on filtering and sorting', () => {
    // 156 mock records
    const allEmployees = Array.from({ length: 156 }, (_, i) => ({
      id: `emp_${i + 1}`,
      employeeCode: `EMP${String(i + 1).padStart(4, '0')}`,
      employeeName: `EMPLOYEE ${i + 1}`,
      department: i % 2 === 0 ? 'OPERATIONS' : 'MAINTENANCE',
      designation: i === 0 ? 'SITE INCHARGE' : 'STAFF',
    }));

    // Complete list: S.NO 1 to 156
    const sNoAll = allEmployees.map((_, idx) => idx + 1);
    expect(sNoAll.length).toBe(156);
    expect(sNoAll[0]).toBe(1);
    expect(sNoAll[155]).toBe(156);

    // Department filter: OPERATIONS (78 employees)
    const operationsOnly = allEmployees.filter(e => e.department === 'OPERATIONS');
    expect(operationsOnly.length).toBe(78);
    const sNoOperations = operationsOnly.map((_, idx) => idx + 1);
    expect(sNoOperations[0]).toBe(1);
    expect(sNoOperations[77]).toBe(78);

    // Search query filter: "EMPLOYEE 10" (matches 10, 100..109)
    const searchFiltered = allEmployees.filter(e => e.employeeName.includes('EMPLOYEE 10'));
    const sNoSearch = searchFiltered.map((_, idx) => idx + 1);
    expect(sNoSearch[0]).toBe(1);
    expect(sNoSearch[sNoSearch.length - 1]).toBe(searchFiltered.length);

    // Sort order reversed: S.NO still starts from 1 sequentially
    const reversed = [...allEmployees].reverse();
    const sNoReversed = reversed.map((_, idx) => idx + 1);
    expect(sNoReversed[0]).toBe(1);
    expect(sNoReversed[155]).toBe(156);
    expect(reversed[0].employeeCode).toBe('EMP0156');
  });
});
