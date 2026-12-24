import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createClient, type Client } from '@libsql/client';
import { initDatabase } from '@/lib/db/schema';
import {
  getCompanyMonthCalendarMetrics,
  savePersistedCalendarConfig,
} from '@/lib/attendance/calendarConfigRepo';
import { calculateReferenceRates } from '@/lib/salary/rateCalculator';
import { FormulaExecutionEngine } from '@/lib/salary/formulaExecutionEngine';

let tmpDir: string;
let dbPath: string;
let db: Client;

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-sched-wd-'));
  dbPath = path.join(tmpDir, 'disposable_calendar.sqlite');
  process.env.PAYROLL_DB_PATH = dbPath;

  db = createClient({ url: `file:${dbPath}` });
  await initDatabase(db);

  // Also verify Migration 025 executes cleanly on a pre-025 disposable table
  const migDbPath = path.join(tmpDir, 'disposable_mig025.sqlite');
  const migDb = createClient({ url: `file:${migDbPath}` });
  await migDb.execute(`
    CREATE TABLE company_work_calendar_configs (
      id TEXT PRIMARY KEY,
      client_id TEXT,
      month TEXT NOT NULL,
      total_calendar_days INTEGER NOT NULL,
      weekly_off_days INTEGER NOT NULL DEFAULT 4,
      scheduled_working_days INTEGER NOT NULL,
      policy_type TEXT NOT NULL DEFAULT 'standard_4_offs',
      weekly_off_weekdays_json TEXT,
      payroll_salary_divisor REAL DEFAULT NULL,
      notes TEXT,
      created_by TEXT,
      approved_by TEXT,
      is_locked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  const mig025 = fs.readFileSync(
    path.join(process.cwd(), 'migrations', '025_manual_scheduled_working_days.sql'),
    'utf8'
  );
  await migDb.execute(mig025);
  const cols = await migDb.execute(`PRAGMA table_info(company_work_calendar_configs)`);
  expect(cols.rows.some((r: any) => r.name === 'manual_scheduled_working_days')).toBe(true);
  migDb.close();

  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
          VALUES ('comp_A', 'CC-001', 'Company Alpha', 'Admin A', '9999999991', 'a@test.local', 'active', ?, ?),
                 ('comp_B', 'CC-002', 'Company Beta', 'Admin B', '9999999992', 'b@test.local', 'active', ?, ?)`,
    args: [now, now, now, now],
  });
});

afterAll(() => {
  try {
    db?.close();
  } catch {}
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});

