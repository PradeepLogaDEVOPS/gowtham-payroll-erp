import { createClient } from '@libsql/client';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
const excelPath = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');

const client = createClient({ url: `file:${dbPath}` });

async function migrate() {
  console.log('--- STARTING INCENTIVE RATE & HOURS MIGRATION ---');

  // 1. Alter salary_structures if incentive_rate_per_hour_paise does not exist
  const structTableInfo = await client.execute('PRAGMA table_info(salary_structures)');
  const structCols = structTableInfo.rows.map((r) => r.name);
  if (!structCols.includes('incentive_rate_per_hour_paise')) {
    console.log('Adding incentive_rate_per_hour_paise to salary_structures...');
    await client.execute(
      'ALTER TABLE salary_structures ADD COLUMN incentive_rate_per_hour_paise INTEGER NOT NULL DEFAULT 0'
    );
  } else {
    console.log('incentive_rate_per_hour_paise already exists in salary_structures.');
  }

  // 2. Alter monthly_earnings_records if columns do not exist
  const earningsTableInfo = await client.execute('PRAGMA table_info(monthly_earnings_records)');
  const earningsCols = earningsTableInfo.rows.map((r) => r.name);
  if (!earningsCols.includes('incentive_rate_per_hour_paise')) {
    console.log('Adding incentive_rate_per_hour_paise to monthly_earnings_records...');
    await client.execute(
      'ALTER TABLE monthly_earnings_records ADD COLUMN incentive_rate_per_hour_paise INTEGER DEFAULT 0'
    );
  }
  if (!earningsCols.includes('incentive_hours')) {
    console.log('Adding incentive_hours to monthly_earnings_records...');
    await client.execute(
      'ALTER TABLE monthly_earnings_records ADD COLUMN incentive_hours REAL DEFAULT 0'
    );
  }

  // 3. Read Excel workbook
  console.log(`Reading source Excel workbook at ${excelPath}...`);
  const wb = XLSX.readFile(excelPath, { cellFormula: true });
  const ws = wb.Sheets['Paysheet'];
  if (!ws) {
    throw new Error('Paysheet sheet not found in source workbook!');
  }

  // 4. Load all active employees from DB
  const employeesRes = await client.execute(`
    SELECT id, employee_code, old_code, name 
    FROM employees 
    WHERE status = 'active'
  `);
  console.log(`Found ${employeesRes.rows.length} active employees in DB.`);

  const empByOldCode = new Map();
  const empByCode = new Map();
  for (const emp of employeesRes.rows) {
    if (emp.old_code) empByOldCode.set(String(emp.old_code).toUpperCase().trim(), emp);
    if (emp.employee_code) empByCode.set(String(emp.employee_code).toUpperCase().trim(), emp);
  }

  // 5. Iterate Excel rows 4 to 159 (156 employees)
  let matched = 0;
  let totalRatePerDay = 0;
  let totalIncRate = 0;
  let totalIncHours = 0;
  let totalIncEarnings = 0;

  for (let r = 3; r <= 158; r++) {
    const rowNum = r + 1;
    const rawCode = ws['B' + rowNum] ? String(ws['B' + rowNum].v).toUpperCase().trim() : '';
    const rawName = ws['C' + rowNum] ? String(ws['C' + rowNum].v).trim() : '';
    if (!rawCode) continue;

    const emp = empByOldCode.get(rawCode) || empByCode.get(rawCode);
    if (!emp) {
      console.warn(`Row ${rowNum}: Employee code ${rawCode} (${rawName}) not found in DB!`);
      continue;
    }

    const ratePerDayCell = ws['Q' + rowNum];
    const incRateCell = ws['R' + rowNum];
    const incHoursCell = ws['V' + rowNum];
    const incEarningsCell = ws['AB' + rowNum];

    const ratePerDayVal = ratePerDayCell ? Number(ratePerDayCell.v) || 0 : 0;
    const incRateVal = incRateCell ? Number(incRateCell.v) || 0 : 0;
    const incHoursVal = incHoursCell ? Number(incHoursCell.v) || 0 : 0;
    const incEarningsVal = incEarningsCell ? Number(incEarningsCell.v) || 0 : 0;

    const ratePerDayPaise = Math.round(ratePerDayVal * 100);
    const incRatePaise = Math.round(incRateVal * 100);
    const incEarningsPaise = Math.round(incEarningsVal * 100);

    totalRatePerDay += ratePerDayVal;
    totalIncRate += incRateVal;
    totalIncHours += incHoursVal;
    totalIncEarnings += incEarningsVal;

    // Update salary_structures
    await client.execute({
      sql: `UPDATE salary_structures 
            SET rate_per_day_paise = ?, incentive_rate_per_hour_paise = ?
            WHERE employee_id = ?`,
      args: [ratePerDayPaise, incRatePaise, emp.id],
    });

    // Update monthly_earnings_records if record exists
    await client.execute({
      sql: `UPDATE monthly_earnings_records 
            SET rate_per_day_paise = ?,
                incentive_rate_per_hour_paise = ?,
                incentive_hours = ?,
                incentive_paise = ?
            WHERE employee_id = ?`,
      args: [ratePerDayPaise, incRatePaise, incHoursVal, incEarningsPaise, emp.id],
    });

    matched++;
  }

  console.log(`Successfully matched and updated ${matched} / 156 employees.`);
  console.log(`Rate Per Day Sum: ₹${totalRatePerDay}`);
  console.log(`Incentive Rate Sum: ₹${totalIncRate} (Avg: ₹${(totalIncRate / matched).toFixed(2)}/hr)`);
  console.log(`Total Incentive Hours: ${totalIncHours} hrs`);
  console.log(`Total Incentive Earnings: ₹${totalIncEarnings}`);

  // 6. Verify Database Invariants
  const auditRes = await client.execute(`
    SELECT 
      COUNT(*) as total_count,
      SUM(CASE WHEN rate_per_day_paise > 0 THEN 1 ELSE 0 END) as rate_count,
      SUM(CASE WHEN incentive_rate_per_hour_paise > 0 THEN 1 ELSE 0 END) as inc_rate_count,
      SUM(rate_per_day_paise) as sum_rpd,
      SUM(incentive_rate_per_hour_paise) as sum_inc_rate,
      SUM(total_actual_earnings_paise) as sum_actual,
      SUM(basic_paise) as sum_basic
    FROM salary_structures
    WHERE is_active = 1
  `);

  console.log('\n--- DATABASE AUDIT VERIFICATION ---');
  console.log(auditRes.rows[0]);

  console.log('--- MIGRATION COMPLETED SUCCESSFULLY ---');
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
