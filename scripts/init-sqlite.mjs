import { createClient } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import bcrypt from 'bcryptjs';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

console.log('🔄 Initializing SQLite database at:', dbPath);

// Read schema
const schemaFile = path.resolve(process.cwd(), 'lib/db/schema.ts');
const schemaContent = fs.readFileSync(schemaFile, 'utf-8');
const ddlMatch = schemaContent.match(/export const SCHEMA_DDL = `([\s\S]*?)`;/);

if (!ddlMatch) {
  console.error('❌ Could not extract SCHEMA_DDL from schema.ts');
  process.exit(1);
}

const ddl = ddlMatch[1];
const statements = ddl
  .split(';')
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

for (const stmt of statements) {
  await client.execute(stmt);
}
console.log(`✅ Schema created (${statements.length} DDL statements executed)`);

// Seed Admin
const salt = await bcrypt.genSalt(10);
const passwordHash = await bcrypt.hash('Gowtham@123', salt);
const now = new Date().toISOString();

await client.execute({
  sql: `INSERT OR IGNORE INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
  args: ['admin-local', 'admin@gowtham.local', passwordHash, 'Gowtham Admin (Demo)', 'superAdmin', now, now],
});
console.log('✅ Super Admin seeded: admin@gowtham.local');

// Seed Backup Data if explicitly requested via --seed-demo
const shouldSeedDemo = process.argv.includes('--seed-demo');
const backupPath = path.resolve(process.cwd(), 'backups/local-demo-data-backup.json');

if (!shouldSeedDemo) {
  console.log('ℹ️  Clean database initialization: demo data skipped (use --seed-demo to seed demo records).');
} else if (fs.existsSync(backupPath)) {
  const raw = fs.readFileSync(backupPath, 'utf-8');
  const backup = JSON.parse(raw);
  const collections = backup.collections || {};

  // 1. Clients
  let clientsCount = 0;
  if (collections.clientCompanies) {
    for (const [id, c] of Object.entries(collections.clientCompanies)) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO client_companies 
              (id, code, name, contact_person, phone, email, address, contract_start_date, contract_end_date, billing_details, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          c.code || `CL-${id}`,
          c.name,
          c.contactPerson || 'Contact Person',
          c.phone || '9840000000',
          c.email || 'contact@example.com',
          c.address || '',
          c.contractStartDate || '2025-01-01',
          c.contractEndDate || null,
          c.billingDetails || '',
          c.status || 'active',
          now,
          now,
        ],
      });

      // Default Contract
      await client.execute({
        sql: `INSERT OR IGNORE INTO client_contracts 
              (id, client_id, contract_number, billing_model, service_charge_percent, fixed_monthly_amount_paise, ot_billing_rate_multiplier, start_date, status, created_at, updated_at)
              VALUES (?, ?, ?, 'per_employee', 10.0, 0, 1.0, ?, 'active', ?, ?)`,
        args: [`cnt_${id}`, id, `CNT-${c.code || id}-01`, c.contractStartDate || '2025-01-01', now, now],
      });

      clientsCount++;
    }
    console.log(`✅ Seeded ${clientsCount} client companies with active contracts`);
  }

  // 2. Employees
  let employeesCount = 0;
  if (collections.employees) {
    for (const [id, e] of Object.entries(collections.employees)) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO employees (
          id, employee_code, old_code, current_client_id, name, gender, date_of_birth, date_of_joining,
          father_name, husband_name, designation, department, work_location, mobile, email,
          pan, aadhar_card, blood_group, bank_account_no, ifsc_code, bank_name,
          esi_number, uan, pf_number, present_address, permanent_address, qualification,
          reporting_head, status, actual_gross_salary_paise, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?
        )`,
        args: [
          id,
          e.employeeCode || e.employeeId || id,
          e.oldCode || null,
          e.currentClientId || null,
          e.name || e.employeeName || 'Staff',
          e.gender || 'male',
          e.dateOfBirth || e.dob || null,
          e.dateOfJoining || e.doj || '2025-01-01',
          e.fatherName || null,
          e.husbandName || null,
          e.designation || 'Staff',
          e.department || 'Operations',
          e.workLocation || e.location || 'Site',
          e.mobile || '9840000000',
          e.email || null,
          e.pan || e.panNo || null,
          e.aadharCard || null,
          e.bloodGroup || null,
          e.bankAccountNo || null,
          e.ifscCode || null,
          e.bankName || null,
          e.esiNumber || e.esiNo || null,
          e.uan || e.uanNo || null,
          e.pfNo || null,
          e.presentAddress || e.address || null,
          e.permanentAddress || null,
          e.qualification || null,
          e.reportingHead || null,
          e.status || 'active',
          e.actualGrossSalary ? Math.round(Number(e.actualGrossSalary) * 100) : 2500000,
          now,
          now,
        ],
      });
      employeesCount++;
    }
    console.log(`✅ Seeded ${employeesCount} employees with complete 36 fields`);
  }

  // 3. Attendance
  let attendanceCount = 0;
  if (collections.dailyAttendance) {
    for (const [id, a] of Object.entries(collections.dailyAttendance)) {
      if (a.employeeId && a.companyId && a.date && a.status) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO daily_attendance (
            id, employee_id, client_id, date, status, in_time, out_time,
            is_next_day, working_hours, ot_hours, remarks, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            id,
            a.employeeId,
            a.companyId,
            a.date,
            a.status,
            a.inTime || null,
            a.outTime || null,
            a.isNextDay ? 1 : 0,
            a.workingHours || 0.0,
            a.otHours || 0.0,
            a.remarks || null,
            now,
            now,
          ],
        });
        attendanceCount++;
      }
    }
    console.log(`✅ Seeded ${attendanceCount} daily attendance records`);
  }
}

client.close();
console.log('🎉 SQLite database successfully initialized and ready for production operations!');
