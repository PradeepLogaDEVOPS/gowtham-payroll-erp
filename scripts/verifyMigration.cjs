/**
 * Controlled Employee ID Verification & Audit Script
 * Gowtham Enterprises Payroll ERP
 */

const { createClient } = require('../node_modules/@libsql/client');
const path = require('path');
const fs = require('fs');

const dbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function verifyMigration() {
  console.log('=====================================================');
  console.log(' VERIFYING ERP EMPLOYEE ID MIGRATION INTEGRITY');
  console.log('=====================================================');

  // 1. Total counts
  const postEmp = await client.execute('SELECT COUNT(*) as cnt FROM employees');
  const postStruct = await client.execute('SELECT COUNT(*) as cnt FROM salary_structures');
  const postAtt = await client.execute('SELECT COUNT(*) as cnt FROM daily_attendance');
  const postMer = await client.execute('SELECT COUNT(*) as cnt FROM monthly_earnings_records');
  const postDep = await client.execute('SELECT COUNT(*) as cnt FROM employee_deployments');

  // 2. Distinct codes and prefixes
  const distinctCodes = await client.execute('SELECT COUNT(DISTINCT employee_code) as cnt FROM employees');
  const empPrefixCount = await client.execute("SELECT COUNT(*) as cnt FROM employees WHERE employee_code LIKE 'EMP%'");
  const oldCodeCount = await client.execute("SELECT COUNT(*) as cnt FROM employees WHERE old_code IS NOT NULL AND old_code != ''");
  const duplicateCodes = await client.execute('SELECT employee_code, COUNT(*) as c FROM employees GROUP BY employee_code HAVING c > 1');

  // 3. Earnings Totals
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

  console.log('\n[1] TOTALS & COUNTS:');
  console.log(`- Total Employees: ${postEmp.rows[0].cnt} (Expected: 156)`);
  console.log(`- Distinct Employee Codes: ${distinctCodes.rows[0].cnt} (100% Unique: ${distinctCodes.rows[0].cnt === 156})`);
  console.log(`- Duplicates found: ${duplicateCodes.rows.length}`);
  console.log(`- Employees with EMP format: ${empPrefixCount.rows[0].cnt}/156`);
  console.log(`- Employees with legacy client ID in old_code: ${oldCodeCount.rows[0].cnt}/156`);
  console.log(`- Salary Structures: ${postStruct.rows[0].cnt} (Expected: 167)`);
  console.log(`- Attendance Records: ${postAtt.rows[0].cnt} (Expected: 13,125)`);
  console.log(`- Monthly Earnings Records: ${postMer.rows[0].cnt} (Expected: 156)`);
  console.log(`- Deployments: ${postDep.rows[0].cnt} (Expected: 156)`);

  console.log('\n[2] FINANCIAL PARITY AUDIT:');
  console.log(`- Actual Basic: ₹${(Number(postEarnings.rows[0].sum_actual_basic) / 100).toLocaleString('en-IN')} (Target: ₹15,54,158.00)`);
  console.log(`- Actual DA: ₹${(Number(postEarnings.rows[0].sum_actual_da) / 100).toLocaleString('en-IN')} (Target: ₹3,24,387.00)`);
  console.log(`- Total Actual: ₹${(Number(postEarnings.rows[0].sum_total_actual) / 100).toLocaleString('en-IN')} (Target: ₹21,35,369.00)`);
  console.log(`- Earned Basic: ₹${(Number(postEarnings.rows[0].sum_earned_basic) / 100).toLocaleString('en-IN')} (Target: ₹15,47,361.00)`);
  console.log(`- Earned DA: ₹${(Number(postEarnings.rows[0].sum_earned_da) / 100).toLocaleString('en-IN')} (Target: ₹3,26,427.00)`);
  console.log(`- Statutory Bonus: ₹${(Number(postEarnings.rows[0].sum_bonus) / 100).toLocaleString('en-IN')} (Target: ₹1,56,148.00)`);
  console.log(`- Total Earnings: ₹${(Number(postEarnings.rows[0].sum_total_earnings) / 100).toLocaleString('en-IN')} (Target: ₹23,61,094.00)`);

  const actualTarget = 213536900;
  const earnedTarget = 236109400;
  const bonusTarget = 15614800;

  const actualDiff = Number(postEarnings.rows[0].sum_total_actual) - actualTarget;
  const earnedDiff = Number(postEarnings.rows[0].sum_total_earnings) - earnedTarget;
  const bonusDiff = Number(postEarnings.rows[0].sum_bonus) - bonusTarget;

  console.log(`\n- Actual Earnings Variance: ${actualDiff === 0 ? 'ZERO (₹0.00 exact parity)' : `₹${actualDiff}`}`);
  console.log(`- Earned Earnings Variance: ${earnedDiff === 0 ? 'ZERO (₹0.00 exact parity)' : `₹${earnedDiff}`}`);
  console.log(`- Bonus Variance: ${bonusDiff === 0 ? 'ZERO (₹0.00 exact parity)' : `₹${bonusDiff}`}`);

  // Fetch full list for mapping report
  const allEmps = await client.execute(`
    SELECT e.id, e.employee_code, e.old_code, e.name, e.designation, e.department, c.name as client_name
    FROM employees e
    LEFT JOIN client_companies c ON e.current_client_id = c.id
    ORDER BY e.employee_code ASC
  `);

  const mapping = allEmps.rows.map((r, idx) => ({
    slNo: idx + 1,
    id: r.id,
    erpId: r.employee_code,
    clientOldId: r.old_code,
    name: r.name,
    designation: r.designation,
    department: r.department,
    clientName: r.client_name
  }));

  const reportPath = path.resolve(__dirname, '../data/employee_id_migration_report.json');
  fs.writeFileSync(reportPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    totalEmployees: allEmps.rows.length,
    distinctCodes: Number(distinctCodes.rows[0].cnt),
    variance: { actual: actualDiff, earned: earnedDiff, bonus: bonusDiff },
    mapping: mapping
  }, null, 2));

  console.log(`\n[3] Full migration report written to: ${reportPath}`);
  console.log('=====================================================');
}

verifyMigration().catch(console.error);
