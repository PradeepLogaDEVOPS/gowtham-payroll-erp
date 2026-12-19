import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { runMigrations } from '../lib/db/migrationRunner';
import {
  getCompanyYearCalendarMetrics,
  getCompanyMonthCalendarMetrics,
  savePersistedCalendarConfig,
} from '../lib/attendance/calendarConfigRepo';
import { calculateReferenceRates } from '../lib/salary/rateCalculator';
import { EarningsEngine, invalidateEarningsLedgerCache } from '../lib/salary/earningsEngine';
import { FormulaExecutionEngine } from '../lib/salary/formulaExecutionEngine';

describe('12-Month Reference Rate Preview & Monthly Earnings Integration', () => {
  const testDbFile = path.resolve(__dirname, 'test_12m_ref_rates.sqlite');
  let db: Client;
  let earningsEngine: EarningsEngine;
  let formulaEngine: FormulaExecutionEngine;

  const paharpurId = 'comp_paharpur_12m';
  const satSunClientId = 'comp_satsun_12m';
  const empPahId = 'emp_pah_12m';
  const empSatSunId = 'emp_satsun_12m';

  // User-specified test values:
  // Total Actual = ₹14,951; Basic + DA = ₹12,856
  const totalActual = 14951;
  const basicPlusDa = 12856;
  const actualBasic = 10000;
  const actualDa = 2856;
  const actualHra = 2095; // 10000 + 2856 + 2095 = 14951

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
            VALUES (?, 'Paharpur', 'CC-001', 'Admin', '9999999999', 'pah@example.com', 'active', ?, ?)`,
      args: [paharpurId, now, now],
    });
    await db.execute({
      sql: `INSERT INTO client_companies (id, name, code, contact_person, phone, email, status, created_at, updated_at)
            VALUES (?, 'SatSun Corp', 'CC-002', 'Admin', '9999999999', 'sat@example.com', 'active', ?, ?)`,
      args: [satSunClientId, now, now],
    });

    // Configure SatSun Corp with Saturday + Sunday [0, 6] weekly off in 2026-09 and a holiday on Oct 2 (Friday) + Oct 4 (Sunday - must not double count!)
    await db.execute({
      sql: `INSERT INTO company_work_calendar_configs (id, client_id, month, total_calendar_days, weekly_off_days, scheduled_working_days, policy_type, weekly_off_weekdays_json, is_locked, created_at, updated_at)
            VALUES ('cal_ss_sep', ?, '2026-09', 30, 8, 22, 'weekday_pattern', '[0,6]', 0, ?, ?)`,
      args: [satSunClientId, now, now],
    });
    await db.execute({
      sql: `INSERT INTO company_work_calendar_holidays (id, client_id, month, holiday_date, holiday_name, is_full_day, created_at)
            VALUES ('hol_ss_1', ?, '2026-10', '2026-10-02', 'Gandhi Jayanti', 1, ?),
                   ('hol_ss_2', ?, '2026-10', '2026-10-04', 'Sunday Overlap Holiday', 1, ?)`,
      args: [satSunClientId, now, satSunClientId, now],
    });

    // Insert employees & salary structures (intentionally store Sep's ₹575 / ₹62 on structure to verify Oct does NOT reuse Sep's rates!)
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
            VALUES (?, 'PPE001', ?, 'Paharpur Test Emp', '2025-01-01', 'Operator', 'Ops', '9999999999', 'active', ?, ?)`,
      args: [empPahId, paharpurId, now, now],
    });
    await db.execute({
      sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, version, effective_from, is_active, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise, rate_per_day_paise, incentive_rate_per_hour_paise, created_at, updated_at)
            VALUES ('sal_pah_1', ?, ?, 'monthly_fixed', 1495100, 1495100, 1, '2026-09-01', 1, 1000000, 285600, 209500, 0, 0, 1495100, 57500, 6200, ?, ?)`,
      args: [empPahId, paharpurId, now, now],
    });

    // Attendance for Sep (26 days) and Oct (27 days)
    for (let d = 1; d <= 30; d++) {
      const dt = `2026-09-${String(d).padStart(2, '0')}`;
      const status = new Date(2026, 8, d).getDay() === 0 ? 'WO' : 'P';
      await db.execute({
        sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, approved_ot_hours, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
        args: [`att_sep_${d}`, empPahId, paharpurId, dt, status, status === 'P' ? 8 : 0, status === 'P' ? 8 : 0, now, now],
      });
    }
    for (let d = 1; d <= 31; d++) {
      const dt = `2026-10-${String(d).padStart(2, '0')}`;
      const status = new Date(2026, 9, d).getDay() === 0 ? 'WO' : 'P';
      await db.execute({
        sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, working_hours, regular_hours, ot_hours, approved_ot_hours, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
        args: [`att_oct_${d}`, empPahId, paharpurId, dt, status, status === 'P' ? 8 : 0, status === 'P' ? 8 : 0, now, now],
      });
    }
  });

  afterAll(async () => {
    try { db.close(); } catch {}
    try { if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile); } catch {}
  });

  it('1. Calculates all 12 months of 2026 for Paharpur (Sunday WO, no holidays) and verifies Sep & Oct rates', async () => {
    const yearMetrics = await getCompanyYearCalendarMetrics(2026, paharpurId, db);
    expect(yearMetrics.length).toBe(12);

    const preview = yearMetrics.map((m) => {
      const rates = calculateReferenceRates({
        actualBasic,
        actualDa,
        actualBasicPlusDa: basicPlusDa,
        actualHra,
        totalActual,
        scheduledWorkingDays: m.scheduledWorkingDays,
      });
      return {
        month: m.monthStr,
        calendarDays: m.totalCalendarDays,
        weeklyOffs: m.weeklyOffDays,
        holidays: m.holidayDays,
        scheduledWorkingDays: m.scheduledWorkingDays,
        ratePerDay: rates.ratePerDay,
        incentiveRatePerHour: rates.incentiveRatePerHour,
      };
    });

    console.table(preview);

    // September 2026: 30 cal days, 4 Sundays -> 26 scheduled days, ₹575/day, ₹62/hr
    const sep = preview[8];
    expect(sep.calendarDays).toBe(30);
    expect(sep.weeklyOffs).toBe(4);
    expect(sep.holidays).toBe(0);
    expect(sep.scheduledWorkingDays).toBe(26);
    expect(sep.ratePerDay).toBe(575);
    expect(sep.incentiveRatePerHour).toBe(62);

    // October 2026: 31 cal days, 4 Sundays -> 27 scheduled days, ₹554/day, ₹60/hr
    const oct = preview[9];
    expect(oct.calendarDays).toBe(31);
    expect(oct.weeklyOffs).toBe(4);
    expect(oct.holidays).toBe(0);
    expect(oct.scheduledWorkingDays).toBe(27);
    expect(oct.ratePerDay).toBe(554);
    expect(oct.incentiveRatePerHour).toBe(60);

    // Every month has valid positive scheduled working days and formula-consistent rates
    for (const row of preview) {
      expect(row.scheduledWorkingDays).toBe(row.calendarDays - row.weeklyOffs - row.holidays);
      expect(row.ratePerDay).toBe(Math.round(totalActual / row.scheduledWorkingDays));
      expect(row.incentiveRatePerHour).toBe(Math.round(basicPlusDa / row.scheduledWorkingDays / 8));
    }
  });

  it('2. Calculates 12 months for a second company with Saturday+Sunday weekly offs and holidays without double counting', async () => {
    const yearMetrics = await getCompanyYearCalendarMetrics(2026, satSunClientId, db);
    expect(yearMetrics.length).toBe(12);

    // September 2026: 4 Sundays + 4 Saturdays = 8 W/O, 0 holidays => 22 scheduled working days
    const sep = yearMetrics[8];
    expect(sep.weeklyOffDays).toBe(8);
    expect(sep.holidayDays).toBe(0);
    expect(sep.scheduledWorkingDays).toBe(22);

    // October 2026: 4 Sundays + 5 Saturdays = 9 W/O, 1 non-overlapping holiday (Oct 2; Oct 4 Sunday is NOT double-counted) => 31 - 9 - 1 = 21 scheduled working days
    const oct = yearMetrics[9];
    expect(oct.weeklyOffDays).toBe(9);
    expect(oct.holidayDays).toBe(1);
    expect(oct.scheduledWorkingDays).toBe(21);

    const octRates = calculateReferenceRates({
      actualBasic,
      actualDa,
      actualBasicPlusDa: basicPlusDa,
      totalActual,
      scheduledWorkingDays: oct.scheduledWorkingDays,
    });
    expect(octRates.ratePerDay).toBe(Math.round(14951 / 21)); // 712
    expect(octRates.incentiveRatePerHour).toBe(Math.round(12856 / 21 / 8)); // 77
  });

  it('3. EarningsEngine and FormulaExecutionEngine use each payroll month scheduled days and never reuse September rates in October', async () => {
    invalidateEarningsLedgerCache();
    await formulaEngine.executePeriodFormulas({ month: '2026-09', clientId: paharpurId });
    await formulaEngine.executePeriodFormulas({ month: '2026-10', clientId: paharpurId });

    const sepLedger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-09', clientId: paharpurId });
    const octLedger = await earningsEngine.getMonthlyEarningsLedger({ month: '2026-10', clientId: paharpurId });

    expect(sepLedger.results[0].scheduledWorkingDays).toBe(26);
    expect(sepLedger.results[0].ratePerDay).toBe(575);
    expect(sepLedger.results[0].incentiveRatePerHour).toBe(62);

    expect(octLedger.results[0].scheduledWorkingDays).toBe(27);
    expect(octLedger.results[0].ratePerDay).toBe(554);
    expect(octLedger.results[0].incentiveRatePerHour).toBe(60);
  });
});
