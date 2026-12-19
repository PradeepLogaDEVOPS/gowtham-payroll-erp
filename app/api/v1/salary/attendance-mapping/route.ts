import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { initDatabase } from '@/lib/db/schema';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';
import {
  getEmployeeMonthlyAttendanceMapping,
  confirmEmployeeMonthlyAttendanceMapping,
} from '@/lib/salary/monthlyAttendanceMapping';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const clientId = searchParams.get('clientId') || '';
    const employeeId = searchParams.get('employeeId') || '';
    const year = parseInt(searchParams.get('year') || '', 10);
    const month = parseInt(searchParams.get('month') || '', 10);
    const salaryStructureId = searchParams.get('salaryStructureId') || undefined;
    const totalActualParam = searchParams.get('totalActual');
    const basicPlusDaParam = searchParams.get('basicPlusDa');

    if (!clientId || !employeeId || !year || !month || month < 1 || month > 12) {
      return NextResponse.json(
        { ok: false, error: 'clientId, employeeId, year, and month (1-12) are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);
    const db = getDatabaseClient();
    await initDatabase(db);

    const data = await getEmployeeMonthlyAttendanceMapping({
      clientId,
      employeeId,
      year,
      month,
      salaryStructureId,
      totalActual: totalActualParam !== null ? Number(totalActualParam) : undefined,
      basicPlusDa: basicPlusDaParam !== null ? Number(basicPlusDaParam) : undefined,
      customDb: db,
    });

    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance']);

    const body = await request.json();
    const {
      clientId,
      employeeId,
      salaryStructureId,
      year,
      month,
      sourceEmployeeId,
      confirmOverwrite = false,
      notes,
    } = body;

    if (!clientId || !employeeId || !year || !month) {
      return NextResponse.json(
        { ok: false, error: 'clientId, employeeId, year, and month are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);
    const db = getDatabaseClient();
    await initDatabase(db);

    const preview = await confirmEmployeeMonthlyAttendanceMapping({
      clientId,
      employeeId,
      salaryStructureId,
      year: Number(year),
      month: Number(month),
      sourceEmployeeId,
      confirmOverwrite: Boolean(confirmOverwrite),
      userEmail: user.email || user.id,
      notes,
      customDb: db,
    });

    return NextResponse.json({ ok: true, preview });
  } catch (err) {
    return handleApiError(err);
  }
}
