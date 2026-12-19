import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import XLSX from 'xlsx';
import { createClient } from '@libsql/client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.resolve(__dirname, '../data/gowtham_erp.sqlite');
const excelPath = path.resolve(__dirname, '../data/source_excel/Paharpur_workings_for_Software.xlsx');
const client = createClient({ url: `file:${dbPath}` });

async function seedMer() {
  console.log('Seeding 156 monthly_earnings_records for 2026-09 from Paharpur workings...');

  const wb = XLSX.readFile(excelPath);
  const ws = wb.Sheets['Paysheet'];
  const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1 });

  // Load employees from SQLite
  const empRes = await client.execute("SELECT id, employee_code, old_code FROM employees");
  const empMap = new Map();
  for (const emp of empRes.rows) {
    if (emp.employee_code) empMap.set(emp.employee_code.toUpperCase(), emp);
    if (emp.old_code) empMap.set(emp.old_code.toUpperCase(), emp);
  }

  // Load Paharpur client id
  const clientRes = await client.execute("SELECT id FROM client_companies WHERE name LIKE '%Paharpur%' LIMIT 1");
  const paharpurClientId = clientRes.rows[0]?.id || 'comp_1795177249819_orfr3';

  const month = '2026-09';
  const now = new Date().toISOString();

  // Columns from row index 1:
  // 1: EMP ID (e.g. GE3P0007)
  // 10: Actual Basic
  // 11: Actual VDA
  // 13: Actual Other Allowance
  // 14: Actual Leave with Wages
  // 15: Actual Gross
  // 16: Rate Perday
  // 17: Incentive Rate Hr
  // 18: Total W/d
  // 20: Total Paid Days
  // 21: Total Incentive Hours
  // 22: Earned Basic
  // 23: Earned DA
  // 25: Earned Other Allowance
  // 26: EL Wages
  // 27: Incentive Earnings
  // 28: Attn Bonus
  // 29: Bonus 8.33%
  // 30: Total Earnings

  let count = 0;
  for (let r = 2; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || !row[1]) continue;
    const code = String(row[1]).trim().toUpperCase();
    if (!code.startsWith('GE')) continue;

    const emp = empMap.get(code);
    if (!emp) {
      console.warn('Employee not found for code:', code);
      continue;
    }

    const actualBasic = Math.round(Number(row[10] || 0) * 100);
    const actualDa = Math.round(Number(row[11] || 0) * 100);
    const actualHra = 0;
    const actualOther = Math.round(Number(row[13] || 0) * 100);
    const actualEl = Math.round(Number(row[14] || 0) * 100);
    const totalActual = actualBasic + actualDa + actualHra + actualOther + actualEl;

    const ratePerDay = Math.round(Number(row[16] || 0) * 100);
    const incentiveRate = Math.round(Number(row[17] || 0) * 100);
    const incentiveHours = Number(row[21] || 0);

    const workingDays = Number(row[18] || 26);
    const paidDays = Number(row[20] || 26);

    const earnedBasic = Math.round(Number(row[22] || 0) * 100);
    const earnedDa = Math.round(Number(row[23] || 0) * 100);
    const earnedHra = 0;
    const earnedOther = Math.round(Number(row[25] || 0) * 100);
    const earnedEl = Math.round(Number(row[26] || 0) * 100);

    const incentiveEarnings = Math.round(Number(row[27] || 0) * 100);
    const attnBonus = Math.round(Number(row[28] || 0) * 100);
    const bonus = Math.round(Number(row[29] || 0) * 100);
    const totalEarnings = earnedBasic + earnedDa + earnedHra + earnedOther + earnedEl + incentiveEarnings + attnBonus + bonus;

    const id = `mer_${month}_${emp.id}`;

    await client.execute({
      sql: `INSERT OR REPLACE INTO monthly_earnings_records (
        id, month, employee_id, client_id,
        actual_basic_paise, actual_da_paise, actual_hra_paise, actual_other_allowance_paise, actual_el_wages_paise,
        total_actual_earnings_paise, rate_per_day_paise, incentive_rate_per_hour_paise, incentive_hours,
        applicable_working_days, eligible_paid_days,
        earned_basic_paise, earned_da_paise, earned_hra_paise, earned_other_allowance_paise, earned_el_wages_paise,
        attendance_bonus_paise, incentive_paise, bonus_paise, total_earnings_paise,
        status, remarks, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'Source Paharpur Workings', 'system-admin', ?, ?)`,
      args: [
        id, month, emp.id, paharpurClientId,
        actualBasic, actualDa, actualHra, actualOther, actualEl,
        totalActual, ratePerDay, incentiveRate, incentiveHours,
        workingDays, paidDays,
        earnedBasic, earnedDa, earnedHra, earnedOther, earnedEl,
        attnBonus, incentiveEarnings, bonus, totalEarnings,
        now, now
      ]
    });
    count++;
  }

  console.log(`✓ Inserted ${count} records into monthly_earnings_records for 2026-09.`);
}

seedMer().catch(console.error);
