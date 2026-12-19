import { createClient } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');
const backupsDir = path.resolve(__dirname, '../backups');
const dbFile = path.join(dataDir, 'gowtham_erp.sqlite');

async function main() {
  console.log('=============================================================');
  console.log('  GOWTHAM ENTERPRISES PAYROLL ERP — BUSINESS DATA RESET');
  console.log('=============================================================\n');

  // STEP 1 — BACKUP & VERIFY BACKUP
  console.log('--- STEP 1: DATABASE BACKUP & VERIFICATION ---');
  if (!fs.existsSync(dbFile)) {
    console.error(`❌ Source database file not found at: ${dbFile}`);
    process.exit(1);
  }

  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFileName = `gowtham_erp_pre_reset_${timestamp}.sqlite`;
  const backupFilePath = path.join(backupsDir, backupFileName);

  // Copy database file
  fs.copyFileSync(dbFile, backupFilePath);

  // Also copy WAL and SHM if they exist
  const walFile = `${dbFile}-wal`;
  const shmFile = `${dbFile}-shm`;
  if (fs.existsSync(walFile)) {
    fs.copyFileSync(walFile, `${backupFilePath}-wal`);
  }
  if (fs.existsSync(shmFile)) {
    fs.copyFileSync(shmFile, `${backupFilePath}-shm`);
  }

  const backupStats = fs.statSync(backupFilePath);
  console.log(`✓ Backup created successfully: ${backupFilePath}`);
  console.log(`  File size: ${(backupStats.size / 1024).toFixed(2)} KB`);

  // Verify backup is readable and valid SQLite
  const backupClient = createClient({ url: `file:${backupFilePath}` });
  try {
    const integrityCheck = await backupClient.execute('PRAGMA integrity_check;');
    const integrityResult = integrityCheck.rows[0]?.[integrityCheck.columns[0]] || integrityCheck.rows[0]?.integrity_check;
    if (integrityResult !== 'ok') {
      console.error(`❌ Backup integrity check failed: ${JSON.stringify(integrityResult)}`);
      process.exit(1);
    }
    const testCount = await backupClient.execute('SELECT count(*) as count FROM daily_attendance');
    console.log(`✓ Backup integrity verified: "ok" (verified ${testCount.rows[0].count} attendance rows readable)`);
  } catch (err) {
    console.error(`❌ Backup verification error: ${err.message}`);
    process.exit(1);
  }

  console.log('\n--- STEP 2: CLEARING BUSINESS & TRANSACTIONAL DATA ---');
  const client = createClient({ url: `file:${dbFile}` });

  // List of tables to clear completely
  const BUSINESS_TABLES = [
    // Attendance
    'daily_attendance',
    'attendance_corrections',
    'attendance_approvals',
    'attendance_import_errors',
    'attendance_import_batches',
    'attendance_import_templates',
    // Payroll & Earnings
    'payroll_employee_details',
    'payroll_runs',
    'payroll_configurations',
    'monthly_earnings_records',
    'monthly_salary_inputs',
    'employee_salary_payments',
    // Salary Structures
    'salary_structure_components',
    'salary_revisions',
    'salary_structures',
    'company_salary_policies',
    // Employees
    'employee_documents',
    'employee_deployments',
    'employees',
    // Clients
    'client_invoice_items',
    'client_invoices',
    'client_receipts',
    'client_contract_rates',
    'client_contracts',
    'client_contacts',
    'user_client_access',
    'client_companies',
    // Audit & Uploads
    'audit_logs',
    'stored_files',
  ];

  await client.execute('PRAGMA foreign_keys = OFF;');

  const deletionReport = [];

  for (const table of BUSINESS_TABLES) {
    try {
      const beforeCountRes = await client.execute(`SELECT COUNT(*) as count FROM "${table}"`);
      const count = Number(beforeCountRes.rows[0].count);
      await client.execute(`DELETE FROM "${table}"`);
      deletionReport.push({ table, deleted: count });
      console.log(`  ✓ Cleared ${table.padEnd(30)} — Deleted: ${count}`);
    } catch (err) {
      console.error(`  ⚠️  Error clearing ${table}: ${err.message}`);
      deletionReport.push({ table, error: err.message });
    }
  }

  // Clear non-admin users, keeping only superAdmin admin@gowtham.local
  try {
    const nonAdminUsers = await client.execute(
      `DELETE FROM users WHERE email != 'admin@gowtham.local'`
    );
    console.log(`  ✓ Cleaned non-admin users — Deleted: ${nonAdminUsers.rowsAffected}`);
    deletionReport.push({ table: 'users (non-admin)', deleted: nonAdminUsers.rowsAffected });
  } catch (err) {
    console.error(`  ⚠️  Error cleaning users: ${err.message}`);
  }

  // Clear user_sessions
  try {
    const sessions = await client.execute(`DELETE FROM user_sessions`);
    console.log(`  ✓ Cleared user_sessions — Deleted: ${sessions.rowsAffected}`);
    deletionReport.push({ table: 'user_sessions', deleted: sessions.rowsAffected });
  } catch (err) {
    console.error(`  ⚠️  Error clearing user_sessions: ${err.message}`);
  }

  // Re-enable foreign keys and verify
  await client.execute('PRAGMA foreign_keys = ON;');
  const fkCheck = await client.execute('PRAGMA foreign_key_check;');
  if (fkCheck.rows.length > 0) {
    console.warn(`⚠️  Foreign key issues detected: ${JSON.stringify(fkCheck.rows)}`);
  } else {
    console.log(`✓ Foreign key integrity check: PASSED (0 violations)`);
  }

  // Vacuum
  console.log('\n--- STEP 3: VACUUMING DATABASE ---');
  await client.execute('VACUUM;');
  console.log('✓ Database vacuumed and optimized.');

  // Clean test files from storage/attendance_excel if any exist
  const excelUploadsDir = path.resolve(__dirname, '../storage/attendance_excel');
  if (fs.existsSync(excelUploadsDir)) {
    const files = fs.readdirSync(excelUploadsDir);
    let deletedFiles = 0;
    for (const f of files) {
      if (f.startsWith('test_') || f.includes('import_') || f.endsWith('.tmp')) {
        fs.unlinkSync(path.join(excelUploadsDir, f));
        deletedFiles++;
      }
    }
    if (deletedFiles > 0) {
      console.log(`✓ Removed ${deletedFiles} temporary test import files from storage/attendance_excel`);
    }
  }

  // STEP 4 — VERIFICATION OF ALL TABLES
  console.log('\n--- STEP 4: VERIFYING POST-RESET STATE ---');
  const allTablesRes = await client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );
  const remainingCounts = [];
  for (const row of allTablesRes.rows) {
    const t = row.name;
    const cRes = await client.execute(`SELECT count(*) as count FROM "${t}"`);
    remainingCounts.push({ table: t, remaining: Number(cRes.rows[0].count) });
  }
  console.table(remainingCounts);

  // Check admin user existence
  const adminRes = await client.execute("SELECT id, email, role, is_active FROM users WHERE email = 'admin@gowtham.local'");
  if (adminRes.rows.length > 0) {
    console.log(`✓ Super Admin account verified: ${JSON.stringify(adminRes.rows[0])}`);
  } else {
    console.error('❌ Super Admin account missing! Re-seeding...');
    const { seedInitialAdmin } = await import('../lib/db/seed.js');
    await seedInitialAdmin(client);
    console.log('✓ Super Admin re-seeded.');
  }

  console.log('\n=============================================================');
  console.log('  DATA RESET COMPLETE — ERP READY FOR FRESH BUSINESS TESTING');
  console.log('=============================================================');

  return {
    backupFilePath,
    backupSizeKb: (backupStats.size / 1024).toFixed(2),
    deletionReport,
    remainingCounts,
  };
}

main().catch((err) => {
  console.error('Fatal reset error:', err);
  process.exit(1);
});
