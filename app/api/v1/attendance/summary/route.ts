import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { requireAuth, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const clientId = searchParams.get('clientId') || undefined;
    const date = searchParams.get('date') || undefined;
    const month = searchParams.get('month') || undefined;
    const employeeId = searchParams.get('employeeId') || undefined;
    const view = searchParams.get('view') || 'all';

    if (clientId && clientId !== 'all') {
      requireClientAccess(user, clientId);
    }

    const attendanceRepo = new AttendanceRepository();

    const selectedDate = date || new Date().toISOString().substring(0, 10);
    const selectedMonth = month || selectedDate.substring(0, 7);

    let dashboardStats = null;
    let employeesSummary = null;

    if (view === 'all' || view === 'dashboard') {
      dashboardStats = await attendanceRepo.getAttendanceDashboardStats({
        clientId,
        date: selectedDate,
        month: selectedMonth,
      });
    }

    if (view === 'all' || view === 'employees') {
      employeesSummary = await attendanceRepo.getComprehensiveMonthlySummary({
        month: selectedMonth,
        clientId,
        employeeId,
      });
    }

    return NextResponse.json({
      ok: true,
      month: selectedMonth,
      date: selectedDate,
      dashboardStats,
      employeesSummary,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
