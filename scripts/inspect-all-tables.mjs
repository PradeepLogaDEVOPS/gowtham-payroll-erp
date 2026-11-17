import { createClient } from '@libsql/client';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function inspect() {
  console.log('====================================================');
  console.log('📊 COMPREHENSIVE DATABASE INSPECTION');
  console.log(`Database Path: ${dbPath}`);
  console.log('====================================================\n');

  const tablesRes = await client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );

  console.log('📋 ALL TABLES & RECORD COUNTS:');
  for (const row of tablesRes.rows) {
    const tableName = row.name;
    const countRes = await client.execute(`SELECT COUNT(*) as count FROM "${tableName}"`);
    console.log(`  - ${tableName.padEnd(32)}: ${countRes.rows[0].count} rows`);
  }

  console.log('\n----------------------------------------------------');
  console.log('🕒 ATTENDANCE DATA BREAKDOWN:');
  console.log('----------------------------------------------------');

  const attCount = await client.execute('SELECT COUNT(*) as c FROM daily_attendance');
  console.log(`Total daily_attendance records: ${attCount.rows[0].c}`);

  if (Number(attCount.rows[0].c) > 0) {
    const attDateRange = await client.execute(
      'SELECT MIN(date) as minDate, MAX(date) as maxDate, COUNT(DISTINCT date) as distinctDates, COUNT(DISTINCT employee_id) as distinctEmps, COUNT(DISTINCT client_id) as distinctClients FROM daily_attendance'
    );
    console.log('Date & Entity Range:', attDateRange.rows[0]);

    const remarksBreakdown = await client.execute(
      'SELECT remarks, COUNT(*) as count FROM daily_attendance GROUP BY remarks ORDER BY count DESC LIMIT 10'
    );
    console.log('\nRemarks / Import Sources:', remarksBreakdown.rows);
  }

  // Check attendance_corrections
  const corrCount = await client.execute('SELECT COUNT(*) as c FROM attendance_corrections');
  console.log(`\nTotal attendance_corrections records: ${corrCount.rows[0].c}`);
  if (Number(corrCount.rows[0].c) > 0) {
    const corrSample = await client.execute('SELECT * FROM attendance_corrections LIMIT 5');
    console.log('Sample corrections:', corrSample.rows);
  }

  // Check if any other attendance tables exist
  const otherAttTables = tablesRes.rows.filter(
    (t) => t.name.includes('attendance') && t.name !== 'daily_attendance' && t.name !== 'attendance_corrections'
  );
  if (otherAttTables.length > 0) {
    console.log('\nOther attendance-related tables found:', otherAttTables.map((t) => t.name));
  } else {
    console.log('\nNo additional attendance tables found.');
  }

  console.log('\n----------------------------------------------------');
  console.log('🛡️ PROTECTED MASTER DATA & OTHER MODULES:');
  console.log('----------------------------------------------------');

  const empCount = await client.execute('SELECT COUNT(*) as c, COUNT(DISTINCT current_client_id) as clients FROM employees');
  console.log(`Employees: ${empCount.rows[0].c} records across ${empCount.rows[0].clients} clients`);

  const clientCount = await client.execute('SELECT COUNT(*) as c, status FROM client_companies GROUP BY status');
  console.log('Client Companies by status:', clientCount.rows);

  const userCount = await client.execute('SELECT COUNT(*) as c, email, role FROM users GROUP BY email, role');
  console.log('User Accounts:', userCount.rows);

  const salaryCount = await client.execute('SELECT COUNT(*) as c FROM salary_structures');
  console.log(`Salary Structures: ${salaryCount.rows[0].c}`);

  const salaryCompCount = await client.execute('SELECT COUNT(*) as c FROM salary_structure_components');
  console.log(`Salary Structure Components: ${salaryCompCount.rows[0].c}`);

  const payrollCount = await client.execute('SELECT COUNT(*) as c FROM payroll_runs');
  console.log(`Payroll Runs: ${payrollCount.rows[0].c}`);

  const payrollDetailsCount = await client.execute('SELECT COUNT(*) as c FROM payroll_employee_details');
  console.log(`Payroll Employee Details: ${payrollDetailsCount.rows[0].c}`);

  const paymentsCount = await client.execute('SELECT COUNT(*) as c FROM employee_salary_payments');
  console.log(`Salary Payments: ${paymentsCount.rows[0].c}`);

  const invoicesCount = await client.execute('SELECT COUNT(*) as c FROM client_invoices');
  console.log(`Client Invoices: ${invoicesCount.rows[0].c}`);

  const auditCount = await client.execute('SELECT COUNT(*) as c, module FROM audit_logs GROUP BY module');
  console.log('Audit Logs by module:', auditCount.rows);

  console.log('\n====================================================\n');
}

inspect().catch(console.error);
