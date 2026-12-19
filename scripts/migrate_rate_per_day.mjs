import { createClient } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const dbPath = path.resolve('data/gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function run() {
  console.log('=====================================================');
  console.log('  MIGRATING & IMPORTING RATE PER DAY FOR SALARY MASTER');
  console.log('=====================================================\n');

  // 1. Add column to salary_structures if not exists
  const structCols = await client.execute("PRAGMA table_info(salary_structures)");
  const hasStructRate = structCols.rows.some((r) => r.name === 'rate_per_day_paise');
  if (!hasStructRate) {
    console.log('Adding rate_per_day_paise to salary_structures table...');
    await client.execute("ALTER TABLE salary_structures ADD COLUMN rate_per_day_paise INTEGER NOT NULL DEFAULT 0");
    console.log('✓ Added rate_per_day_paise to salary_structures');
  } else {
    console.log('✓ rate_per_day_paise already exists in salary_structures');
  }

  // 2. Add column to monthly_earnings_records if not exists
  const merCols = await client.execute("PRAGMA table_info(monthly_earnings_records)");
  const hasMerRate = merCols.rows.some((r) => r.name === 'rate_per_day_paise');
  if (!hasMerRate) {
    console.log('Adding rate_per_day_paise to monthly_earnings_records table...');
    await client.execute("ALTER TABLE monthly_earnings_records ADD COLUMN rate_per_day_paise INTEGER DEFAULT 0");
    console.log('✓ Added rate_per_day_paise to monthly_earnings_records');
  } else {
    console.log('✓ rate_per_day_paise already exists in monthly_earnings_records');
  }

  // 3. Read source Excel data
  const excelPath = 'data/source_excel/Paharpur_workings_for_Software.xlsx';
  if (!fs.existsSync(excelPath)) {
    throw new Error(`Source Excel file not found at ${excelPath}`);
  }
  const wb = XLSX.readFile(excelPath);
  const ws = wb.Sheets['Paysheet'];
  if (!ws) {
    throw new Error("Sheet 'Paysheet' not found in source Excel");
  }

  const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1 });
  console.log(`✓ Loaded sheet 'Paysheet' with ${rawRows.length} rows.`);

  // Find header row (row 1)
  let headerRow = rawRows[1];
  let empIdCol = headerRow.findIndex((h) => /emp\s*id/i.test(String(h)));
  let nameCol = headerRow.findIndex((h) => /name/i.test(String(h)));
  let rateCol = headerRow.findIndex((h) => /rate\s*per\s*day/i.test(String(h)));
  let grossCol = headerRow.findIndex((h) => /actual\s*gross/i.test(String(h)));

  console.log(`Detected header indices: EMP ID = ${empIdCol}, Name = ${nameCol}, Rate Perday = ${rateCol}, Gross = ${grossCol}`);

  if (empIdCol === -1 || rateCol === -1) {
    throw new Error('Could not find EMP ID or Rate Perday column in Paysheet');
  }

  // Build Excel map by employee code
  const excelRateMap = new Map();
  for (let r = 2; r < rawRows.length; r++) {
    const row = rawRows[r];
    const code = String(row[empIdCol] || '').trim().toUpperCase();
    if (!code) continue;

    const rateVal = Number(row[rateCol]);
    if (isNaN(rateVal)) {
      console.warn(`Warning: Invalid rate on row ${r} for ${code}:`, row[rateCol]);
      continue;
    }

    excelRateMap.set(code, {
      code,
      name: String(row[nameCol] || '').trim(),
      ratePerDay: rateVal,
      ratePerDayPaise: Math.round(rateVal * 100),
      gross: Number(row[grossCol]) || 0,
    });
  }

  console.log(`✓ Parsed ${excelRateMap.size} employee rates from source Excel`);

  // 4. Fetch all employees from SQLite
  const empRes = await client.execute("SELECT id, employee_code, old_code, name, designation FROM employees ORDER BY employee_code ASC");
  console.log(`✓ Fetched ${empRes.rows.length} employees from database.`);

  let updatedStructuresCount = 0;
  let missingCount = 0;
  const missingEmps = [];

  for (const emp of empRes.rows) {
    const legacyCode = String(emp.old_code || '').trim().toUpperCase();
    const erpCode = String(emp.employee_code || '').trim().toUpperCase();

    // Match by old_code (e.g. GE3P0007) or employee_code (e.g. EMP0001)
    const rateData = excelRateMap.get(legacyCode) || excelRateMap.get(erpCode);

    if (!rateData) {
      missingCount++;
      missingEmps.push({ id: emp.id, employee_code: emp.employee_code, old_code: emp.old_code, name: emp.name });
      continue;
    }

    // Update active salary structures for this employee
    await client.execute({
      sql: `UPDATE salary_structures 
            SET rate_per_day_paise = ? 
            WHERE employee_id = ?`,
      args: [rateData.ratePerDayPaise, emp.id],
    });

    // Also update monthly_earnings_records if present
    await client.execute({
      sql: `UPDATE monthly_earnings_records 
            SET rate_per_day_paise = ? 
            WHERE employee_id = ?`,
      args: [rateData.ratePerDayPaise, emp.id],
    });

    updatedStructuresCount++;
  }

  console.log(`\n✓ Successfully updated rate_per_day_paise for ${updatedStructuresCount} employees.`);
  if (missingCount > 0) {
    console.error(`❌ Missing rates for ${missingCount} employees:`, missingEmps);
  } else {
    console.log('✓ All 156 employees matched perfectly with source Excel rates!');
  }

  // 5. Verification & Validation
  const verifyRes = await client.execute(`
    SELECT 
      COUNT(*) as count,
      SUM(CASE WHEN rate_per_day_paise > 0 THEN 1 ELSE 0 END) as rate_count,
      MIN(rate_per_day_paise) / 100.0 as min_rate,
      MAX(rate_per_day_paise) / 100.0 as max_rate,
      AVG(rate_per_day_paise) / 100.0 as avg_rate,
      SUM(rate_per_day_paise) / 100.0 as sum_rate,
      SUM(basic_paise) / 100.0 as sum_basic,
      SUM(da_paise) / 100.0 as sum_da,
      SUM(total_actual_earnings_paise) / 100.0 as sum_total_actual
    FROM salary_structures
    WHERE is_active = 1
  `);

  const stat = verifyRes.rows[0];
  console.log('\n--- VERIFICATION RESULTS ---');
  console.log(`- Active Structures: ${stat.count}`);
  console.log(`- Structures with Rate Per Day > 0: ${stat.rate_count}`);
  console.log(`- Min Rate Per Day: ₹${stat.min_rate}`);
  console.log(`- Max Rate Per Day: ₹${stat.max_rate}`);
  console.log(`- Average Rate Per Day: ₹${Number(stat.avg_rate).toFixed(2)}`);
  console.log(`- Sum Rate Per Day: ₹${stat.sum_rate}`);
  console.log(`- Sum Basic: ₹${stat.sum_basic}`);
  console.log(`- Sum Total Actual: ₹${stat.sum_total_actual}`);

  // Sample check of 5 employees
  const sampleRes = await client.execute(`
    SELECT e.employee_code, e.old_code, e.name, s.basic_paise / 100 as basic, s.total_actual_earnings_paise / 100 as total_actual, s.rate_per_day_paise / 100 as rate_per_day
    FROM salary_structures s
    JOIN employees e ON s.employee_id = e.id
    WHERE s.is_active = 1
    ORDER BY e.employee_code ASC
    LIMIT 5
  `);
  console.log('\nSample records in DB:');
  console.table(sampleRes.rows);

  console.log('\n=====================================================');
  console.log(' RATE PER DAY MIGRATION COMPLETED SUCCESSFULLY!');
  console.log('=====================================================');
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
