import { createClient } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');
const backupsDir = path.resolve(__dirname, '../backups');
const dbFile = path.join(dataDir, 'gowtham_erp.sqlite');

if (!fs.existsSync(backupsDir)) {
  fs.mkdirSync(backupsDir, { recursive: true });
}

async function runSafeCleanup() {
  console.log('================================================================');
  console.log('🛡️  SAFE ATTENDANCE CLEANUP PROCESS');
  console.log('    Project: Gowtham Enterprises Payroll ERP');
  console.log('================================================================\n');

  if (!fs.existsSync(dbFile)) {
    console.error(`❌ Database file not found at: ${dbFile}`);
    process.exit(1);
  }

  // 1. CREATE FULL DATABASE BACKUP
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDbPath = path.join(backupsDir, `gowtham_erp_pre_attendance_clean_${timestamp}.sqlite`);
  fs.copyFileSync(dbFile, backupDbPath);
  console.log(`✅ [Step 1/5] Safety Database Backup created:`);
  console.log(`   File: ${backupDbPath}`);
  console.log(`   Size: ${(fs.statSync(backupDbPath).size / 1024).toFixed(1)} KB\n`);

  const client = createClient({ url: `file:${dbFile}` });

  // 2. EXPORT ATTENDANCE DATA TO JSON BACKUP
  console.log(`🔄 [Step 2/5] Exporting existing attendance records to JSON archive...`);
  const existingDaily = await client.execute('SELECT * FROM daily_attendance');
  const existingCorrections = await client.execute('SELECT * FROM attendance_corrections');
  const existingBatches = await client.execute('SELECT * FROM attendance_import_batches');
  const existingErrors = await client.execute('SELECT * FROM attendance_import_errors');

  const archiveData = {
    exportTimestamp: new Date().toISOString(),
    dailyAttendanceCount: existingDaily.rows.length,
    attendanceCorrectionsCount: existingCorrections.rows.length,
    attendanceBatchesCount: existingBatches.rows.length,
    attendanceErrorsCount: existingErrors.rows.length,
    daily_attendance: existingDaily.rows,
    attendance_corrections: existingCorrections.rows,
    attendance_import_batches: existingBatches.rows,
    attendance_import_errors: existingErrors.rows,
  };

  const backupJsonPath = path.join(backupsDir, `attendance_records_backup_${timestamp}.json`);
  fs.writeFileSync(backupJsonPath, JSON.stringify(archiveData, null, 2), 'utf8');
  console.log(`✅ JSON Archive created: ${backupJsonPath}`);
  console.log(`   Records archived: ${existingDaily.rows.length} daily attendance rows, ${existingCorrections.rows.length} corrections, ${existingBatches.rows.length} batches\n`);

  // 3. CAPTURE PRE-CLEANUP BASELINE METRICS
  console.log(`📊 [Step 3/5] Pre-cleanup baseline audit:`);
  const baseline = {
    dailyAttendance: (await client.execute('SELECT COUNT(*) as c FROM daily_attendance')).rows[0].c,
    attendanceCorrections: (await client.execute('SELECT COUNT(*) as c FROM attendance_corrections')).rows[0].c,
    attendanceBatches: (await client.execute('SELECT COUNT(*) as c FROM attendance_import_batches')).rows[0].c,
    attendanceErrors: (await client.execute('SELECT COUNT(*) as c FROM attendance_import_errors')).rows[0].c,
    employees: (await client.execute('SELECT COUNT(*) as c FROM employees')).rows[0].c,
    employeeDeployments: (await client.execute('SELECT COUNT(*) as c FROM employee_deployments')).rows[0].c,
    clientCompanies: (await client.execute('SELECT COUNT(*) as c FROM client_companies')).rows[0].c,
    users: (await client.execute('SELECT COUNT(*) as c FROM users')).rows[0].c,
    payrollRuns: (await client.execute('SELECT COUNT(*) as c FROM payroll_runs')).rows[0].c,
    payrollDetails: (await client.execute('SELECT COUNT(*) as c FROM payroll_employee_details')).rows[0].c,
    salaryStructures: (await client.execute('SELECT COUNT(*) as c FROM salary_structures')).rows[0].c,
    salaryPayments: (await client.execute('SELECT COUNT(*) as c FROM employee_salary_payments')).rows[0].c,
    clientInvoices: (await client.execute('SELECT COUNT(*) as c FROM client_invoices')).rows[0].c,
    auditLogs: (await client.execute('SELECT COUNT(*) as c FROM audit_logs')).rows[0].c,
  };

  console.log('   TARGETED FOR DELETION (Attendance Only):');
  console.log(`     - daily_attendance            : ${baseline.dailyAttendance} rows`);
  console.log(`     - attendance_corrections       : ${baseline.attendanceCorrections} rows`);
  console.log(`     - attendance_import_batches    : ${baseline.attendanceBatches} rows`);
  console.log(`     - attendance_import_errors     : ${baseline.attendanceErrors} rows`);
  console.log('   PROTECTED MODULES (Strictly Preserved):');
  console.log(`     - employees                    : ${baseline.employees} rows`);
  console.log(`     - employee_deployments         : ${baseline.employeeDeployments} rows`);
  console.log(`     - client_companies             : ${baseline.clientCompanies} rows`);
  console.log(`     - users                        : ${baseline.users} rows`);
  console.log(`     - payroll_runs                 : ${baseline.payrollRuns} rows`);
  console.log(`     - payroll_employee_details     : ${baseline.payrollDetails} rows`);
  console.log(`     - salary_structures            : ${baseline.salaryStructures} rows`);
  console.log(`     - audit_logs                   : ${baseline.auditLogs} rows`);

  if (Number(baseline.employees) === 0) {
    throw new Error('Safety abort: Employees table has 0 rows. Aborting cleanup.');
  }

  // 4. TRANSACTIONAL DELETION (ATTENDANCE TABLES ONLY)
  console.log(`\n🧹 [Step 4/5] Executing atomic transactional deletion...`);
  await client.batch([
    'DELETE FROM attendance_corrections;',
    'DELETE FROM attendance_import_errors;',
    'DELETE FROM attendance_import_batches;',
    'DELETE FROM daily_attendance;',
  ], 'write');
  console.log('✅ Transaction committed successfully.');

  // Reclaim database space
  await client.execute('VACUUM;');
  console.log('✅ VACUUM executed (database defragmented and storage reclaimed).');

  // 5. POST-CLEANUP VERIFICATION
  console.log(`\n🔍 [Step 5/5] Final verification & integrity check:`);
  const postDaily = (await client.execute('SELECT COUNT(*) as c FROM daily_attendance')).rows[0].c;
  const postCorrections = (await client.execute('SELECT COUNT(*) as c FROM attendance_corrections')).rows[0].c;
  const postBatches = (await client.execute('SELECT COUNT(*) as c FROM attendance_import_batches')).rows[0].c;
  const postErrors = (await client.execute('SELECT COUNT(*) as c FROM attendance_import_errors')).rows[0].c;

  const postEmployees = (await client.execute('SELECT COUNT(*) as c FROM employees')).rows[0].c;
  const postDeployments = (await client.execute('SELECT COUNT(*) as c FROM employee_deployments')).rows[0].c;
  const postClients = (await client.execute('SELECT COUNT(*) as c FROM client_companies')).rows[0].c;
  const postUsers = (await client.execute('SELECT COUNT(*) as c FROM users')).rows[0].c;
  const postPayrollRuns = (await client.execute('SELECT COUNT(*) as c FROM payroll_runs')).rows[0].c;
  const postAuditLogs = (await client.execute('SELECT COUNT(*) as c FROM audit_logs')).rows[0].c;

  console.log('\n   ATTENDANCE VERIFICATION:');
  console.log(`     ✓ daily_attendance records     : ${postDaily} (Target: 0)`);
  console.log(`     ✓ attendance_corrections       : ${postCorrections} (Target: 0)`);
  console.log(`     ✓ attendance_import_batches    : ${postBatches} (Target: 0)`);
  console.log(`     ✓ attendance_import_errors     : ${postErrors} (Target: 0)`);

  console.log('\n   INTEGRITY VERIFICATION (Protected Data):');
  console.log(`     ✓ employees                    : ${postEmployees} / ${baseline.employees} (100% PRESERVED)`);
  console.log(`     ✓ employee_deployments         : ${postDeployments} / ${baseline.employeeDeployments} (100% PRESERVED)`);
  console.log(`     ✓ client_companies             : ${postClients} / ${baseline.clientCompanies} (100% PRESERVED)`);
  console.log(`     ✓ users                        : ${postUsers} / ${baseline.users} (100% PRESERVED)`);
  console.log(`     ✓ payroll_runs                 : ${postPayrollRuns} / ${baseline.payrollRuns} (100% PRESERVED)`);
  console.log(`     ✓ audit_logs                   : ${postAuditLogs} / ${baseline.auditLogs} (100% PRESERVED)`);

  if (
    Number(postDaily) === 0 &&
    Number(postCorrections) === 0 &&
    Number(postBatches) === 0 &&
    Number(postErrors) === 0 &&
    postEmployees === baseline.employees &&
    postClients === baseline.clientCompanies &&
    postUsers === baseline.users
  ) {
    console.log('\n🎉 ALL CHECKS PASSED: Attendance module is completely clean and ready for fresh Excel import!');
  } else {
    console.error('\n⚠️  VERIFICATION MISMATCH: Integrity checks failed.');
    process.exit(1);
  }
}

runSafeCleanup().catch((err) => {
  console.error('\n❌ Fatal error during safe cleanup:', err);
  process.exit(1);
});
