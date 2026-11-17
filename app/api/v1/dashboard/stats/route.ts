import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { requireAuth, handleApiError } from '@/lib/auth/serverAuth';
import { getDatabaseClient, queryOne, queryAll } from '@/lib/db/sqlite';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const client = getDatabaseClient();

    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || new Date().toISOString().substring(0, 7);

    // Single unified SQL query to compute all core dashboard counts in 1 roundtrip (<3ms)
    const countsRow = await queryOne<{
      totalClients: number;
      activeClients: number;
      totalEmployees: number;
      activeEmployees: number;
      pendingPayrollRuns: number;
      monthlyAttendanceCount: number;
    }>(
      {
        sql: `SELECT
                (SELECT COUNT(*) FROM client_companies) as totalClients,
                (SELECT COUNT(*) FROM client_companies WHERE status = 'active') as activeClients,
                (SELECT COUNT(*) FROM employees) as totalEmployees,
                (SELECT COUNT(*) FROM employees WHERE status = 'active') as activeEmployees,
                (SELECT COUNT(*) FROM payroll_runs WHERE status IN ('draft', 'validationRequired', 'readyForReview')) as pendingPayrollRuns,
                (SELECT COUNT(DISTINCT substr(date, 1, 7)) FROM daily_attendance) as monthlyAttendanceCount`,
        args: [],
      },
      client
    );

    // Fetch latest payroll run for the current period
    const payrollRun = await queryOne<{
      status: string | null;
      total_gross_paise: number;
      total_deductions_paise: number;
      total_net_payable_paise: number;
    }>(
      {
        sql: `SELECT status, total_gross_paise, total_deductions_paise, total_net_payable_paise
              FROM payroll_runs
              WHERE payroll_period = ?
              ORDER BY created_at DESC
              LIMIT 1`,
        args: [period],
      },
      client
    );

    // Fetch top clients with active employee counts using single LEFT JOIN
    const clientsList = await queryAll<{
      id: string;
      name: string;
      activeEmployeeCount: number;
    }>(
      {
        sql: `SELECT c.id, c.name, COALESCE(e.active_count, 0) as activeEmployeeCount
              FROM client_companies c
              LEFT JOIN (
                SELECT current_client_id, COUNT(*) as active_count
                FROM employees
                WHERE status = 'active'
                GROUP BY current_client_id
              ) e ON c.id = e.current_client_id
              WHERE c.status = 'active'
              ORDER BY c.name ASC
              LIMIT 80`,
        args: [],
      },
      client
    );

    return NextResponse.json({
      ok: true,
      stats: {
        totalClients: countsRow?.totalClients || 0,
        activeClients: countsRow?.activeClients || 0,
        totalEmployees: countsRow?.totalEmployees || 0,
        activeEmployees: countsRow?.activeEmployees || 0,
        pendingPayrollRuns: countsRow?.pendingPayrollRuns || 0,
        attendanceMonths: countsRow?.monthlyAttendanceCount || 0,
        payrollStatus: payrollRun?.status || null,
        totalGross: (payrollRun?.total_gross_paise || 0) / 100,
        totalDeductions: (payrollRun?.total_deductions_paise || 0) / 100,
        totalNet: (payrollRun?.total_net_payable_paise || 0) / 100,
        clients: clientsList,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
