import * as XLSX from 'xlsx';
import fs from 'fs';
import { createClient } from '@libsql/client';

const client = createClient({ url: 'file:data/gowtham_erp.sqlite' });

async function run() {
  console.log('=== VERIFYING FULL 156 EMPLOYEES PRODUCTION ATTENDANCE ===\n');

  const buf = fs.readFileSync('data/test/production_attendance_november_2026.xlsx');
  const wb = XLSX.read(buf, { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  console.log(`Loaded ${rawRows.length} rows.`);

  // Find header
  let headerRowIndex = -1;
  let empIdCol = -1;
  let nameCol = -1;
  let totalWdCol = -1;
  let totalOtCol = -1;
  const dayCols = new Map();

  for (let r = 0; r < Math.min(rawRows.length, 10); r++) {
    const row = rawRows[r];
    for (let c = 0; c < row.length; c++) {
      const val = String(row[c] || '').trim();
      const clean = val.replace(/[\r\n\t]+/g, ' ').replace(/\./g, '').trim();

      if (/^(emp([_\s\-]?id|[_\s\-]?code)?|employee([_\s\-]?id)?)$/i.test(clean)) empIdCol = c;
      if (/^(name|employee([_\s\-]?name)?)$/i.test(clean)) nameCol = c;
      if (/^(total\s*(working\s*days|w\/?d|wd|worked\s*days|days)|w\/?d)$/i.test(clean)) totalWdCol = c;
      if (/^(total\s*(ot|overtime)(\s*(hrs|hours)?)?|(ot|overtime)(\s*(hrs|hours)?)?)$/i.test(clean)) totalOtCol = c;

      const dNum = parseInt(clean, 10);
      if (!isNaN(dNum) && dNum >= 1 && dNum <= 31) dayCols.set(dNum, c);
    }
    if (empIdCol !== -1 && dayCols.size >= 15) {
      headerRowIndex = r;
      break;
    }
  }

  console.log('Detection:');
  console.log(`  Header row: ${headerRowIndex}`);
  console.log(`  EMP ID Col: ${empIdCol}`);
  console.log(`  NAME Col: ${nameCol}`);
  console.log(`  Total W/D Col: ${totalWdCol}`);
  console.log(`  Total OT Hrs Col: ${totalOtCol}`);
  console.log(`  Day cols found: ${dayCols.size}`);

  // Fetch employees from SQLite
  const empRes = await client.execute('SELECT id, employee_code, name, current_client_id FROM employees');
  const empMap = new Map();
  for (const emp of empRes.rows) {
    empMap.set(emp.employee_code.toUpperCase(), emp);
  }

  let totalExpectedWd = 0;
  let totalExpectedOt = 0;
  const parsedEmployees = [];

  for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    const empCode = String(row[empIdCol] || '').trim().toUpperCase();
    if (!empCode || !empMap.has(empCode)) continue;

    const emp = empMap.get(empCode);
    const totalWd = Number(row[totalWdCol]) || 0;
    const totalOt = Number(row[totalOtCol]) || 0;

    totalExpectedWd += totalWd;
    totalExpectedOt += totalOt;

    // Collect daily marks for Nov 1..30
    const daysInMonth = 30; // November
    const eligibleDays = [];

    for (let d = 1; d <= daysInMonth; d++) {
      const col = dayCols.get(d);
      if (col === undefined) continue;
      const s = String(row[col] || '').trim().toUpperCase();
      if (s === 'P' || s === 'PRESENT') eligibleDays.push(d);
    }

    const otMap = new Map();
    if (totalOt > 0 && eligibleDays.length > 0) {
      const k = eligibleDays.length;
      const baseMin = Math.floor((totalOt * 60) / k);
      const remMin = Math.round(totalOt * 60) - (baseMin * k);
      for (let i = 0; i < k; i++) {
        const extra = i < remMin ? 1 : 0;
        otMap.set(eligibleDays[i], Math.round(((baseMin + extra) / 60) * 100) / 100);
      }
    }

    const dailyList = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const col = dayCols.get(d);
      if (col === undefined) continue;
      const raw = String(row[col] || '').trim().toUpperCase();
      if (!raw) continue; // mid-month joiners: skip dates before joining

      let status = 'UNMARKED';
      if (raw === 'P' || raw === 'PRESENT') status = 'P';
      else if (raw === 'A' || raw === 'ABSENT') status = 'A';
      else if (raw === 'WO' || raw === 'WD' || raw === 'OFF') status = 'WO';
      else if (raw === 'H' || raw === 'PH' || raw === 'HOLIDAY') status = 'H';
      else if (raw === 'HD') status = 'HD';

      const dateStr = `2026-11-${String(d).padStart(2, '0')}`;
      const dayOt = otMap.get(d) || 0;
      const regHours = status === 'P' ? 8.0 : status === 'HD' ? 4.0 : 0.0;
      const workHours = regHours + dayOt;

      dailyList.push({
        id: `att_${emp.id}_${dateStr}`,
        employee_id: emp.id,
        client_id: emp.current_client_id,
        date: dateStr,
        status,
        in_time: status === 'P' ? '09:00' : null,
        out_time: status === 'P' ? '18:00' : null,
        is_next_day: 0,
        working_hours: workHours,
        regular_hours: regHours,
        ot_hours: dayOt,
        approved_ot_hours: dayOt,
        break_minutes: status === 'P' ? 60 : 0,
        shift: 'General',
        remarks: 'Paharpur Working Nov 2026',
      });
    }

    parsedEmployees.push({ empCode, name: emp.name, totalWd, totalOt, dailyList });
  }

  console.log(`Parsed ${parsedEmployees.length} employees.`);
  console.log(`Total Expected W/D: ${totalExpectedWd}`);
  console.log(`Total Expected OT: ${totalExpectedOt}`);

  try {
    for (const p of parsedEmployees) {
      for (const rec of p.dailyList) {
        await client.execute({
          sql: `INSERT INTO daily_attendance (
                  id, employee_id, client_id, date, status, in_time, out_time,
                  is_next_day, working_hours, regular_hours, ot_hours, approved_ot_hours,
                  break_minutes, shift, remarks, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
                ON CONFLICT(employee_id, date) DO UPDATE SET
                  status = excluded.status,
                  in_time = excluded.in_time,
                  out_time = excluded.out_time,
                  is_next_day = excluded.is_next_day,
                  working_hours = excluded.working_hours,
                  regular_hours = excluded.regular_hours,
                  ot_hours = excluded.ot_hours,
                  approved_ot_hours = excluded.approved_ot_hours,
                  break_minutes = excluded.break_minutes,
                  shift = excluded.shift,
                  remarks = excluded.remarks,
                  updated_at = datetime('now')`,
          args: [
            rec.id, rec.employee_id, rec.client_id, rec.date, rec.status,
            rec.in_time, rec.out_time, rec.is_next_day, rec.working_hours,
            rec.regular_hours, rec.ot_hours, rec.approved_ot_hours,
            rec.break_minutes, rec.shift, rec.remarks
          ]
        });
      }
    }
  } catch (e) {
    console.error('Original error:', e);
    throw e;
  }

  // Aggregate check in SQLite
  const aggRes = await client.execute(`
    SELECT 
      COUNT(DISTINCT employee_id) as emp_count,
      COUNT(id) as total_records,
      COUNT(CASE WHEN status = 'P' THEN 1 END) as total_present,
      ROUND(SUM(ot_hours), 2) as db_tot_ot,
      ROUND(SUM(approved_ot_hours), 2) as db_tot_app_ot
    FROM daily_attendance
    WHERE date LIKE '2026-11%'
  `);

  console.log('\n--- SQLite Aggregation Verification ---');
  console.log(aggRes.rows[0]);

  // Check top 10 OT earners
  const topOt = await client.execute(`
    SELECT e.employee_code, e.name, COUNT(CASE WHEN d.status = 'P' THEN 1 END) as p_days, ROUND(SUM(d.ot_hours), 2) as ot
    FROM daily_attendance d
    JOIN employees e ON d.employee_id = e.id
    WHERE d.date LIKE '2026-11%'
    GROUP BY e.id
    ORDER BY ot DESC
    LIMIT 10
  `);
  console.log('\nTop 10 OT Earners:');
  console.table(topOt.rows);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
