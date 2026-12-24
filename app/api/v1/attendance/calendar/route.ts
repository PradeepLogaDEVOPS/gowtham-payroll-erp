import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient, queryAll, execute } from '@/lib/db/sqlite';
import { initDatabase } from '@/lib/db/schema';
import { requireAuth, requireRole, requireClientAccess, resolveAuthorizedClientIds, handleApiError } from '@/lib/auth/serverAuth';
import {
  getPersistedCalendarConfig,
  savePersistedCalendarConfig,
  getCompanyMonthCalendarMetrics,
  getCompanyYearCalendarMetrics,
} from '@/lib/attendance/calendarConfigRepo';
import { calculateMonthCalendarMetrics } from '@/lib/attendance/workCalendarHelper';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);
    const month = searchParams.get('month') || '';
    const yearParam = searchParams.get('year') || '';
    const clientId = searchParams.get('clientId') || undefined;

    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;
    if (authorizedIds !== null && authorizedIds.length !== 1) {
      return NextResponse.json(
        { ok: false, error: 'A specific authorized clientId is required' },
        { status: 400 }
      );
    }

    const db = getDatabaseClient();
    await initDatabase(db);

    if (yearParam && /^\d{4}$/.test(yearParam)) {
      const year = parseInt(yearParam, 10);
      const months = await getCompanyYearCalendarMetrics(year, effectiveClientId, db);
      return NextResponse.json({ ok: true, year, clientId: effectiveClientId || 'all', months });
    }

    if (!/^\d{4}-\d{2}$/.test(month)) {
      return NextResponse.json({ ok: false, error: 'month (YYYY-MM) or year (YYYY) is required' }, { status: 400 });
    }

    const saved = await getPersistedCalendarConfig(month, effectiveClientId, db);
    let holidays: Array<{ holiday_date: string; holiday_name: string; is_full_day: number }> = [];
    if (effectiveClientId && effectiveClientId !== 'all') {
      holidays = await queryAll(
        {
          sql: `SELECT holiday_date, holiday_name, is_full_day FROM company_work_calendar_holidays WHERE client_id = ? AND month = ? ORDER BY holiday_date ASC`,
          args: [effectiveClientId, month],
        },
        db
      );
    }

    const metrics = await getCompanyMonthCalendarMetrics(month, clientId, db);

    return NextResponse.json({ ok: true, config: saved, holidays, metrics });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);

    const body = await request.json();
    const {
      month,
      clientId,
      weeklyOffWeekdays,
      holidayDates = [],
      payrollSalaryDivisor,
      manualScheduledWorkingDays,
      preserveExistingCalendar = false,
      manualOnly = false,
      notes,
    } = body;

    requireRole(user, manualOnly ? ['superAdmin'] : ['superAdmin', 'hrAdmin', 'operations']);

    if (!/^\d{4}-\d{2}$/.test(month || '')) {
      return NextResponse.json({ ok: false, error: 'month (YYYY-MM) is required' }, { status: 400 });
    }
    const parsedDivisor =
      payrollSalaryDivisor === undefined || payrollSalaryDivisor === null || payrollSalaryDivisor === ''
        ? null
        : Number(payrollSalaryDivisor);
    if (parsedDivisor !== null && (!Number.isFinite(parsedDivisor) || parsedDivisor <= 0)) {
      return NextResponse.json(
        { ok: false, error: 'payrollSalaryDivisor must be a positive number' },
        { status: 400 }
      );
    }
    const [yStr, mStr] = month.split('-');
    const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
    const parsedManualSchedWd =
      manualScheduledWorkingDays === undefined || manualScheduledWorkingDays === null || manualScheduledWorkingDays === ''
        ? null
        : Number(manualScheduledWorkingDays);
    if (
      parsedManualSchedWd !== null &&
      (!Number.isFinite(parsedManualSchedWd) || parsedManualSchedWd < 1 || parsedManualSchedWd > daysInMonth)
    ) {
      return NextResponse.json(
        { ok: false, error: `manualScheduledWorkingDays must be between 1 and ${daysInMonth}` },
        { status: 400 }
      );
    }
    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;
    if (authorizedIds !== null && authorizedIds.length !== 1) {
      return NextResponse.json(
        { ok: false, error: 'A specific authorized clientId is required to update calendar settings' },
        { status: 400 }
      );
    }

    const db = getDatabaseClient();
    await initDatabase(db);

    const existingCfg = preserveExistingCalendar
      ? await getPersistedCalendarConfig(month, effectiveClientId, db)
      : null;

    let effectiveWeekdays: number[] = Array.isArray(weeklyOffWeekdays) && weeklyOffWeekdays.length > 0
      ? weeklyOffWeekdays
      : [0];
    if (preserveExistingCalendar && existingCfg?.weekly_off_weekdays_json) {
      try {
        const parsed = JSON.parse(existingCfg.weekly_off_weekdays_json);
        if (Array.isArray(parsed) && parsed.length > 0) effectiveWeekdays = parsed;
      } catch {}
    }

    const effectiveDivisor =
      preserveExistingCalendar && payrollSalaryDivisor === undefined
        ? (existingCfg?.payroll_salary_divisor ?? null)
        : parsedDivisor;

    const metrics = calculateMonthCalendarMetrics(month, {
      policyType: existingCfg?.policy_type || 'weekday_pattern',
      weeklyOffCount: preserveExistingCalendar && existingCfg ? existingCfg.weekly_off_days : undefined,
      weeklyOffWeekdays: effectiveWeekdays,
      holidayDates: Array.isArray(holidayDates)
        ? holidayDates.map((h: any) => (typeof h === 'string' ? h : h.date))
        : [],
      payrollSalaryDivisor: effectiveDivisor,
      manualScheduledWorkingDays: parsedManualSchedWd,
      clientId: effectiveClientId,
    });

    const result = await savePersistedCalendarConfig({
      month,
      clientId: effectiveClientId,
      weeklyOffDays: metrics.weeklyOffDays,
      policyType: existingCfg?.policy_type || 'weekday_pattern',
      weeklyOffWeekdays: effectiveWeekdays,
      payrollSalaryDivisor: effectiveDivisor,
      manualScheduledWorkingDays: parsedManualSchedWd,
      notes: notes !== undefined ? notes : (existingCfg?.notes || undefined),
      userEmail: user.email,
      approvedBy: user.email,
    });

    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.message }, { status: 409 });
    }

    if (effectiveClientId && effectiveClientId !== 'all' && Array.isArray(holidayDates)) {
      const now = new Date().toISOString();
      const stmts: Array<{ sql: string; args: any[] }> = [
        {
          sql: `DELETE FROM company_work_calendar_holidays WHERE client_id = ? AND month = ?`,
          args: [effectiveClientId, month],
        },
      ];
      for (const h of holidayDates) {
        const hDate = typeof h === 'string' ? h : h?.date;
        const hName = typeof h === 'string' ? 'Public Holiday' : h?.name || 'Public Holiday';
        if (!hDate || !hDate.startsWith(`${month}-`)) continue;
        stmts.push({
          sql: `INSERT INTO company_work_calendar_holidays (
                  id, client_id, month, holiday_date, holiday_name, is_full_day, created_by, created_at
                ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          args: [`hol_${effectiveClientId}_${hDate}`, effectiveClientId, month, hDate, hName, user.email, now],
        });
      }
      await db.batch(stmts, 'write');
    }

    const { invalidateEarningsLedgerCache } = await import('@/lib/salary/earningsEngine');
    invalidateEarningsLedgerCache();

    return NextResponse.json({ ok: true, config: result.record, metrics });
  } catch (err) {
    return handleApiError(err);
  }
}
