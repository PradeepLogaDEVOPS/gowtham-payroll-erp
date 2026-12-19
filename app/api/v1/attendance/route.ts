import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { queryOne } from '@/lib/db/sqlite';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  resolveAuthorizedClientIds,
  handleApiError,
} from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const clientId = searchParams.get('clientId') || undefined;
    const date = searchParams.get('date') || undefined;
    const month = searchParams.get('month') || undefined;
    const employeeId = searchParams.get('employeeId') || undefined;
    const status = searchParams.get('status') || undefined;
    const search = searchParams.get('search') || undefined;
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : undefined;
    const offset = searchParams.get('offset') ? parseInt(searchParams.get('offset')!, 10) : 0;

    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const scopedClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;

    const attendanceRepo = new AttendanceRepository();
    if (limit !== undefined) {
      const page = await attendanceRepo.listDailyRecordsPaginated({
        clientId: scopedClientId,
        allowedClientIds: authorizedIds ?? undefined,
        date,
        month,
        employeeId,
        status,
        search,
        limit,
        offset,
      });
      return NextResponse.json({
        ok: true,
        records: page.records,
        count: page.records.length,
        total: page.total,
        limit: page.limit,
        offset: page.offset,
        hasMore: page.hasMore,
      });
    }

    const records = await attendanceRepo.getDailyRecords({
      clientId: scopedClientId,
      allowedClientIds: authorizedIds ?? undefined,
      date,
      month,
      employeeId,
      status,
      search,
    });

    return NextResponse.json({ ok: true, records, count: records.length });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'operations', 'hrAdmin']);

    const body = await request.json();
    const {
      employeeId,
      clientId,
      date,
      status,
      inTime,
      outTime,
      isNextDay,
      breakMinutes,
      shift,
      workingHours,
      regularHours,
      otHours,
      approvedOtHours,
      remarks,
    } = body;

    if (!employeeId || !clientId || !date || !status) {
      return NextResponse.json(
        { ok: false, error: 'employeeId, clientId, date, and status are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);

    const attendanceRepo = new AttendanceRepository();
    const record = await attendanceRepo.upsertDailyRecord({
      employeeId,
      clientId,
      date,
      status,
      inTime,
      outTime,
      isNextDay,
      breakMinutes,
      shift,
      workingHours,
      regularHours,
      otHours,
      approvedOtHours,
      remarks,
    });

    return NextResponse.json({ ok: true, record });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin']);

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const employeeId = searchParams.get('employeeId');
    const date = searchParams.get('date');

    const attendanceRepo = new AttendanceRepository();
    let deleted = false;

    if (id) {
      const existing = await queryOne<{ client_id: string | null }>(
        { sql: 'SELECT client_id FROM daily_attendance WHERE id = ?', args: [id] },
      );
      if (existing?.client_id) {
        requireClientAccess(user, existing.client_id);
      } else {
        resolveAuthorizedClientIds(user);
      }
      deleted = await attendanceRepo.deleteDailyRecord(id);
    } else if (employeeId && date) {
      const existing = await queryOne<{ client_id: string | null }>(
        { sql: 'SELECT client_id FROM daily_attendance WHERE employee_id = ? AND date = ?', args: [employeeId, date] },
      );
      if (existing?.client_id) {
        requireClientAccess(user, existing.client_id);
      } else {
        const emp = await queryOne<{ current_client_id: string | null }>(
          { sql: 'SELECT current_client_id FROM employees WHERE id = ?', args: [employeeId] },
        );
        if (emp?.current_client_id) {
          requireClientAccess(user, emp.current_client_id);
        } else {
          resolveAuthorizedClientIds(user);
        }
      }
      deleted = await attendanceRepo.deleteDailyRecordByEmployeeAndDate(employeeId, date);
    } else {
      return NextResponse.json(
        { ok: false, error: 'Either id or both employeeId and date are required' },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, deleted });
  } catch (err) {
    return handleApiError(err);
  }
}
