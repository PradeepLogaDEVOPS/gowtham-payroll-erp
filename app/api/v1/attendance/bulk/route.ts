import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'operations', 'hrAdmin']);

    const body = await request.json();
    const records = body.records;

    if (!Array.isArray(records) || records.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'A non-empty records array is required' },
        { status: 400 }
      );
    }

    // Client access verification for each unique client in payload
    const clientIds = new Set<string>();
    for (const r of records) {
      if (!r.employeeId || !r.clientId || !r.date || !r.status) {
        return NextResponse.json(
          { ok: false, error: 'Each record must have employeeId, clientId, date, and status' },
          { status: 400 }
        );
      }
      clientIds.add(r.clientId);
    }

    for (const cid of clientIds) {
      requireClientAccess(user, cid);
    }

    const attendanceRepo = new AttendanceRepository();
    const result = await attendanceRepo.bulkUpsertDailyRecords(records);

    return NextResponse.json({
      ok: true,
      processed: result.processed,
      message: `Successfully processed ${result.processed} attendance records.`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
