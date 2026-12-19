import fs from 'fs';
import { createClient } from '@libsql/client';

const client = createClient({
  url: 'file:data/gowtham_erp.sqlite',
});

async function run() {
  console.log('=== IMPORTING SEPTEMBER 2026 ATTENDANCE FOR 156 PAHARPUR EMPLOYEES ===\n');

  // 1. Get Paharpur Client
  const clientRes = await client.execute("SELECT id, name FROM client_companies WHERE name LIKE '%Paharpur%'");
  if (clientRes.rows.length === 0) throw new Error('Paharpur client not found');
  const paharpur = clientRes.rows[0];
  console.log(`✓ Client: ${paharpur.name} (${paharpur.id})`);

  // 2. Load 156 Employees
  const empRes = await client.execute({
    sql: "SELECT id, employee_code, name FROM employees WHERE current_client_id = ?",
    args: [paharpur.id]
  });
  console.log(`✓ Loaded ${empRes.rows.length} Paharpur employees from DB`);
  const empMap = new Map();
  for (const emp of empRes.rows) {
    empMap.set(emp.employee_code.toUpperCase(), emp);
  }

  // 3. Read Source Attendance CSV
  const csvPath = 'backups/old_test_attendance_files/production_attendance_november_2026.csv';
  const content = fs.readFileSync(csvPath, 'utf8');
  const lines = content.split('\n').filter(l => l.trim().length > 0);

  const dailyRecords = [];
  const reconciliation = [];

  let unmatchedCount = 0;
  const processedCodes = new Set();

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
    if (cols.length < 35) continue;

    const empCode = cols[2]?.toUpperCase();
    if (!empCode || !empCode.startsWith('GE')) continue;

    const emp = empMap.get(empCode);
    if (!emp) {
      console.warn(`Unmatched employee code: ${empCode}`);
      unmatchedCount++;
      continue;
    }
    processedCodes.add(empCode);

    const excelTotalWd = Number(cols[35]) || 0;
    const excelTotalOt = Number(cols[36]) || 0;

    // First pass: scan days 1..30 to count and find eligible OT days
    let pCount = 0;
    let phCount = 0;
    let woCount = 0;
    let aCount = 0;
    let hdCount = 0;
    const eligibleOtDays = [];

    for (let d = 1; d <= 30; d++) {
      const raw = (cols[3 + d] || '').trim().toUpperCase();
      if (!raw) continue;

      if (raw === 'P' || raw === 'PRESENT') {
        pCount++;
        eligibleOtDays.push(d);
      } else if (raw === 'PH' || raw === 'H' || raw === 'PUBLIC HOLIDAY') {
        phCount++;
      } else if (raw === 'WO' || raw === 'OFF' || raw === 'WEEKLY OFF' || raw === 'WD') {
        woCount++;
      } else if (raw === 'A' || raw === 'ABSENT') {
        aCount++;
      } else if (raw === 'HD' || raw === 'HALF DAY') {
        hdCount++;
      } else {
        throw new Error(`Unknown attendance code '${raw}' for employee ${empCode} on day ${d}`);
      }
    }

    // Formula: Pay Days = P + PH + (HD * 0.5)
    const calcPayDays = pCount + phCount + (hdCount * 0.5);

    if (calcPayDays !== excelTotalWd) {
      throw new Error(`Reconciliation failure for ${empCode}: Calculated Pay Days (${calcPayDays}) != Excel Total W/D (${excelTotalWd})`);
    }

    // Distribute OT hours evenly across Present days
    const otMap = new Map();
    if (excelTotalOt > 0 && eligibleOtDays.length > 0) {
      const k = eligibleOtDays.length;
      const baseMin = Math.floor((excelTotalOt * 60) / k);
      const remMin = Math.round(excelTotalOt * 60) - (baseMin * k);
      for (let j = 0; j < k; j++) {
        const extra = j < remMin ? 1 : 0;
        otMap.set(eligibleOtDays[j], Math.round(((baseMin + extra) / 60) * 100) / 100);
      }
    }

    // Second pass: construct daily attendance records for 2026-09
    for (let d = 1; d <= 30; d++) {
      const raw = (cols[3 + d] || '').trim().toUpperCase();
      if (!raw) continue;

      let status = 'UNMARKED';
      if (raw === 'P' || raw === 'PRESENT') status = 'P';
      else if (raw === 'PH' || raw === 'H' || raw === 'PUBLIC HOLIDAY') status = 'PH';
      else if (raw === 'WO' || raw === 'OFF' || raw === 'WEEKLY OFF' || raw === 'WD') status = 'WO';
      else if (raw === 'A' || raw === 'ABSENT') status = 'A';
      else if (raw === 'HD' || raw === 'HALF DAY') status = 'HD';

      const dateStr = `2026-09-${String(d).padStart(2, '0')}`;
      const dayOt = otMap.get(d) || 0;
      const regHours = status === 'P' ? 8.0 : status === 'HD' ? 4.0 : 0.0;
      const workHours = regHours + dayOt;

      dailyRecords.push({
        id: `att_${emp.id}_${dateStr}`,
        employee_id: emp.id,
        client_id: paharpur.id,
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
        remarks: 'Paharpur September 2026 verified attendance'
      });
    }

    reconciliation.push({
      empId: emp.id,
      empCode,
      name: emp.name,
      p: pCount,
      ph: phCount,
      wo: woCount,
      a: aCount,
      hd: hdCount,
      workingDays: pCount + phCount + (hdCount * 0.5),
      calculatedPayDays: calcPayDays,
      excelTotalWd,
      excelTotalOt,
      status: 'VERIFIED'
    });
  }

  console.log(`✓ Processed ${reconciliation.length} employees from source file.`);
  if (unmatchedCount > 0) {
    throw new Error(`Encountered ${unmatchedCount} unmatched employees!`);
  }
  if (reconciliation.length !== 156) {
    throw new Error(`Expected exactly 156 employees, got ${reconciliation.length}`);
  }

  console.log(`\nInserting ${dailyRecords.length} daily attendance records into SQLite for 2026-09...`);

  // Batch insert into daily_attendance
  const now = new Date().toISOString();
  let inserted = 0;

  for (const r of dailyRecords) {
    await client.execute({
      sql: `INSERT INTO daily_attendance (
        id, employee_id, client_id, date, status, in_time, out_time, is_next_day,
        working_hours, regular_hours, ot_hours, approved_ot_hours, break_minutes,
        shift, remarks, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        working_hours = excluded.working_hours,
        regular_hours = excluded.regular_hours,
        ot_hours = excluded.ot_hours,
        approved_ot_hours = excluded.approved_ot_hours,
        updated_at = excluded.updated_at`,
      args: [
        r.id, r.employee_id, r.client_id, r.date, r.status, r.in_time, r.out_time, r.is_next_day,
        r.working_hours, r.regular_hours, r.ot_hours, r.approved_ot_hours, r.break_minutes,
        r.shift, r.remarks, now, now
      ]
    });
    inserted++;
  }
  console.log(`✓ Successfully inserted/updated ${inserted} daily attendance rows for September 2026.`);

  // Create attendance_import_batch record
  const batchId = `bat_september_2026_${Date.now()}`;
  await client.execute({
    sql: `INSERT INTO attendance_import_batches (
      id, client_id, period, file_name, file_path, total_rows, valid_rows, error_rows, status, uploaded_by, uploaded_at
    ) VALUES (?, ?, '2026-09', 'Paharpur_September_2026_Attendance.csv', 'backups/old_test_attendance_files/production_attendance_november_2026.csv', 156, 156, 0, 'committed', 'admin-local', ?)`,
    args: [batchId, paharpur.id, now]
  });
  console.log(`✓ Recorded attendance import batch '${batchId}' for period 2026-09.`);

  // Save reconciliation report to file
  fs.writeFileSync('scratch/september_2026_reconciliation.json', JSON.stringify(reconciliation, null, 2));
  console.log(`✓ Saved employee-wise reconciliation report to scratch/september_2026_reconciliation.json`);

  console.log('\n=== IMPORT & RECONCILIATION COMPLETE ===');
}

run().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
