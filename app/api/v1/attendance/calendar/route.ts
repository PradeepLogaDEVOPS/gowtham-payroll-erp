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
    requireRole(user, ['superAdmin', 'hrAdmin', 'operations']);

    const body = await request.json();
    const {
      month,
      clientId,
      weeklyOffWeekdays = [0],
      holidayDates = [],
      payrollSalaryDivisor,
      notes,
    } = body;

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

    const metrics = calculateMonthCalendarMetrics(month, {
      policyType: 'weekday_pattern',
      weeklyOffWeekdays,
      holidayDates: Array.isArray(holidayDates)
        ? holidayDates.map((h: any) => (typeof h === 'string' ? h : h.date))
        : [],
      payrollSalaryDivisor: parsedDivisor,
      clientId: effectiveClientId,
    });

    const result = await savePersistedCalendarConfig({
      month,
      clientId: effectiveClientId,
      weeklyOffDays: metrics.weeklyOffDays,
      policyType: 'weekday_pattern',
      weeklyOffWeekdays,
      payrollSalaryDivisor: parsedDivisor,
      notes,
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
