import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { requireAuth, resolveAuthorizedClientIds, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const clientId = searchParams.get('clientId') || undefined;
    const date = searchParams.get('date') || undefined;
    const month = searchParams.get('month') || undefined;
    const employeeId = searchParams.get('employeeId') || undefined;
    const view = searchParams.get('view') || 'all';

    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const scopedClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;

    const attendanceRepo = new AttendanceRepository();

    const selectedDate = date || new Date().toISOString().substring(0, 10);
    const selectedMonth = month || selectedDate.substring(0, 7);

    const [dashboardStats, overviewKpis, employeesSummary] = await Promise.all([
      view === 'all' || view === 'dashboard'
        ? attendanceRepo.getAttendanceDashboardStats({
            clientId: scopedClientId,
            allowedClientIds: authorizedIds ?? undefined,
            date: selectedDate,
            month: selectedMonth,
          })
        : Promise.resolve(null),
      view === 'overview'
        ? attendanceRepo.getMonthlyOverviewKPIs({
            clientId: scopedClientId,
            allowedClientIds: authorizedIds ?? undefined,
            month: selectedMonth,
          })
        : Promise.resolve(null),
      view === 'all' || view === 'employees'
        ? attendanceRepo.getComprehensiveMonthlySummary({
            month: selectedMonth,
            clientId: scopedClientId,
            allowedClientIds: authorizedIds ?? undefined,
            employeeId,
          })
        : Promise.resolve(null),
    ]);

    return NextResponse.json({
      ok: true,
      month: selectedMonth,
      date: selectedDate,
      dashboardStats,
      overviewKpis,
      employeesSummary,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
