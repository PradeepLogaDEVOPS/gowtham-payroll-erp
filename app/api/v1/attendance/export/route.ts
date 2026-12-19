import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { EmployeeRepository } from '@/lib/db/repositories/employeeRepository';
import { ClientRepository } from '@/lib/db/repositories/clientRepository';
import { requireAuth, requireClientAccess, resolveAuthorizedClientIds, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const type = searchParams.get('type') || 'daily';
    const clientId = searchParams.get('clientId') || undefined;
    const date = searchParams.get('date') || new Date().toISOString().substring(0, 10);
    const month = searchParams.get('month') || date.substring(0, 7);
    const employeeId = searchParams.get('employeeId') || undefined;

    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;

    const attendanceRepo = new AttendanceRepository();
    const empRepo = new EmployeeRepository();
    const clientRepo = new ClientRepository();

    if (type === 'daily') {
      const records = await attendanceRepo.getDailyRecords({
        clientId: effectiveClientId,
        allowedClientIds: authorizedIds ?? undefined,
        date,
      });
      return NextResponse.json({ ok: true, type, date, count: records.length, records });
    }

    if (type === 'weekly') {
      // Calculate 7-day range ending at date
      const endDateObj = new Date(date);
      const startDateObj = new Date(endDateObj);
      startDateObj.setDate(startDateObj.getDate() - 6);
      const startDateStr = startDateObj.toISOString().substring(0, 10);
      const startMonth = startDateStr.substring(0, 7);
      const endMonth = date.substring(0, 7);

      const monthRecords =
        startMonth === endMonth
          ? await attendanceRepo.getDailyRecords({
              clientId: effectiveClientId,
              allowedClientIds: authorizedIds ?? undefined,
              month: endMonth,
            })
          : [
              ...(await attendanceRepo.getDailyRecords({
                clientId: effectiveClientId,
                allowedClientIds: authorizedIds ?? undefined,
                month: startMonth,
              })),
              ...(await attendanceRepo.getDailyRecords({
                clientId: effectiveClientId,
                allowedClientIds: authorizedIds ?? undefined,
                month: endMonth,
              })),
            ];
      const weeklyRecords = monthRecords.filter((r) => r.date >= startDateStr && r.date <= date);

      return NextResponse.json({
        ok: true,
        type,
        startDate: startDateStr,
        endDate: date,
        count: weeklyRecords.length,
        records: weeklyRecords,
      });
    }

    if (type === 'monthly') {
      const summary = await attendanceRepo.getComprehensiveMonthlySummary({
        month,
        clientId: effectiveClientId,
        allowedClientIds: authorizedIds ?? undefined,
      });
      return NextResponse.json({ ok: true, type, month, count: summary.length, summary });
    }

    if (type === 'employee') {
      if (!employeeId) {
        return NextResponse.json({ ok: false, error: 'employeeId is required for employee export' }, { status: 400 });
      }
      const employee = await empRepo.findById(employeeId);
      if (!employee) {
        return NextResponse.json({ ok: false, error: 'Employee not found' }, { status: 404 });
      }
      if (employee.current_client_id) {
        requireClientAccess(user, employee.current_client_id);
      }
      const [records, summary] = await Promise.all([
        attendanceRepo.getDailyRecords({ employeeId, month }),
        attendanceRepo.getMonthlySummaryForEmployee(employeeId, month),
      ]);

      return NextResponse.json({
        ok: true,
        type,
        month,
        employee,
        summary,
        records,
      });
    }

    if (type === 'client') {
      const [allClients, monthlySummary] = await Promise.all([
        clientRepo.list({ status: 'active' }),
        attendanceRepo.getComprehensiveMonthlySummary({
          month,
          clientId: effectiveClientId,
          allowedClientIds: authorizedIds ?? undefined,
        }),
      ]);
      const clients =
        authorizedIds !== null ? allClients.filter((c) => authorizedIds.includes(c.id)) : allClients;

      // Group by client
      const clientStats: Record<string, any> = {};
      for (const c of clients) {
        if (effectiveClientId && effectiveClientId !== 'all' && c.id !== effectiveClientId) continue;
        clientStats[c.id] = {
          clientId: c.id,
          clientCode: c.code,
          clientName: c.name,
          totalEmployees: 0,
          presentDays: 0,
          absentDays: 0,
          halfDays: 0,
          leaveDays: 0,
          otHours: 0,
        };
      }

      for (const row of monthlySummary) {
        if (!clientStats[row.clientId]) {
          clientStats[row.clientId] = {
            clientId: row.clientId,
            clientCode: '',
            clientName: row.clientName,
            totalEmployees: 0,
            presentDays: 0,
            absentDays: 0,
            halfDays: 0,
            leaveDays: 0,
            otHours: 0,
          };
        }
        const s = clientStats[row.clientId];
        s.totalEmployees++;
        s.presentDays += row.presentDays;
        s.absentDays += row.absentDays;
        s.halfDays += row.halfDays;
        s.leaveDays += row.paidLeaves + row.unpaidLeaves;
        s.otHours += row.totalOvertimeHours;
      }

      return NextResponse.json({
        ok: true,
        type,
        month,
        clients: Object.values(clientStats),
      });
    }

    return NextResponse.json({ ok: false, error: `Unknown export type: ${type}` }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
