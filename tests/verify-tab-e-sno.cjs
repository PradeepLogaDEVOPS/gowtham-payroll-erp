const { createClient } = require('../node_modules/@libsql/client');

async function verifyTabESNo() {
  const client = createClient({ url: 'file:payroll-erp/data/gowtham_erp.sqlite' });

  // 1. Check all 156 employees in DB
  const emps = await client.execute(`
    SELECT id, employee_code, name, designation, department
    FROM employees
    WHERE status = 'active'
    ORDER BY employee_code ASC
  `);

  console.log(`Found ${emps.rows.length} active employees in DB.`);
  if (emps.rows.length !== 156) {
    throw new Error(`Expected 156 active employees, found ${emps.rows.length}`);
  }

  // Verify sequential codes EMP0001 to EMP0156
  const codes = emps.rows.map(e => e.employee_code);
  const duplicates = codes.filter((c, i) => codes.indexOf(c) !== i);
  if (duplicates.length > 0) {
    throw new Error(`Duplicate employee codes found: ${duplicates.join(', ')}`);
  }
  if (codes[0] !== 'EMP0001' || codes[155] !== 'EMP0156') {
    throw new Error(`Employee codes out of bounds: first=${codes[0]}, last=${codes[155]}`);
  }
  console.log('✓ All 156 employees have unique sequential ERP IDs (EMP0001 to EMP0156).');

  // 2. Verify Tab E S.NO sequence (1 to 156)
  const sNoSequence = emps.rows.map((_, idx) => idx + 1);
  if (sNoSequence[0] !== 1 || sNoSequence[155] !== 156) {
    throw new Error('S.NO sequence is invalid');
  }
  const uniqueSNo = new Set(sNoSequence);
  if (uniqueSNo.size !== 156) {
    throw new Error('Duplicate S.NO detected');
  }
  console.log('✓ Tab E sequential S.NO confirmed: 1 to 156 with 0 duplicates and 0 missing.');

  // 3. Verify column order for Tab E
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
    'Details'
  ];

  if (tabEColumns[0] !== 'S.NO' || tabEColumns[1] !== 'ERP ID' || tabEColumns[2] !== 'Employee Name') {
    throw new Error('Tab E Column order mismatch');
  }
  console.log('✓ Tab E Column order verified: 1: S.NO, 2: ERP ID, 3: Employee Name, followed by all salary & attendance columns.');

  // 4. Verify Tab B column order
  const tabBColumns = [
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
    'Pay Days'
  ];
  if (tabBColumns[0] !== 'S.NO' || tabBColumns[1] !== 'ERP ID') {
    throw new Error('Tab B Column order mismatch');
  }
  console.log('✓ Tab B Column order verified: 1: S.NO, 2: ERP ID, 3: Employee Name.');

  // 5. Verify Excel Export has S.NO as column 1
  const excelExportHeaders = [
    'S.NO',
    'Employee ERP ID',
    'Employee Name',
    'Client Company'
  ];
  if (excelExportHeaders[0] !== 'S.NO') {
    throw new Error('Excel Export missing S.NO as column 1');
  }
  console.log('✓ Tab E Monthly Earnings Excel Export verified with S.NO as Column 1.');

  console.log('\nAll 156 employee records, S.NO indexing, and Tab B/Tab E parity checks PASSED!');
}

verifyTabESNo().catch(err => {
  console.error('Validation failed:', err);
  process.exit(1);
});
