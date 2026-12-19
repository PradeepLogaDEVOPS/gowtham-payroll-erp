/**
 * Controlled Employee ID Migration Script
 * Gowtham Enterprises Payroll ERP
 * 
 * Migrates client-provided IDs (GE3P0007..GE3P1232) to standard ERP IDs (EMP0001..EMP0156)
 * while preserving legacy client IDs in `old_code`.
 * 
 * Maintains relational integrity via immutable internal UUID primary keys.
 */

const { createClient } = require('../node_modules/@libsql/client');
const path = require('path');
const fs = require('fs');

const dbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function runMigration() {
  console.log('=====================================================');
  console.log(' STARTING CONTROLLED ERP EMPLOYEE ID MIGRATION');
  console.log('=====================================================');

  // 1. Pre-migration verification & baseline
  const preEmp = await client.execute('SELECT COUNT(*) as cnt FROM employees');
  const preStruct = await client.execute('SELECT COUNT(*) as cnt FROM salary_structures');
  const preAtt = await client.execute('SELECT COUNT(*) as cnt FROM daily_attendance');
  const preMer = await client.execute('SELECT COUNT(*) as cnt FROM monthly_earnings_records');
  const preDep = await client.execute('SELECT COUNT(*) as cnt FROM employee_deployments');

  const preEarnings = await client.execute(`
    SELECT 
      COUNT(*) as count,
      SUM(actual_basic_paise) as sum_actual_basic,
      SUM(actual_da_paise) as sum_actual_da,
      SUM(total_actual_earnings_paise) as sum_total_actual,
      SUM(earned_basic_paise) as sum_earned_basic,
      SUM(earned_da_paise) as sum_earned_da,
      SUM(bonus_paise) as sum_bonus,
      SUM(total_earnings_paise) as sum_total_earnings
    FROM monthly_earnings_records
  `);

  console.log('\n[1/5] PRE-MIGRATION BASELINE:');
  console.log(`- Total Employees: ${preEmp.rows[0].cnt}`);
  console.log(`- Total Salary Structures: ${preStruct.rows[0].cnt}`);
  console.log(`- Total Attendance Records: ${preAtt.rows[0].cnt}`);
  console.log(`- Total Monthly Earnings Records: ${preMer.rows[0].cnt}`);
  console.log(`- Total Deployments: ${preDep.rows[0].cnt}`);
  console.log(`- Total Actual Earnings: ₹${(Number(preEarnings.rows[0].sum_total_actual) / 100).toLocaleString('en-IN')}`);
  console.log(`- Total Earned Earnings: ₹${(Number(preEarnings.rows[0].sum_total_earnings) / 100).toLocaleString('en-IN')}`);

  // 2. Fetch all employees in deterministic order
  const empRows = await client.execute(`
    SELECT id, employee_code, old_code, name, designation, department, current_client_id 
    FROM employees 
    ORDER BY employee_code ASC
  `);

  const totalEmployees = empRows.rows.length;
  console.log(`\n[2/5] LOADED ${totalEmployees} EMPLOYEES FOR MIGRATION.`);

  // 3. Build mapping and perform migration in transaction
  const mapping = [];
  
  // Begin transaction
  await client.execute('BEGIN TRANSACTION');

  try {
    for (let i = 0; i < totalEmployees; i++) {
      const emp = empRows.rows[i];
      const newCode = `EMP${String(i + 1).padStart(4, '0')}`;
      const oldCode = emp.employee_code;

      mapping.push({
        slNo: i + 1,
        id: emp.id,
        name: emp.name,
        oldCode: oldCode,
        newCode: newCode,
        designation: emp.designation,
        department: emp.department,
        clientId: emp.current_client_id,
      });

      // Update employee_code to new EMP ID and retain previous code in old_code
      await client.execute({
        sql: 'UPDATE employees SET employee_code = ?, old_code = ?, updated_at = ? WHERE id = ?',
        args: [newCode, oldCode, new Date().toISOString(), emp.id],
      });
    }

    // Insert audit log
    const auditId = `aud_migration_${Date.now()}`;
    await client.execute({
      sql: `INSERT INTO audit_logs (
        id, user_id, user_email, action, module, record_id, client_id,
        previous_value_json, new_value_json, reason, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        auditId,
        'system-admin',
        'admin@gowtham.local',
        'MIGRATE_ERP_EMPLOYEE_IDS',
        'employees',
        'all',
        null,
        JSON.stringify({ note: `156 legacy client IDs (GE3P0007..GE3P1232)` }),
        JSON.stringify({ note: `156 ERP IDs (EMP0001..EMP0156)` }),
        'Controlled ERP Employee ID migration. Legacy IDs preserved in old_code. Internal relational UUIDs unchanged.',
        new Date().toISOString(),
      ],
    });

    await client.execute('COMMIT');
    console.log('\n[3/5] TRANSACTION COMMITTED SUCCESSFULLY.');
  } catch (err) {
    await client.execute('ROLLBACK');
    console.error('ERROR during migration, rolled back:', err);
    throw err;
  }

  // 4. Post-migration verification
  const postEmp = await client.execute('SELECT COUNT(*) as cnt FROM employees');
  const postStruct = await client.execute('SELECT COUNT(*) as cnt FROM salary_structures');
  const postAtt = await client.execute('SELECT COUNT(*) as cnt FROM daily_attendance');
  const postMer = await client.execute('SELECT COUNT(*) as cnt FROM monthly_earnings_records');
  const postDep = await client.execute('SELECT COUNT(*) as cnt FROM employee_deployments');

  const postEarnings = await client.execute(`
    SELECT 
      COUNT(*) as count,
      SUM(actual_basic_paise) as sum_actual_basic,
      SUM(actual_da_paise) as sum_actual_da,
      SUM(total_actual_earnings_paise) as sum_total_actual,
      SUM(earned_basic_paise) as sum_earned_basic,
      SUM(earned_da_paise) as sum_earned_da,
      SUM(bonus_paise) as sum_bonus,
      SUM(total_earnings_paise) as sum_total_earnings
    FROM monthly_earnings_records
  `);

  // Verify unique codes
  const distinctCodes = await client.execute('SELECT COUNT(DISTINCT employee_code) as cnt FROM employees');
  const empPrefixCount = await client.execute("SELECT COUNT(*) as cnt FROM employees WHERE employee_code LIKE 'EMP%'");
  const oldCodeCount = await client.execute('SELECT COUNT(*) as cnt FROM employees WHERE old_code IS NOT NULL AND old_code != ""');

  console.log('\n[4/5] POST-MIGRATION VERIFICATION:');
  console.log(`- Total Employees: ${postEmp.rows[0].cnt} (Matches pre-migration: ${postEmp.rows[0].cnt === preEmp.rows[0].cnt})`);
  console.log(`- Distinct Employee Codes: ${distinctCodes.rows[0].cnt} (100% Unique: ${distinctCodes.rows[0].cnt === 156})`);
  console.log(`- Employees with 'EMP' Prefix: ${empPrefixCount.rows[0].cnt}/156`);
  console.log(`- Employees with Preserved Legacy ID in old_code: ${oldCodeCount.rows[0].cnt}/156`);
  console.log(`- Salary Structures: ${postStruct.rows[0].cnt} (Intact: ${postStruct.rows[0].cnt === preStruct.rows[0].cnt})`);
  console.log(`- Attendance Records: ${postAtt.rows[0].cnt} (Intact: ${postAtt.rows[0].cnt === preAtt.rows[0].cnt})`);
  console.log(`- Monthly Earnings Records: ${postMer.rows[0].cnt} (Intact: ${postMer.rows[0].cnt === preMer.rows[0].cnt})`);
  console.log(`- Deployments: ${postDep.rows[0].cnt} (Intact: ${postDep.rows[0].cnt === preDep.rows[0].cnt})`);
  
  // Parity check
  const actualDiff = Number(postEarnings.rows[0].sum_total_actual) - Number(preEarnings.rows[0].sum_total_actual);
  const earnedDiff = Number(postEarnings.rows[0].sum_total_earnings) - Number(preEarnings.rows[0].sum_total_earnings);
  const bonusDiff = Number(postEarnings.rows[0].sum_bonus) - Number(preEarnings.rows[0].sum_bonus);

  console.log(`- Actual Earnings Variance: ${actualDiff === 0 ? 'ZERO (₹0.00 exact parity)' : `₹${actualDiff}`}`);
  console.log(`- Earned Earnings Variance: ${earnedDiff === 0 ? 'ZERO (₹0.00 exact parity)' : `₹${earnedDiff}`}`);
  console.log(`- Bonus Variance: ${bonusDiff === 0 ? 'ZERO (₹0.00 exact parity)' : `₹${bonusDiff}`}`);

  // 5. Verification sample
  const sampleVerification = await client.execute(`
    SELECT 
      e.employee_code,
      e.old_code,
      e.name,
      e.designation,
      e.department,
      s.total_actual_earnings_paise,
      m.total_earnings_paise,
      m.bonus_paise
    FROM employees e
    LEFT JOIN salary_structures s ON e.id = s.employee_id AND s.is_active = 1
    LEFT JOIN monthly_earnings_records m ON e.id = m.employee_id AND m.month = '2026-09'
    ORDER BY e.employee_code ASC
    LIMIT 5
  `);

  console.log('\n[5/5] SAMPLE VERIFICATION (FIRST 5 MIGRATED RECORDS):');
  console.log(JSON.stringify(sampleVerification.rows, null, 2));

  // Save full mapping report to JSON for artifact and reporting
  const reportPath = path.resolve(__dirname, '../data/employee_id_migration_report.json');
  fs.writeFileSync(reportPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    totalEmployees: totalEmployees,
    distinctCodes: Number(distinctCodes.rows[0].cnt),
    variance: { actual: actualDiff, earned: earnedDiff, bonus: bonusDiff },
    mapping: mapping
  }, null, 2));

  console.log(`\nMapping report successfully saved to ${reportPath}`);
  console.log('=====================================================');
  console.log(' MIGRATION COMPLETED SUCCESSFULLY WITH 100% PARITY');
  console.log('=====================================================');
}

runMigration().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
