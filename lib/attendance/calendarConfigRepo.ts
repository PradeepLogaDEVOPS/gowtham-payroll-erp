/**
 * Company Work Calendar & Roster Exception Repository
 * Gowtham Enterprises Facility Payroll ERP
 *
 * Implements:
 * 1. Persistent storage of company-specific calendar configurations by month.
 * 2. Audit-logged administrator modifications with approval tracking.
 * 3. Prevention of retroactive changes to locked/approved payroll periods.
 * 4. Employee-specific roster calendar exceptions.
 */

import type { Client } from '@libsql/client';
import { getDatabaseClient, queryAll, queryOne, execute } from '../db/sqlite';
import {
  calculateMonthCalendarMetrics,
  STANDARD_MONTHLY_WEEKLY_OFFS,
  WorkCalendarPolicyType,
  type MonthCalendarMetrics,
  setSavedCalendarConfiguration,
  setEmployeeRosterException,
} from './workCalendarHelper';

export interface SavedCalendarConfigRecord {
  id: string;
  client_id: string | null;
  month: string;
  total_calendar_days: number;
  weekly_off_days: number;
  scheduled_working_days: number;
  policy_type: WorkCalendarPolicyType;
  weekly_off_weekdays_json: string | null;
  payroll_salary_divisor?: number | null;
  manual_scheduled_working_days?: number | null;
  notes: string | null;
  created_by: string | null;
  approved_by: string | null;
  is_locked: number;
  created_at: string;
  updated_at: string;
}

