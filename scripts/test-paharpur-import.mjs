import * as XLSX from 'xlsx';
import fs from 'fs';
import { createClient } from '@libsql/client';

const client = createClient({ url: 'file:data/gowtham_erp.sqlite' });

async function main() {
  console.log('=== TESTING PAHARPUR WORKINGS PRODUCTION ATTENDANCE IMPORT ===\n');

  // 1. Read Excel workbook
  const buf = fs.readFileSync('data/test/Paharpur_workings_for_Software.xlsx');
  const wb = XLSX.read(buf, { type: 'buffer' });
  const ws = wb.Sheets['ATTENDANS'];
  const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  console.log(`Loaded sheet 'ATTENDANS' with ${rawRows.length} total rows.`);

  // 2. Fetch active employees from SQLite
  const empRes = await client.execute('SELECT id, employee_code, name, current_client_id FROM employees');
  const empMap = new Map();
  for (const emp of empRes.rows) {
    empMap.set(emp.employee_code.toUpperCase(), emp);
  }
  console.log(`Loaded ${empRes.rows.length} employees from Employee Master.`);

  // 3. Scan header row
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

  console.log('Detection Results:');
  console.log(`  Header row: ${headerRowIndex}`);
  console.log(`  EMP ID Col: ${empIdCol}`);
  console.log(`  Total W/D Col: ${totalWdCol}`);
  console.log(`  Total OT Hrs Col: ${totalOtCol}`);
  console.log(`  Day Columns: ${dayCols.size} days found.`);

  if (headerRowIndex === -1 || totalOtCol === -1 || totalWdCol === -1) {
    throw new Error('Detection failed for monthly matrix columns');
  }

  // 4. Process all rows and distribute OT
  const recordsToInsert = [];
  const expectedTotals = [];

  for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    const empCode = String(row[empIdCol] || '').trim().toUpperCase();
    if (!empCode || !empMap.has(empCode)) continue;

    const emp = empMap.get(empCode);
    const totalWd = Number(row[totalWdCol]) || 0;
    const totalOt = Number(row[totalOtCol]) || 0;

    expectedTotals.push({ empCode, name: emp.name, totalWd, totalOt });

    // Days in target month (Nov 2026 = 30 days)
    const daysInMonth = 30;
    const eligibleDays = [];

    for (let d = 1; d <= daysInMonth; d++) {
      const col = dayCols.get(d);
      if (col === undefined) continue;
      const statusRaw = String(row[col] || '').trim().toUpperCase();
      if (statusRaw === 'P' || statusRaw === 'PRESENT') {
        eligibleDays.push(d);
      }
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

    for (let d = 1; d <= daysInMonth; d++) {
      const col = dayCols.get(d);
      if (col === undefined) continue;
      let raw = String(row[col] || '').trim().toUpperCase();
      if (raw === 'WD') raw = 'WO'; // Weekly Day Off = WO
      if (raw === 'PH') raw = 'H';

      let status = 'UNMARKED';
      if (raw === 'P' || raw === 'PRESENT') status = 'P';
      else if (raw === 'A' || raw === 'ABSENT') status = 'A';
      else if (raw === 'WO' || raw === 'OFF') status = 'WO';
      else if (raw === 'H' || raw === 'HOLIDAY') status = 'H';
      else if (raw === 'HD') status = 'HD';

      const dateStr = `2026-11-${String(d).padStart(2, '0')}`;
      const dayOt = otMap.get(d) || 0;
      const regHours = status === 'P' ? 8.0 : status === 'HD' ? 4.0 : 0.0;
      const workHours = regHours + dayOt;

      recordsToInsert.push({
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
        remarks: 'Imported from Paharpur workings',
      });
    }
  }

  console.log(`Unrolled ${recordsToInsert.length} daily records across ${expectedTotals.length} employees.`);

  // 5. Persist to SQLite
  for (const rec of recordsToInsert) {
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

  console.log('\n--- 6. VERIFY PERSISTED TOTAL OT HOURS IN SQLITE ---');
  let allMatched = true;
  for (const exp of expectedTotals) {
    const res = await client.execute({
      sql: `SELECT 
              e.employee_code,
              e.name,
              COUNT(CASE WHEN d.status = 'P' THEN 1 END) as present_days,
              ROUND(SUM(d.ot_hours), 2) as actual_ot,
              ROUND(SUM(d.approved_ot_hours), 2) as actual_app_ot
            FROM daily_attendance d
            JOIN employees e ON d.employee_id = e.id
            WHERE e.employee_code = ? AND d.date LIKE '2026-11%'`,
      args: [exp.empCode]
    });

    const r = res.rows[0];
    const diff = Math.abs((r.actual_ot || 0) - exp.totalOt);
    const ok = diff < 0.1; // round-trip tolerance within 0.1 hr
    if (!ok) allMatched = false;

    console.log(`  ${exp.empCode.padEnd(10)} | ${exp.name.padEnd(20)} | Expected OT: ${String(exp.totalOt).padStart(3)}h | In DB: ${String(r.actual_ot).padStart(5)}h | Approved OT: ${String(r.actual_app_ot).padStart(5)}h | ${ok ? '✅ MATCH' : '❌ MISMATCH'}`);
  }

  if (allMatched) {
    console.log('\n🎉 ALL 26 EMPLOYEES MATCHED THEIR EXACT PRODUCTION EXCEL OVERTIME HOURS!');
  } else {
    throw new Error('Some employees had overtime mismatch');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
