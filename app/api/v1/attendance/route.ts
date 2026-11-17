import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const clientId = searchParams.get('clientId') || undefined;
    const date = searchParams.get('date') || undefined;
    const month = searchParams.get('month') || undefined;
    const employeeId = searchParams.get('employeeId') || undefined;
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : undefined;
    const offset = searchParams.get('offset') ? parseInt(searchParams.get('offset')!, 10) : undefined;

    if (clientId && clientId !== 'all') {
      requireClientAccess(user, clientId);
    }

    const attendanceRepo = new AttendanceRepository();
    const records = await attendanceRepo.getDailyRecords({
      clientId,
      date,
      month,
      employeeId,
      limit,
      offset,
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
      deleted = await attendanceRepo.deleteDailyRecord(id);
    } else if (employeeId && date) {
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