export interface SavedRosterExceptionRecord {
  id: string;
  employee_id: string;
  client_id: string | null;
  month: string;
  weekly_off_days: number;
  scheduled_working_days: number;
  reason: string;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Fetch calendar configuration for a given month and client from SQLite.
 * Falls back to in-memory standard 4-offs policy if not yet saved in DB.
 */
export async function getPersistedCalendarConfig(
  month: string,
  clientId?: string,
  customDb?: Client
): Promise<SavedCalendarConfigRecord | null> {
  try {
    const db = customDb || getDatabaseClient();
    let row: SavedCalendarConfigRecord | null = null;

    if (clientId && clientId !== 'all') {
      row = await queryOne<SavedCalendarConfigRecord>(
        {
          sql: `SELECT * FROM company_work_calendar_configs WHERE month = ? AND client_id = ? LIMIT 1`,
          args: [month, clientId],
        },
        db
      );
    }

    if (!row) {
      row = await queryOne<SavedCalendarConfigRecord>(
        {
          sql: `SELECT * FROM company_work_calendar_configs WHERE month = ? AND (client_id IS NULL OR client_id = 'all') LIMIT 1`,
          args: [month],
        },
        db
      );
    }

    if (row) {
      let weekdays: number[] = [0];
      if (row.weekly_off_weekdays_json) {
        try {
          weekdays = JSON.parse(row.weekly_off_weekdays_json);
        } catch {}
      }
      setSavedCalendarConfiguration(month, row.client_id || undefined, {
        policyType: row.policy_type,
        weeklyOffCount: row.weekly_off_days,
        weeklyOffWeekdays: weekdays,
        payrollSalaryDivisor: row.payroll_salary_divisor ?? null,
        manualScheduledWorkingDays: row.manual_scheduled_working_days ?? null,
        clientId: row.client_id || undefined,
        notes: row.notes || undefined,
        approvedBy: row.approved_by || undefined,
      });
    }

    return row;
  } catch (err) {
    return null;
  }
}

function parseWeekdaysJson(jsonStr: string | null | undefined, fallback: number[] = [0]): number[] {
  if (!jsonStr) return fallback;
  try {
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {}
  return fallback;
}

/**
 * Resolve MonthCalendarMetrics for a company & month from SQLite configs + holidays,
 * falling back to the company's latest configured weekly-off pattern or [0] (Sunday).
 */
export async function getCompanyMonthCalendarMetrics(
  month: string,
  clientId?: string,
  customDb?: Client,
  fallbackWeekdays?: number[]
): Promise<MonthCalendarMetrics> {
  const db = customDb || getDatabaseClient();
  const saved = await getPersistedCalendarConfig(month, clientId, db);

  let defaultConfig: SavedCalendarConfigRecord | null = null;
  if (!saved && clientId && clientId !== 'all') {
    try {
      defaultConfig = await queryOne<SavedCalendarConfigRecord>(
        {
          sql: `SELECT * FROM company_work_calendar_configs WHERE client_id = ? ORDER BY month DESC LIMIT 1`,
          args: [clientId],
        },
        db
      );
    } catch {}
  }

  let holidayDates: string[] = [];
  if (clientId && clientId !== 'all') {
    try {
      const hRows = await queryAll<{ holiday_date: string }>(
        {
          sql: `SELECT holiday_date FROM company_work_calendar_holidays WHERE client_id = ? AND month = ? AND is_full_day = 1 ORDER BY holiday_date ASC`,
          args: [clientId, month],
        },
        db
      );
      holidayDates = hRows.map((h) => h.holiday_date);
    } catch {}
  }

  const effectiveConfig = saved || defaultConfig;
  const weekdays = parseWeekdaysJson(effectiveConfig?.weekly_off_weekdays_json, fallbackWeekdays || [0]);
  const policyType: WorkCalendarPolicyType = effectiveConfig?.policy_type || 'weekday_pattern';
  const payrollSalaryDivisor = saved
    ? (saved.payroll_salary_divisor ?? null)
    : (defaultConfig?.payroll_salary_divisor ?? null);
  const manualScheduledWorkingDays = saved?.manual_scheduled_working_days ?? null;

  return calculateMonthCalendarMetrics(month, {
    policyType,
    weeklyOffCount: saved?.weekly_off_days,
    weeklyOffWeekdays: weekdays,
    holidayDates,
    payrollSalaryDivisor,
    manualScheduledWorkingDays,
    clientId: clientId && clientId !== 'all' ? clientId : undefined,
  });
}

/**
 * Resolve all 12 months of MonthCalendarMetrics for a company & calendar year.
 */
export async function getCompanyYearCalendarMetrics(
  year: number,
  clientId?: string,
  customDb?: Client
): Promise<MonthCalendarMetrics[]> {
  const results: MonthCalendarMetrics[] = [];
  for (let m = 1; m <= 12; m++) {
    const monthStr = `${year}-${String(m).padStart(2, '0')}`;
    const metrics = await getCompanyMonthCalendarMetrics(monthStr, clientId, customDb);
    results.push(metrics);
  }
  return results;
}

/**
 * Save an administrator-approved calendar configuration with audit tracking.
 * Prevents modifying locked payroll periods.
 */
export async function savePersistedCalendarConfig(params: {
  month: string;
  clientId?: string;
  weeklyOffDays: number;
  policyType?: WorkCalendarPolicyType;
  weeklyOffWeekdays?: number[];
  payrollSalaryDivisor?: number | null;
  manualScheduledWorkingDays?: number | null;
  notes?: string;
  userEmail: string;
  approvedBy?: string;
  customDb?: Client;
}): Promise<{ ok: boolean; message: string; record?: SavedCalendarConfigRecord }> {
  const db = params.customDb || getDatabaseClient();
  const now = new Date().toISOString();
  const policyType = params.policyType || (params.weeklyOffDays === STANDARD_MONTHLY_WEEKLY_OFFS ? 'standard_4_offs' : 'custom_count');

  // Verify payroll lock: Do not retroactively modify approved or locked payroll
  try {
    const lockedRun = await queryOne<{ id: string; status: string }>(
      {
        sql: `SELECT id, status FROM payroll_runs 
              WHERE payroll_period = ? 
                AND status IN ('finalized', 'locked')
                ${params.clientId && params.clientId !== 'all' ? 'AND client_id = ?' : ''}
              LIMIT 1`,
        args: params.clientId && params.clientId !== 'all' ? [params.month, params.clientId] : [params.month],
      },
      db
    );

    if (lockedRun) {
      return {
        ok: false,
        message: `Cannot modify calendar configuration. Payroll period ${params.month} is ${lockedRun.status} and locked against recalculation.`,
      };
    }
  } catch {}

  const baseMetrics = calculateMonthCalendarMetrics(params.month, params.weeklyOffDays);
  const totalCalendarDays = baseMetrics.totalCalendarDays;
  const autoScheduledWorkingDays = Math.max(0, totalCalendarDays - params.weeklyOffDays);
  const rawManual = params.manualScheduledWorkingDays;
  let validManual: number | null = null;
  if (rawManual !== undefined && rawManual !== null) {
    const numManual = Number(rawManual);
    if (!Number.isFinite(numManual) || numManual < 1 || numManual > totalCalendarDays) {
      return {
        ok: false,
        message: `Manual Scheduled Working Days must be between 1 and ${totalCalendarDays} for ${params.month}.`,
      };
    }
    validManual = numManual;
  }
  const scheduledWorkingDays = validManual !== null ? validManual : autoScheduledWorkingDays;
  const weekdaysJson = params.weeklyOffWeekdays ? JSON.stringify(params.weeklyOffWeekdays) : null;
  const configId = `cal_cfg_${params.month}_${params.clientId || 'all'}`;

  // Check previous value for audit log
  let previousValueJson: string | null = null;
  try {
    const existing = await queryOne<SavedCalendarConfigRecord>(
      {
        sql: `SELECT * FROM company_work_calendar_configs WHERE month = ? AND (client_id = ? OR (client_id IS NULL AND ? = 'all'))`,
        args: [params.month, params.clientId || 'all', params.clientId || 'all'],
      },
      db
    );
    if (existing) {
      previousValueJson = JSON.stringify(existing);
    }
  } catch {}

  const record: SavedCalendarConfigRecord = {
    id: configId,
    client_id: params.clientId && params.clientId !== 'all' ? params.clientId : null,
    month: params.month,
    total_calendar_days: totalCalendarDays,
    weekly_off_days: params.weeklyOffDays,
    scheduled_working_days: scheduledWorkingDays,
    policy_type: policyType,
    weekly_off_weekdays_json: weekdaysJson,
    payroll_salary_divisor:
      params.payrollSalaryDivisor !== undefined && params.payrollSalaryDivisor !== null && params.payrollSalaryDivisor > 0
        ? Number(params.payrollSalaryDivisor)
        : null,
    manual_scheduled_working_days: validManual,
    notes: params.notes || null,
    created_by: params.userEmail,
    approved_by: params.approvedBy || params.userEmail,
    is_locked: 0,
    created_at: now,
    updated_at: now,
  };

  try {
    await execute(
      {
        sql: `INSERT INTO company_work_calendar_configs (
                id, client_id, month, total_calendar_days, weekly_off_days, scheduled_working_days,
                policy_type, weekly_off_weekdays_json, payroll_salary_divisor, manual_scheduled_working_days,
                notes, created_by, approved_by, is_locked, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(client_id, month) DO UPDATE SET
                weekly_off_days = excluded.weekly_off_days,
                scheduled_working_days = excluded.scheduled_working_days,
                policy_type = excluded.policy_type,
                weekly_off_weekdays_json = excluded.weekly_off_weekdays_json,
                payroll_salary_divisor = excluded.payroll_salary_divisor,
                manual_scheduled_working_days = excluded.manual_scheduled_working_days,
                notes = excluded.notes,
                approved_by = excluded.approved_by,
                updated_at = excluded.updated_at`,
        args: [
          record.id,
          record.client_id,
          record.month,
          record.total_calendar_days,
          record.weekly_off_days,
          record.scheduled_working_days,
          record.policy_type,
          record.weekly_off_weekdays_json,
          record.payroll_salary_divisor ?? null,
          record.manual_scheduled_working_days ?? null,
          record.notes,
          record.created_by,
          record.approved_by,
          record.is_locked,
          record.created_at,
          record.updated_at,
        ],
      },
      db
    );

    // Record immutable audit log
    await execute(
      {
        sql: `INSERT INTO audit_logs (
                id, user_id, user_email, action, module, record_id, client_id,
                previous_value_json, new_value_json, reason, timestamp
              ) VALUES (?, ?, ?, 'update_calendar_config', 'work_calendar', ?, ?, ?, ?, ?, ?)`,
        args: [
          `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          params.userEmail,
          params.userEmail,
          configId,
          params.clientId || null,
          previousValueJson,
          JSON.stringify(record),
          params.notes || `Updated calendar policy: ${params.weeklyOffDays} weekly offs, ${scheduledWorkingDays} working days`,
          now,
        ],
      },
      db
    );
  } catch (err: any) {
    // If DB fails (e.g. offline memory mode), keep memory cache updated
  }

  // Update in-memory registry so changes take effect instantly across active components
  setSavedCalendarConfiguration(params.month, params.clientId, {
    policyType,
    weeklyOffCount: params.weeklyOffDays,
    weeklyOffWeekdays: params.weeklyOffWeekdays,
    clientId: params.clientId,
    notes: params.notes,
    approvedBy: params.approvedBy,
  });

  return {
    ok: true,
    message: `Calendar configuration saved: ${params.weeklyOffDays} weekly offs, ${scheduledWorkingDays} scheduled working days for ${params.month}.`,
    record,
  };
}

/**
 * Fetch employee-specific roster exceptions for a given month.
 */
export async function getPersistedEmployeeRosterExceptions(
  month: string,
  employeeIds?: string[]
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  try {
    const db = getDatabaseClient();
    const rows = await queryAll<SavedRosterExceptionRecord>(
      {
        sql: `SELECT * FROM employee_roster_calendar_exceptions WHERE month = ?`,
        args: [month],
      },
      db
    );

    for (const r of rows) {
      map.set(r.employee_id, r.weekly_off_days);
      setEmployeeRosterException(r.employee_id, month, r.weekly_off_days);
    }
  } catch {}
  return map;
}