describe('Company-Wise Manual Scheduled Working Days Override', () => {
  it('defaults to automatic calculation when manual_scheduled_working_days is NULL', async () => {
    const saveRes = await savePersistedCalendarConfig({
      month: '2026-11',
      clientId: 'comp_A',
      weeklyOffDays: 4,
      policyType: 'custom_count',
      weeklyOffWeekdays: [0],
      payrollSalaryDivisor: 30,
      manualScheduledWorkingDays: null,
      userEmail: 'superadmin@test.local',
      customDb: db,
    });
    expect(saveRes.ok).toBe(true);

    const metrics = await getCompanyMonthCalendarMetrics('2026-11', 'comp_A', db);
    expect(metrics.totalCalendarDays).toBe(30);
    expect(metrics.weeklyOffDays).toBe(4);
    expect(metrics.scheduledWorkingDays).toBe(26);
    expect(metrics.autoScheduledWorkingDays).toBe(26);
    expect(metrics.isScheduledWorkingDaysManual).toBe(false);
    expect(metrics.payrollSalaryDivisor).toBe(30);
  });

  it('overrides Scheduled Working Days independently without altering Weekly Offs, Calendar Days, or Salary Divisor', async () => {
    const saveRes = await savePersistedCalendarConfig({
      month: '2026-11',
      clientId: 'comp_A',
      weeklyOffDays: 4,
      policyType: 'custom_count',
      weeklyOffWeekdays: [0],
      payrollSalaryDivisor: 30,
      manualScheduledWorkingDays: 27,
      userEmail: 'superadmin@test.local',
      customDb: db,
    });
    expect(saveRes.ok).toBe(true);

    const metricsA = await getCompanyMonthCalendarMetrics('2026-11', 'comp_A', db);
    expect(metricsA.totalCalendarDays).toBe(30);
    expect(metricsA.weeklyOffDays).toBe(4);
    expect(metricsA.scheduledWorkingDays).toBe(27);
    expect(metricsA.autoScheduledWorkingDays).toBe(26);
    expect(metricsA.isScheduledWorkingDaysManual).toBe(true);
    expect(metricsA.payrollSalaryDivisor).toBe(30);

    // Company B in the same month remains isolated (automatic 25 days for 5 Sundays in Nov 2026)
    const metricsB = await getCompanyMonthCalendarMetrics('2026-11', 'comp_B', db);
    expect(metricsB.scheduledWorkingDays).toBe(25);
    expect(metricsB.isScheduledWorkingDaysManual).toBe(false);

    // Company A in Oct 2026 remains unaffected
    const metricsAOct = await getCompanyMonthCalendarMetrics('2026-10', 'comp_A', db);
    expect(metricsAOct.scheduledWorkingDays).toBe(27); // 31 - 4 Sundays in Oct 2026
    expect(metricsAOct.isScheduledWorkingDaysManual).toBe(false);
  });

  it('validates manual bounds (1..calendarDays) and clears override back to automatic', async () => {
    const invalidZero = await savePersistedCalendarConfig({
      month: '2026-11',
      clientId: 'comp_A',
      weeklyOffDays: 4,
      manualScheduledWorkingDays: 0,
      userEmail: 'superadmin@test.local',
      customDb: db,
    });
    expect(invalidZero.ok).toBe(false);

    const invalidHigh = await savePersistedCalendarConfig({
      month: '2026-11',
      clientId: 'comp_A',
      weeklyOffDays: 4,
      manualScheduledWorkingDays: 31,
      userEmail: 'superadmin@test.local',
      customDb: db,
    });
    expect(invalidHigh.ok).toBe(false);

    // Clear override -> returns to 26
    const cleared = await savePersistedCalendarConfig({
      month: '2026-11',
      clientId: 'comp_A',
      weeklyOffDays: 4,
      policyType: 'custom_count',
      weeklyOffWeekdays: [0],
      payrollSalaryDivisor: 30,
      manualScheduledWorkingDays: null,
      userEmail: 'superadmin@test.local',
      customDb: db,
    });
    expect(cleared.ok).toBe(true);
    const metricsA = await getCompanyMonthCalendarMetrics('2026-11', 'comp_A', db);
    expect(metricsA.scheduledWorkingDays).toBe(26);
    expect(metricsA.isScheduledWorkingDaysManual).toBe(false);
  });

  it('applies resolved Scheduled Working Days to Rate/Day, Inc. Rate/Hr, EL Wages, and Other Allowance while keeping Salary Divisor independent', async () => {
    // Re-apply 27 manual Scheduled Working Days for Company A (payrollSalaryDivisor = 30)
    await savePersistedCalendarConfig({
      month: '2026-11',
      clientId: 'comp_A',
      weeklyOffDays: 4,
      policyType: 'custom_count',
      weeklyOffWeekdays: [0],
      payrollSalaryDivisor: 30,
      manualScheduledWorkingDays: 27,
      userEmail: 'superadmin@test.local',
      customDb: db,
    });

    const metricsA = await getCompanyMonthCalendarMetrics('2026-11', 'comp_A', db);
    const rates = calculateReferenceRates({
      actualBasic: 6000,
      actualDa: 7500,
      totalActual: 15600,
      scheduledWorkingDays: metricsA.scheduledWorkingDays,
    });
    expect(rates.ratePerDay).toBe(Math.round(15600 / 27));
    expect(rates.incentiveRatePerHour).toBe(Math.round((6000 + 7500) / 27 / 8));

    const engine = new FormulaExecutionEngine(db);
    await engine.preloadActiveFormulas('2026-11');
    const evalRes = await engine.evaluateEmployeeFormulas({
      employeeId: 'emp_1',
      employeeCode: 'E001',
      employeeName: 'Test Worker',
      clientId: 'comp_A',
      month: '2026-11',
      actualBasic: 6000,
      actualDa: 7500,
      actualBasicPlusDa: 13500,
      actualHra: 0,
      actualOtherAllowance: 1500,
      actualElWages: 600,
      totalActual: 15600,
      earnedBasic: 0,
      earnedDa: 0,
      earnedBasicPlusDa: 0,
      earnedHra: 0,
      earnedOtherAllowance: 0,
      earnedElWages: 0,
      calendarDays: metricsA.totalCalendarDays,
      scheduledWorkingDays: metricsA.scheduledWorkingDays,
      scheduledWeeklyOffDays: metricsA.weeklyOffDays,
      payrollSalaryDivisor: metricsA.payrollSalaryDivisor,
      workingDays: 26,
      payableDays: 26,
      presentDays: 25,
      publicHolidays: 1,
      absentDays: 0,
      weeklyOffs: 4,
      halfDays: 0,
      otHours: 0,
      incentiveHours: 0,
    });

    // Basic & DA use payrollSalaryDivisor (30)
    expect(evalRes.earnedBasic).toBe(Math.round((6000 / 30) * 26));
    expect(evalRes.earnedDa).toBe(Math.round((7500 / 30) * 26));
    // EL Wages & Other Allowance use manual Scheduled Working Days (27)
    expect(evalRes.earnedElWages).toBe(Math.round((600 / 27) * 26));
    expect(evalRes.earnedOtherAllowance).toBe(Math.round((1500 / 27) * 26));
  });

  it('blocks manual Scheduled Working Days changes when payroll run is locked', async () => {
    const now = new Date().toISOString();
    await db.execute({
      sql: `INSERT INTO payroll_runs (
              id, payroll_period, client_id, status, employee_count,
              created_at, updated_at
            ) VALUES ('run_lock_1', '2026-11', 'comp_A', 'locked', 1, ?, ?)`,
      args: [now, now],
    });

    const lockedRes = await savePersistedCalendarConfig({
      month: '2026-11',
      clientId: 'comp_A',
      weeklyOffDays: 4,
      manualScheduledWorkingDays: 25,
      userEmail: 'superadmin@test.local',
      customDb: db,
    });
    expect(lockedRes.ok).toBe(false);
    expect(lockedRes.message).toContain('locked');
  });

  it('persists December 2026 manual Scheduled Working Days = 26 with Calendar Days = 31 and Weekly Offs = 4 without reverting to 27', async () => {
    const saveDec = await savePersistedCalendarConfig({
      month: '2026-12',
      clientId: 'comp_A',
      weeklyOffDays: 4,
      policyType: 'weekday_pattern',
      weeklyOffWeekdays: [0],
      manualScheduledWorkingDays: 26,
      userEmail: 'superadmin@test.local',
      customDb: db,
    });
    expect(saveDec.ok).toBe(true);

    const decMetrics = await getCompanyMonthCalendarMetrics('2026-12', 'comp_A', db);
    expect(decMetrics.totalCalendarDays).toBe(31);
    expect(decMetrics.weeklyOffDays).toBe(4);
    expect(decMetrics.scheduledWorkingDays).toBe(26);
    expect(decMetrics.autoScheduledWorkingDays).toBe(27);
    expect(decMetrics.isScheduledWorkingDaysManual).toBe(true);
  });
});
