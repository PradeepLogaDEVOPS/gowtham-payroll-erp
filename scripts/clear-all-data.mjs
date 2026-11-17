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

// 1. Create a safety backup before clearing data
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupFile = path.join(backupsDir, `gowtham_erp_pre_cleanup_backup_${timestamp}.sqlite`);

if (fs.existsSync(dbFile)) {
  fs.copyFileSync(dbFile, backupFile);
  console.log(`🛡️  Safety backup created at: ${backupFile}`);
} else {
  console.log(`⚠️  Database file not found at: ${dbFile}`);
  process.exit(1);
}

const client = createClient({ url: `file:${dbFile}` });

// Business tables to wipe completely (ordered to respect dependencies)
const BUSINESS_TABLES = [
  'attendance_approvals',
  'attendance_corrections',
  'attendance_import_errors',
  'attendance_import_batches',
  'attendance_import_templates',
  'attendance_codes',
  'daily_attendance',
  'monthly_attendance_summaries',
  'employee_salary_payments',
  'employee_documents',
  'employee_deployments',
  'employees',
  'client_invoice_items',
  'client_invoices',
  'client_receipts',
  'client_contract_rates',
  'client_contracts',
  'client_contacts',
  'client_companies',
  'payroll_employee_details',
  'payroll_runs',
  'payroll_configurations',
  'salary_structure_components',
  'salary_structures',
  'company_salary_policies',
  'audit_logs',
  'stored_files',
  'system_settings',
  'user_client_access',
  'user_role_assignments',
  'user_sessions',
];

async function clearAllData() {
  console.log('\n🧹 Clearing all business data from Gowtham ERP SQLite database...\n');

  await client.execute('PRAGMA foreign_keys = OFF;');

  for (const table of BUSINESS_TABLES) {
    try {
      const beforeCount = await client.execute(`SELECT COUNT(*) as c FROM "${table}"`);
      await client.execute(`DELETE FROM "${table}"`);
      console.log(`  ✓ Cleared table: ${table.padEnd(30)} (deleted ${beforeCount.rows[0].c} records)`);
    } catch (err) {
      console.log(`  ⚠️  Table ${table}: ${err.message}`);
    }
  }

  // Preserve Super Admin user, remove any demo or non-admin users
  try {
    const deletedUsers = await client.execute(`DELETE FROM users WHERE email != 'admin@gowtham.local'`);
    console.log(`  ✓ Cleared non-admin users (deleted ${deletedUsers.rowsAffected} records)`);
  } catch (err) {
    console.log(`  ⚠️  users table: ${err.message}`);
  }

  // Re-enable foreign keys and vacuum
  await client.execute('PRAGMA foreign_keys = ON;');
  console.log('\n📦 Running VACUUM to reclaim space...');
  await client.execute('VACUUM;');

  console.log('\n📊 Database Status After Cleanup:');
  const tables = await client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );

  let totalRemaining = 0;
  for (const t of tables.rows) {
    const count = await client.execute(`SELECT COUNT(*) as c FROM "${t.name}"`);
    const c = Number(count.rows[0].c);
    if (t.name !== 'users' && t.name !== 'database_migration_history') {
      totalRemaining += c;
    }
    console.log(`  ✓ ${String(t.name).padEnd(30)} : ${c} records`);
  }

  client.close();

  if (totalRemaining === 0) {
    console.log('\n🎉 ALL BUSINESS DATA REMOVED SUCCESSFULLY! Database is completely clean (0 business records).');
    console.log('✅ Super Admin account (admin@gowtham.local) preserved for login.');
  } else {
    console.warn(`\n⚠️  Cleanup completed with ${totalRemaining} non-user records remaining.`);
  }
}

clearAllData().catch((err) => {
  console.error('❌ Failed to clear database:', err);
  process.exit(1);
});
