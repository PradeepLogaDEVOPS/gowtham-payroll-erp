import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { runMigrations } from '../lib/db/migrationRunner';
import {
  getEmployeeMonthlyAttendanceMapping,
  confirmEmployeeMonthlyAttendanceMapping,
} from '../lib/salary/monthlyAttendanceMapping';
import { EarningsEngine, invalidateEarningsLedgerCache } from '../lib/salary/earningsEngine';
import { FormulaExecutionEngine } from '../lib/salary/formulaExecutionEngine';

describe('Month-Wise Attendance Mapping & Sep -> Oct -> Nov Switching', () => {
  const testDbFile = path.resolve(__dirname, 'test_month_mapping.sqlite');
  let db: Client;
  let earningsEngine: EarningsEngine;
  let formulaEngine: FormulaExecutionEngine;

  const compPah = 'comp_pah_map';
  const compAmm = 'comp_amm_map';
  const empPah1 = 'emp_pah_ravi';
  const empPah2 = 'emp_pah_roja';
  const empAmm1 = 'emp_amm_ravi';

  beforeAll(async () => {
    if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
    db = createClient({ url: `file:${testDbFile}` });
    await runMigrations(db);
    try {
      await db.execute(`ALTER TABLE monthly_earnings_records ADD COLUMN is_other_allowance_overridden INTEGER DEFAULT 0`);
    } catch {}

    earningsEngine = new EarningsEngine(db);
    formulaEngine = new FormulaExecutionEngine(db);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO client_companies (id, name, code, contact_person, phone, email, status, created_at, updated_at)
            VALUES (?, 'Paharpur', 'CC-001', 'Admin', '9999999999', 'p@ex.com', 'active', ?, ?),
                   (?, 'Ammega', 'CC-002', 'Admin', '9999999999', 'a@ex.com', 'active', ?, ?)`,
      args: [compPah, now, now, compAmm, now, now],
    });

    // Two companies with identical employee name "RAVI KUMAR"
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, old_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
            VALUES (?, 'PPE001', 'GE3P0001', ?, 'RAVI KUMAR', '2025-01-01', 'Operator', 'Ops', '9999999999', 'active', ?, ?),
                   (?, 'PPE002', 'GE3P0002', ?, 'ROJA', '2025-01-01', 'Helper', 'Ops', '9999999999', 'active', ?, ?),
                   (?, 'AME001', 'AM001', ?, 'RAVI KUMAR', '2025-01-01', 'Operator', 'Ops', '9999999999', 'active', ?, ?)`,
      args: [empPah1, compPah, now, now, empPah2, compPah, now, now, empAmm1, compAmm, now, now],
    });

    // Salary structures (Total Actual = 14951, Basic+DA = 12856)
    for (const [sid, eid, cid] of [
      ['sal_1', empPah1, compPah],
      ['sal_2', empPah2, compPah],
      ['sal_3', empAmm1, compAmm],
    ]) {
      await db.execute({
        sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, version, effective_from, is_active, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise, rate_per_day_paise, incentive_rate_per_hour_paise, created_at, updated_at)
              VALUES (?, ?, ?, 'monthly_fixed', 1495100, 1495100, 1, '2026-09-01', 1, 1000000, 285600, 209500, 0, 0, 1495100, 0, 0, ?, ?)`,
        args: [sid, eid, cid, now, now],
      });
    }

    await db.execute({
      sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
            VALUES ('admin', 'admin@example.com', 'hash', 'Admin User', 'superAdmin', 1, ?, ?)`,
      args: [now, now],
    });

    // Import batches for Sep & Oct only (Nov has NO import)
    await db.execute({
      sql: `INSERT INTO attendance_import_batches (id, client_id, period, file_name, file_path, total_rows, valid_rows, error_rows, status, uploaded_by, uploaded_at)
            VALUES ('bat_sep', ?, '2026-09', 'Sep_2026_Paharpur.xlsx', 'upload', 60, 60, 0, 'committed', 'admin', ?),
                   ('bat_oct', ?, '2026-10', 'Oct_2026_Paharpur.xlsx', 'upload', 62, 62, 0, 'committed', 'admin', ?)`,
      args: [compPah, now, compPah, now],
    });

    // September 2026: PPE001 (P=24, A=2, WO=4, OT=10.5h), PPE002 (P=26, WO=4, OT=5.0h)
    for (let d = 1; d <= 30; d++) {
      const dt = `2026-09-${String(d).padStart(2, '0')}`;
      const isSun = new Date(2026, 8, d).getDay() === 0;
      const st1 = isSun ? 'WO' : d <= 2 ? 'A' : 'P';
      const st2 = isSun ? 'WO' : 'P';
      const ot1 = d === 3 ? 10.5 : 0;
      const ot2 = d === 3 ? 5.0 : 0;
      await db.execute({
        sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, approved_ot_hours, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          `s1_${d}`, empPah1, compPah, dt, st1, st1 === 'P' ? 8 + ot1 : 0, st1 === 'P' ? 8 : 0, ot1, ot1, now, now,
          `s2_${d}`, empPah2, compPah, dt, st2, st2 === 'P' ? 8 + ot2 : 0, st2 === 'P' ? 8 : 0, ot2, ot2, now, now,
        ],
      });
    }

    // October 2026: PPE001 (P=25, PH=1, A=1, WO=4, OT=18.25h), PPE002 (P=27, WO=4, OT=12.0h)
    for (let d = 1; d <= 31; d++) {
      const dt = `2026-10-${String(d).padStart(2, '0')}`;
      const isSun = new Date(2026, 9, d).getDay() === 0;
      const st1 = isSun ? 'WO' : d === 2 ? 'PH' : d === 3 ? 'A' : 'P';
      const st2 = isSun ? 'WO' : 'P';
      const ot1 = d === 5 ? 18.25 : 0;
      const ot2 = d === 5 ? 12.0 : 0;
      await db.execute({
        sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, approved_ot_hours, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          `o1_${d}`, empPah1, compPah, dt, st1, st1 === 'P' ? 8 + ot1 : 0, st1 === 'P' ? 8 : 0, ot1, ot1, now, now,
          `o2_${d}`, empPah2, compPah, dt, st2, st2 === 'P' ? 8 + ot2 : 0, st2 === 'P' ? 8 : 0, ot2, ot2, now, now,
        ],
      });
    }

    // Ammega RAVI KUMAR has completely different October attendance (P=10, A=17, WO=4, OT=2.0h)
    for (let d = 1; d <= 31; d++) {
      const dt = `2026-10-${String(d).padStart(2, '0')}`;
      const isSun = new Date(2026, 9, d).getDay() === 0;
      const st = isSun ? 'WO' : d <= 12 ? 'P' : 'A';
      const ot = d === 1 ? 2.0 : 0;
      await db.execute({
        sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, approved_ot_hours, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [`a1_${d}`, empAmm1, compAmm, dt, st, st === 'P' ? 8 + ot : 0, st === 'P' ? 8 : 0, ot, ot, now, now],
      });
    }
  });

  afterAll(async () => {
    try { db.close(); } catch {}
    try { if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile); } catch {}
  });

  it('1. Automatically switches September -> October -> November per employee without reusing prior month data', async () => {
    const tableRows: any[] = [];

    for (const [eid, code] of [
      [empPah1, 'PPE001'],
      [empPah2, 'PPE002'],
    ]) {
      const sep = await getEmployeeMonthlyAttendanceMapping({ clientId: compPah, employeeId: eid, year: 2026, month: 9, customDb: db });
      const oct = await getEmployeeMonthlyAttendanceMapping({ clientId: compPah, employeeId: eid, year: 2026, month: 10, customDb: db });
      const nov = await getEmployeeMonthlyAttendanceMapping({ clientId: compPah, employeeId: eid, year: 2026, month: 11, customDb: db });

      for (const m of [sep.preview, oct.preview, nov.preview]) {
        tableRows.push({
          erpId: code,
          name: m.employeeName,
          period: m.period,
          status: m.mappingStatus,
          schedWD: m.scheduledWorkingDays,
          payable: m.payableDays,
          otHours: m.otHours,
          ratePerDay: m.ratePerDay,
          incRateHr: m.incentiveRatePerHour,
          blocked: m.payrollBlocked,
        });
      }

      if (code === 'PPE001') {
        expect(sep.preview.payableDays).toBe(24);
        expect(sep.preview.otHours).toBe(10.5);
        expect(sep.preview.ratePerDay).toBe(575);
        expect(sep.preview.payrollBlocked).toBe(false);

        expect(oct.preview.payableDays).toBe(26); // 25 P + 1 PH
        expect(oct.preview.otHours).toBe(18.25);
        expect(oct.preview.ratePerDay).toBe(554);
        expect(oct.preview.payrollBlocked).toBe(false);
      } else {
        expect(sep.preview.payableDays).toBe(26);
        expect(sep.preview.otHours).toBe(5);
        expect(oct.preview.payableDays).toBe(27);
        expect(oct.preview.otHours).toBe(12);
      }

      // November has NO attendance uploaded -> Not Imported & Payroll Blocked
      expect(nov.preview.mappingStatus).toBe('Not Imported');
      expect(nov.preview.payrollBlocked).toBe(true);
      expect(nov.preview.payableDays).toBe(0);
      expect(nov.preview.otHours).toBe(0);

      // 12-month tracking array reflects Sep/Oct Imported and Nov Not Imported
      expect(nov.yearTracking[8].importStatus).toBe('Imported');
      expect(nov.yearTracking[9].importStatus).toBe('Imported');
      expect(nov.yearTracking[10].importStatus).toBe('Not Imported');
    }

    console.table(tableRows);
  });

  it('2. Blocks November earnings/payroll when attendance is Not Imported while Sep & Oct calculate independently', async () => {
    invalidateEarningsLedgerCache();
    const sepExec = await formulaEngine.executePeriodFormulas({ month: '2026-09', clientId: compPah });
    const octExec = await formulaEngine.executePeriodFormulas({ month: '2026-10', clientId: compPah });
    const novExec = await formulaEngine.executePeriodFormulas({ month: '2026-11', clientId: compPah });

    expect(sepExec.processedCount).toBe(2);
    expect(octExec.processedCount).toBe(2);
    expect(novExec.processedCount).toBe(0); // Blocked for month with no attendance!

    const novLedger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-11', clientId: compPah });
    expect(novLedger.results.length).toBe(0);
  });

  it('3. Isolates identical employee names across two companies and enforces confirmation overwrite protection', async () => {
    // RAVI KUMAR in Paharpur vs Ammega
    const pahRavi = await getEmployeeMonthlyAttendanceMapping({ clientId: compPah, employeeId: empPah1, year: 2026, month: 10, customDb: db });
    const ammRavi = await getEmployeeMonthlyAttendanceMapping({ clientId: compAmm, employeeId: empAmm1, year: 2026, month: 10, customDb: db });

    expect(pahRavi.preview.otHours).toBe(18.25);
    expect(ammRavi.preview.otHours).toBe(2);

    // Cross-company access must fail
    await expect(
      getEmployeeMonthlyAttendanceMapping({ clientId: compPah, employeeId: empAmm1, year: 2026, month: 10, customDb: db })
    ).rejects.toThrow(/does not belong to selected client company/);

    // Confirming mapping writes audit log and prevents silent overwrite
    const confirmed = await confirmEmployeeMonthlyAttendanceMapping({
      clientId: compPah,
      employeeId: empPah1,
      year: 2026,
      month: 10,
      sourceEmployeeId: 'GE3P0001',
      userEmail: 'admin@example.com',
      customDb: db,
    });
    expect(confirmed.mappingStatus).toBe('Confirmed');

    await expect(
      confirmEmployeeMonthlyAttendanceMapping({
        clientId: compPah,
        employeeId: empPah1,
        year: 2026,
        month: 10,
        userEmail: 'admin@example.com',
        customDb: db,
      })
    ).rejects.toThrow(/already Confirmed/);
  });
});
