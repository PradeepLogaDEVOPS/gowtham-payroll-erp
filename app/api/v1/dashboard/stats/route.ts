import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { requireAuth, resolveAuthorizedClientIds, isGlobalAdmin, handleApiError } from '@/lib/auth/serverAuth';
import { getDatabaseClient, queryOne, queryAll } from '@/lib/db/sqlite';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { supabaseAdmin } from '@/lib/supabase/admin';
import type { LiveStats, AttendanceOverviewStats } from '@/lib/dashboard/cache';
import { calculatePayableDays } from '@/lib/attendance/calculations';
import { sortClientsByCode } from '@/lib/utils/clientSorting';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);

    const { searchParams } = new URL(request.url);
    let period = searchParams.get('period') || new Date().toISOString().substring(0, 7);
    const autoPeriod = searchParams.get('autoPeriod') === '1';
    const requestedDate = searchParams.get('date') || null;
    const clientIdParam = searchParams.get('clientId') || searchParams.get('companyId') || 'all';
    const authorizedClientIds = resolveAuthorizedClientIds(user, clientIdParam);
    const dropdownClientIds = isGlobalAdmin(user) ? null : resolveAuthorizedClientIds(user, 'all');
    const isScopedQuery = authorizedClientIds !== null;

    const buildInFilter = (
      column: string,
      ids: string[] | null,
      prefix: 'AND' | 'WHERE' = 'AND'
    ): { clause: string; args: string[] } => {
      if (!ids) return { clause: '', args: [] };
      if (ids.length === 0) return { clause: ` ${prefix} 1 = 0`, args: [] };
      const placeholders = ids.map(() => '?').join(', ');
      return { clause: ` ${prefix} ${column} IN (${placeholders})`, args: ids };
    };

    const [yStr, mStr] = period.split('-');
    let year = parseInt(yStr, 10) || new Date().getFullYear();
    let month = parseInt(mStr, 10) || new Date().getMonth() + 1;
    let daysInMonth = new Date(year, month, 0).getDate();

    let stats: LiveStats;

    // Check if Supabase is configured and actively accessible
    if (isSupabaseConfigured()) {
      try {
        let totalClients = 0;
        let activeClients = 0;
        let totalEmployees = 0;
        let activeEmployees = 0;
        let clientsList: { id: string; code?: string; name: string; activeEmployeeCount: number }[] = [];

        if (isScopedQuery) {
          const clientQ = supabaseAdmin.from('client_companies').select('id, code, name, status').in('id', authorizedClientIds);
          const empTotalQ = supabaseAdmin.from('employees').select('*', { count: 'exact', head: true }).in('current_client_id', authorizedClientIds);
          const empActiveQ = supabaseAdmin.from('employees').select('*', { count: 'exact', head: true }).in('current_client_id', authorizedClientIds).eq('status', 'active');
          let dropdownClientsQ = supabaseAdmin.from('client_companies').select('id, code, name, status').eq('status', 'active').limit(200);
          if (dropdownClientIds) {
            dropdownClientsQ = dropdownClientsQ.in('id', dropdownClientIds);
          }

          const [clientRes, empTotalRes, empActiveRes, dropdownRes] = await Promise.all([
            clientQ,
            empTotalQ,
            empActiveQ,
            dropdownClientsQ,
          ]);

          const matchedClients = clientRes.data || [];
          totalClients = matchedClients.length;
          activeClients = matchedClients.filter((c) => c.status === 'active').length;
          totalEmployees = empTotalRes.count ?? 0;
          activeEmployees = empActiveRes.count ?? 0;
          const dropdownRows = dropdownRes.data || matchedClients;
          clientsList = sortClientsByCode(
            dropdownRows.map((c) => ({
              id: c.id,
              code: c.code,
              name: c.name,
              activeEmployeeCount: matchedClients.length === 1 && c.id === matchedClients[0].id ? activeEmployees : 0,
            }))
          );
        } else {
          const [totalClientsRes, activeClientsRes, totalEmployeesRes, activeEmployeesRes, clientsRes] = await Promise.all([
            supabaseAdmin.from('client_companies').select('*', { count: 'exact', head: true }),
            supabaseAdmin.from('client_companies').select('*', { count: 'exact', head: true }).eq('status', 'active'),
            supabaseAdmin.from('employees').select('*', { count: 'exact', head: true }),
            supabaseAdmin.from('employees').select('*', { count: 'exact', head: true }).eq('status', 'active'),
            supabaseAdmin.from('client_companies').select('id, code, name').eq('status', 'active').limit(200),
          ]);

          totalClients = totalClientsRes.count ?? 0;
          activeClients = activeClientsRes.count ?? 0;
          totalEmployees = totalEmployeesRes.count ?? 0;
          activeEmployees = activeEmployeesRes.count ?? 0;

          if (clientsRes.data) {
            for (const c of clientsRes.data) {
              const { count: empCount } = await supabaseAdmin
                .from('employees')
                .select('*', { count: 'exact', head: true })
                .eq('current_client_id', c.id)
                .eq('status', 'active');
              clientsList.push({
                id: c.id,
                name: c.name,
                activeEmployeeCount: empCount ?? 0,
              });
            }
          }
        }

        const inactiveEmployees = Math.max(0, totalEmployees - activeEmployees);

        // Payroll query
        let payrollQuery = supabaseAdmin
          .from('payroll_runs')
          .select('status, total_gross_paise, total_deductions_paise, total_net_payable_paise')
          .eq('payroll_period', period)
          .neq('status', 'cancelled');

        if (isScopedQuery) {
          payrollQuery = payrollQuery.in('client_id', authorizedClientIds);
        }

        let pendingQuery = supabaseAdmin
          .from('payroll_runs')
          .select('*', { count: 'exact', head: true })
          .in('status', ['draft', 'validationRequired', 'readyForReview']);

        if (isScopedQuery) {
          pendingQuery = pendingQuery.in('client_id', authorizedClientIds);
        }

        const [payrollRunsRes, pendingRunsRes] = await Promise.all([
          payrollQuery,
          pendingQuery,
        ]);

        const pendingPayrollRuns = pendingRunsRes.count ?? 0;
        let totalGross = 0;
        let totalDeductions = 0;
        let totalNet = 0;
        let payrollStatus: string | null = null;

        const periodRuns = payrollRunsRes.data || [];
        if (periodRuns.length > 0) {
          for (const run of periodRuns) {
            totalGross += Number(run.total_gross_paise || 0);
            totalDeductions += Number(run.total_deductions_paise || 0);
            totalNet += Number(run.total_net_payable_paise || 0);
          }
          if (periodRuns.some((r) => r.status === 'draft')) {
            payrollStatus = 'draft';
          } else if (periodRuns.some((r) => r.status === 'validationRequired')) {
            payrollStatus = 'validationRequired';
          } else if (periodRuns.some((r) => r.status === 'readyForReview')) {
            payrollStatus = 'readyForReview';
          } else if (periodRuns.some((r) => r.status === 'processing')) {
            payrollStatus = 'processing';
          } else {
            payrollStatus = periodRuns[0]?.status || null;
          }
        }

        // Attendance query
        let attQuery = supabaseAdmin
          .from('daily_attendance')
          .select('status, employee_id')
          .gte('date', `${period}-01`)
          .lte('date', `${period}-31`);

        if (isScopedQuery) {
          attQuery = attQuery.in('client_id', authorizedClientIds);
        }

        const attRes = await attQuery;
        const attRows = attRes.data || [];

        let presentDays = 0;
        let absentDays = 0;
        let halfDays = 0;
        let weeklyOffDays = 0;
        let paidLeaveDays = 0;
        let sickLeaveDays = 0;
        let casualLeaveDays = 0;
        let holidayDays = 0;
        let leaveWithoutPayDays = 0;

        const empPresentSet = new Set<string>();
        const empAbsentSet = new Set<string>();
        const empHalfDaySet = new Set<string>();
        const empWeeklyOffSet = new Set<string>();
        const empPaidLeaveSet = new Set<string>();
        const empSickLeaveSet = new Set<string>();
        const empCasualLeaveSet = new Set<string>();
        const empHolidaySet = new Set<string>();
        const empLwpSet = new Set<string>();

        for (const row of attRows) {
          switch (row.status) {
            case 'P':
              presentDays += 1;
              empPresentSet.add(row.employee_id);
              break;
            case 'A':
              absentDays += 1;
              empAbsentSet.add(row.employee_id);
              break;
            case 'HD':
              halfDays += 1;
              empHalfDaySet.add(row.employee_id);
              break;
            case 'WO':
            case 'CO':
              weeklyOffDays += 1;
              empWeeklyOffSet.add(row.employee_id);
              break;
            case 'PL':
              paidLeaveDays += 1;
              empPaidLeaveSet.add(row.employee_id);
              break;
            case 'SL':
              sickLeaveDays += 1;
              empSickLeaveSet.add(row.employee_id);
              break;
            case 'CL':
              casualLeaveDays += 1;
              empCasualLeaveSet.add(row.employee_id);
              break;
            case 'H':
            case 'PH':
            case 'NH':
              holidayDays += 1;
              empHolidaySet.add(row.employee_id);
              break;
            case 'LWP':
              leaveWithoutPayDays += 1;
              empLwpSet.add(row.employee_id);
              break;
          }
        }

        const totalLeaveDays = paidLeaveDays + sickLeaveDays + casualLeaveDays + leaveWithoutPayDays;
        const totalTrackedWorkingDays = presentDays + absentDays + halfDays + totalLeaveDays;
        // FINAL PAYABLE DAYS BUSINESS RULE: P + PH + (HD * 0.5) (WO & Absent strictly excluded)
        const totalPayableDays = calculatePayableDays({
          presentDays,
          publicHolidays: holidayDays,
          halfDays,
        });
        const attendancePercentage = totalTrackedWorkingDays > 0 ? Math.round(((presentDays + halfDays * 0.5) / totalTrackedWorkingDays) * 100) : 0;
        const unmarkedDays = activeEmployees === 0 ? 0 : Math.max(0, (activeEmployees * daysInMonth) - attRows.length);

        const attendanceStats: AttendanceOverviewStats = {
          totalActiveEmployees: activeEmployees,
          totalEligibleEmployees: totalEmployees,
          totalCompanies: totalClients,
          presentDays,
          absentDays,
          halfDays,
          weeklyOffDays,
          paidLeaveDays,
          sickLeaveDays,
          casualLeaveDays,
          holidayDays,
          leaveWithoutPayDays,
          totalLeaveDays,
          unmarkedDays,
          totalPayableDays: Math.round(totalPayableDays * 10) / 10,
          totalOtHours: 0,
          attendancePercentage,
          employeesWithPresent: empPresentSet.size,
          employeesWithAbsent: empAbsentSet.size,
          employeesWithHalfDay: empHalfDaySet.size,
          employeesWithWeeklyOff: empWeeklyOffSet.size,
          employeesWithPaidLeave: empPaidLeaveSet.size,
          employeesWithSickLeave: empSickLeaveSet.size,
          employeesWithCasualLeave: empCasualLeaveSet.size,
          employeesWithHoliday: empHolidaySet.size,
          employeesWithLwp: empLwpSet.size,
          employeesWithUnmarked: activeEmployees === 0 ? 0 : Math.max(0, activeEmployees - empPresentSet.size),
        };

        stats = {
          period,
          availablePeriods: [period],
          latestAttendanceDate: null,
          totalClients,
          activeClients,
          totalEmployees,
          activeEmployees,
          inactiveEmployees,
          employeesWithSalaryStructure: 0,
          employeesMissingSalaryStructure: activeEmployees,
          pendingPayrollRuns,
          attendanceMonths: 0,
          payrollStatus,
          payrollRunCount: 0,
          payrollEmployeeCount: 0,
          totalGross,
          totalDeductions,
          totalNet,
          payslipsGenerated: 0,
          payslipsEligible: 0,
          payslipsPending: 0,
          finalizedRuns: 0,
          clients: clientsList,
          allClients: clientsList.map((c) => ({ ...c, status: 'active' })),
          dailyAttendance: {
            selectedDate: requestedDate,
            presentCount: 0,
            absentCount: 0,
            halfDayCount: 0,
            leaveCount: 0,
            weeklyOffCount: 0,
            holidayCount: 0,
            markedCount: 0,
            totalActiveEmployees: activeEmployees,
            completionPercentage: 0,
            isComplete: false,
          },
          attendance: attendanceStats,
        };

        return NextResponse.json(
          { ok: true, stats },
          { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate' } }
        );
      } catch (supabaseErr) {
        console.warn('Supabase query failed, falling back to local SQLite:', supabaseErr);
      }
    }

    // Local SQLite database query (standard runtime)
    const client = getDatabaseClient();

    const fClientsWhere = buildInFilter('id', authorizedClientIds, 'WHERE');
    const fClientsAnd = buildInFilter('id', authorizedClientIds, 'AND');
    const fEmpWhere = buildInFilter('current_client_id', authorizedClientIds, 'WHERE');
    const fEmpAnd = buildInFilter('current_client_id', authorizedClientIds, 'AND');
    const fEmpSalAnd = buildInFilter('e.current_client_id', authorizedClientIds, 'AND');
    const fPrAnd = buildInFilter('client_id', authorizedClientIds, 'AND');
    const fAttWhere = buildInFilter('client_id', authorizedClientIds, 'WHERE');
    const fAttAnd = buildInFilter('client_id', authorizedClientIds, 'AND');
    const fDropdownClients = buildInFilter('c.id', dropdownClientIds, 'AND');
    const fPedAnd = buildInFilter('pr.client_id', authorizedClientIds, 'AND');

    const availablePeriodsQuery = queryAll<{ period: string }>(
      {
        sql: `SELECT DISTINCT period FROM (
                SELECT payroll_period as period FROM payroll_runs WHERE status != 'cancelled'${fPrAnd.clause}
                UNION
                SELECT DISTINCT substr(date, 1, 7) as period FROM daily_attendance${fAttWhere.clause}
              ) WHERE period IS NOT NULL AND period != '' ORDER BY period DESC`,
        args: [...fPrAnd.args, ...fAttWhere.args],
      },
      client
    );

    const availablePeriodRows = await availablePeriodsQuery;
    const availablePeriods = availablePeriodRows.map((r) => r.period);
    if (autoPeriod && !availablePeriods.includes(period) && availablePeriods.length > 0) {
      period = availablePeriods[0];
      const [ayStr, amStr] = period.split('-');
      year = parseInt(ayStr, 10) || year;
      month = parseInt(amStr, 10) || month;
      daysInMonth = new Date(year, month, 0).getDate();
    }

    const periodStart = `${period}-01`;
    const periodEnd = `${period}-${String(daysInMonth).padStart(2, '0')}`;
    const periodEmpEligibilityClause = `LOWER(COALESCE(status, 'active')) NOT IN ('archived', 'inactive') AND (LOWER(COALESCE(status, 'active')) != 'relieved' OR COALESCE(NULLIF(relieving_date, ''), NULLIF(spot_resignation_date, '')) IS NOT NULL) AND (date_of_joining IS NULL OR date_of_joining = '' OR substr(date_of_joining, 1, 10) <= ?) AND (COALESCE(NULLIF(relieving_date, ''), NULLIF(spot_resignation_date, '')) IS NULL OR substr(COALESCE(NULLIF(relieving_date, ''), NULLIF(spot_resignation_date, '')), 1, 10) >= ?)`;
    const periodEmpEligibilityAliasClause = `LOWER(COALESCE(e.status, 'active')) NOT IN ('archived', 'inactive') AND (LOWER(COALESCE(e.status, 'active')) != 'relieved' OR COALESCE(NULLIF(e.relieving_date, ''), NULLIF(e.spot_resignation_date, '')) IS NOT NULL) AND (e.date_of_joining IS NULL OR e.date_of_joining = '' OR substr(e.date_of_joining, 1, 10) <= ?) AND (COALESCE(NULLIF(e.relieving_date, ''), NULLIF(e.spot_resignation_date, '')) IS NULL OR substr(COALESCE(NULLIF(e.relieving_date, ''), NULLIF(e.spot_resignation_date, '')), 1, 10) >= ?)`;

    const countsQuery = queryOne<{
      totalClients: number;
      activeClients: number;
      totalEmployees: number;
      activeEmployees: number;
      employeesWithSalaryStructure: number;
      pendingPayrollRuns: number;
      monthlyAttendanceCount: number;
    }>(
      {
        sql: `SELECT
                (SELECT COUNT(*) FROM client_companies${fClientsWhere.clause}) as totalClients,
                (SELECT COUNT(*) FROM client_companies WHERE status = 'active'${fClientsAnd.clause}) as activeClients,
                (SELECT COUNT(*) FROM employees${fEmpWhere.clause}) as totalEmployees,
                (SELECT COUNT(*) FROM employees WHERE ${periodEmpEligibilityClause}${fEmpAnd.clause}) as activeEmployees,
                (SELECT COUNT(DISTINCT e.id) FROM employees e JOIN salary_structures s ON s.employee_id = e.id WHERE ${periodEmpEligibilityAliasClause}${fEmpSalAnd.clause}) as employeesWithSalaryStructure,
                (SELECT COUNT(*) FROM payroll_runs WHERE payroll_period = ? AND status IN ('draft', 'validationRequired', 'readyForReview')${fPrAnd.clause}) as pendingPayrollRuns,
                (SELECT COUNT(DISTINCT substr(date, 1, 7)) FROM daily_attendance${fAttWhere.clause}) as monthlyAttendanceCount`,
        args: [
          ...fClientsWhere.args,
          ...fClientsAnd.args,
          ...fEmpWhere.args,
          periodEnd,
          periodStart,
          ...fEmpAnd.args,
          periodEnd,
          periodStart,
          ...fEmpSalAnd.args,
          period,
          ...fPrAnd.args,
          ...fAttWhere.args,
        ],
      },
      client
    );

    const countsRow = await countsQuery;

    // 2. Fetch period-scoped payroll, clients, attendance, and latest-date reads in parallel
    const payrollAggQuery = queryOne<{
      run_count: number;
      payroll_employee_count: number;
      total_gross_paise: number;
      total_deductions_paise: number;
      total_net_payable_paise: number;
      pending_runs: number;
      has_draft: number;
      has_val: number;
      has_review: number;
      has_finalized: number;
      has_locked: number;
      latest_status: string | null;
      payslips_generated: number;
      finalized_runs: number;
      completed_runs: number;
      draft_runs: number;
      failed_runs: number;
      cancelled_runs: number;
      draft_amount_paise: number;
      pending_workflow_runs: number;
      pending_amount_paise: number;
      completed_amount_paise: number;
      completed_emp_count: number;
    }>(
      {
        sql: `SELECT
                COUNT(CASE WHEN status NOT IN ('cancelled', 'deleted') THEN 1 END) as run_count,
                COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'deleted') THEN employee_count ELSE 0 END), 0) as payroll_employee_count,
                COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'deleted') THEN total_gross_paise ELSE 0 END), 0) as total_gross_paise,
                COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'deleted') THEN total_deductions_paise ELSE 0 END), 0) as total_deductions_paise,
                COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'deleted') THEN total_net_payable_paise ELSE 0 END), 0) as total_net_payable_paise,
                COALESCE(SUM(CASE WHEN status IN ('draft', 'validationRequired', 'readyForReview') THEN 1 ELSE 0 END), 0) as pending_runs,
                COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) as has_draft,
                COALESCE(SUM(CASE WHEN status = 'validationRequired' THEN 1 ELSE 0 END), 0) as has_val,
                COALESCE(SUM(CASE WHEN status = 'readyForReview' THEN 1 ELSE 0 END), 0) as has_review,
                COALESCE(SUM(CASE WHEN status = 'finalized' THEN 1 ELSE 0 END), 0) as has_finalized,
                COALESCE(SUM(CASE WHEN status = 'locked' THEN 1 ELSE 0 END), 0) as has_locked,
                MAX(CASE WHEN status NOT IN ('cancelled', 'deleted') THEN status END) as latest_status,
                COALESCE(SUM(CASE WHEN status IN ('finalized', 'locked', 'paid') THEN employee_count ELSE 0 END), 0) as payslips_generated,
                COALESCE(SUM(CASE WHEN status IN ('finalized', 'locked', 'paid') THEN 1 ELSE 0 END), 0) as finalized_runs,
                COALESCE(SUM(CASE WHEN status IN ('finalized', 'locked', 'paid') THEN 1 ELSE 0 END), 0) as completed_runs,
                COALESCE(SUM(CASE WHEN status IN ('draft', 'validationRequired', 'readyForReview', 'processing') THEN 1 ELSE 0 END), 0) as draft_runs,
                COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) as failed_runs,
                COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) as cancelled_runs,
                COALESCE(SUM(CASE WHEN status = 'draft' THEN total_net_payable_paise ELSE 0 END), 0) as draft_amount_paise,
                COALESCE(SUM(CASE WHEN status IN ('validationRequired', 'readyForReview', 'processing') THEN 1 ELSE 0 END), 0) as pending_workflow_runs,
                COALESCE(SUM(CASE WHEN status IN ('validationRequired', 'readyForReview', 'processing') THEN total_net_payable_paise ELSE 0 END), 0) as pending_amount_paise,
                COALESCE(SUM(CASE WHEN status IN ('finalized', 'locked', 'paid') THEN total_net_payable_paise ELSE 0 END), 0) as completed_amount_paise,
                COALESCE(SUM(CASE WHEN status IN ('finalized', 'locked', 'paid') THEN employee_count ELSE 0 END), 0) as completed_emp_count
              FROM payroll_runs
              WHERE payroll_period = ?${fPrAnd.clause}`,
        args: [period, ...fPrAnd.args],
      },
      client
    );

    const allPeriodPayrollAggQuery = queryOne<{
      total_runs: number;
      completed_runs: number;
      draft_runs: number;
    }>(
      {
        sql: `SELECT
                COUNT(CASE WHEN status NOT IN ('cancelled', 'deleted') THEN 1 END) as total_runs,
                COALESCE(SUM(CASE WHEN status IN ('finalized', 'locked', 'paid') THEN 1 ELSE 0 END), 0) as completed_runs,
                COALESCE(SUM(CASE WHEN status IN ('draft', 'validationRequired', 'readyForReview', 'processing') THEN 1 ELSE 0 END), 0) as draft_runs
              FROM payroll_runs
              WHERE 1=1${fPrAnd.clause}`,
        args: [...fPrAnd.args],
      },
      client
    );

    const payslipDetailQuery = queryOne<{
      eligible_count: number;
      generated_count: number;
    }>(
      {
        sql: `SELECT
                COUNT(*) as eligible_count,
                COALESCE(SUM(CASE WHEN pr.status IN ('finalized', 'locked') THEN 1 ELSE 0 END), 0) as generated_count
              FROM payroll_employee_details ped
              JOIN payroll_runs pr ON ped.payroll_run_id = pr.id
              WHERE pr.payroll_period = ? AND pr.status != 'cancelled'${fPedAnd.clause}`,
        args: [period, ...fPedAnd.args],
      },
      client
    );

    const allClientsQuery = queryAll<{
      id: string;
      code: string;
      name: string;
      status: string;
      activeEmployeeCount: number;
    }>(
      {
        sql: `SELECT c.id, c.code, c.name, c.status, COALESCE(e.active_count, 0) as activeEmployeeCount
              FROM client_companies c
              LEFT JOIN (
                SELECT current_client_id, COUNT(*) as active_count
                FROM employees
                WHERE ${periodEmpEligibilityClause}
                GROUP BY current_client_id
              ) e ON c.id = e.current_client_id
              WHERE c.status = 'active'${fDropdownClients.clause}
              LIMIT 200`,
        args: [periodEnd, periodStart, ...fDropdownClients.args],
      },
      client
    );

    const attAggQuery = queryOne<{
      total_records: number;
      presentDays: number;
      absentDays: number;
      halfDays: number;
      compensatoryHolidays: number;
      weeklyOffDays: number;
      paidLeaveDays: number;
      sickLeaveDays: number;
      casualLeaveDays: number;
      generalLeaveDays: number;
      holidayDays: number;
      festivalHolidays: number;
      leaveWithoutPayDays: number;
      totalWorkingHours: number;
      totalOtHours: number;
      employeesWithPresent: number;
      employeesWithAbsent: number;
      employeesWithHalfDay: number;
      employeesWithWeeklyOff: number;
      employeesWithPaidLeave: number;
      employeesWithSickLeave: number;
      employeesWithCasualLeave: number;
      employeesWithHoliday: number;
      employeesWithLwp: number;
    }>(
      {
        sql: `SELECT
                COUNT(*) as total_records,
                COUNT(CASE WHEN status = 'P' THEN 1 END) as presentDays,
                COUNT(CASE WHEN status = 'A' THEN 1 END) as absentDays,
                COUNT(CASE WHEN status = 'HD' THEN 1 END) as halfDays,
                COUNT(CASE WHEN status = 'CHD' THEN 1 END) as compensatoryHolidays,
                COUNT(CASE WHEN status = 'WO' THEN 1 END) as weeklyOffDays,
                COUNT(CASE WHEN status = 'PL' THEN 1 END) as paidLeaveDays,
                COUNT(CASE WHEN status = 'SL' THEN 1 END) as sickLeaveDays,
                COUNT(CASE WHEN status = 'CL' THEN 1 END) as casualLeaveDays,
                COUNT(CASE WHEN status = 'L' THEN 1 END) as generalLeaveDays,
                COUNT(CASE WHEN status IN ('H', 'PH', 'NH', 'FH') THEN 1 END) as holidayDays,
                COUNT(CASE WHEN status = 'FH' THEN 1 END) as festivalHolidays,
                COUNT(CASE WHEN status = 'LWP' THEN 1 END) as leaveWithoutPayDays,
                COALESCE(SUM(working_hours), 0) as totalWorkingHours,
                COALESCE(SUM(ot_hours), 0) as totalOtHours,
                COUNT(DISTINCT CASE WHEN status = 'P' THEN employee_id END) as employeesWithPresent,
                COUNT(DISTINCT CASE WHEN status = 'A' THEN employee_id END) as employeesWithAbsent,
                COUNT(DISTINCT CASE WHEN status = 'HD' THEN employee_id END) as employeesWithHalfDay,
                COUNT(DISTINCT CASE WHEN status = 'WO' THEN employee_id END) as employeesWithWeeklyOff,
                COUNT(DISTINCT CASE WHEN status = 'PL' THEN employee_id END) as employeesWithPaidLeave,
                COUNT(DISTINCT CASE WHEN status = 'SL' THEN employee_id END) as employeesWithSickLeave,
                COUNT(DISTINCT CASE WHEN status = 'CL' THEN employee_id END) as employeesWithCasualLeave,
                COUNT(DISTINCT CASE WHEN status IN ('H', 'PH', 'NH', 'FH') THEN employee_id END) as employeesWithHoliday,
                COUNT(DISTINCT CASE WHEN status IN ('LWP', 'L') THEN employee_id END) as employeesWithLwp
              FROM daily_attendance
              WHERE date LIKE ?${fAttAnd.clause}`,
        args: [`${period}%`, ...fAttAnd.args],
      },
      client
    );

    const latestInPeriodQuery = queryOne<{ latestDate: string | null }>(
      {
        sql: `SELECT MAX(date) as latestDate FROM daily_attendance WHERE date LIKE ?${fAttAnd.clause}`,
        args: [`${period}%`, ...fAttAnd.args],
      },
      client
    );

    const pedSnapshotsQuery = queryAll<{
      status: string;
      snapshot_json: string | null;
      earned_gross_paise: number;
      total_deductions_paise: number;
      net_payable_paise: number;
    }>(
      {
        sql: `SELECT pr.status, ped.snapshot_json, ped.earned_gross_paise, ped.total_deductions_paise, ped.net_payable_paise
              FROM payroll_employee_details ped
              JOIN payroll_runs pr ON ped.payroll_run_id = pr.id
              WHERE pr.payroll_period = ? AND pr.status NOT IN ('cancelled', 'deleted')${fPedAnd.clause}`,
        args: [period, ...fPedAnd.args],
      },
      client
    );

    const [
      payrollAgg,
      allPeriodPayrollAgg,
      payslipDetailAgg,
      allClientsList,
      attAgg,
      latestInPeriodRow,
      pedSnapshots,
    ] = await Promise.all([
      payrollAggQuery,
      allPeriodPayrollAggQuery,
      payslipDetailQuery,
      allClientsQuery,
      attAggQuery,
      latestInPeriodQuery,
      pedSnapshotsQuery,
    ]);

    let pfApplicableCount = 0;
    let esiApplicableCount = 0;
    try {
      const compRes = await queryOne<{ pf_app: number; esi_app: number }>(
        {
          sql: `SELECT
                  COALESCE(SUM(CASE WHEN COALESCE(e.pf_applicable, c.default_pf_applicable, 0) = 1 THEN 1 ELSE 0 END), 0) as pf_app,
                  COALESCE(SUM(CASE WHEN COALESCE(e.esi_applicable, c.default_esi_applicable, 0) = 1 THEN 1 ELSE 0 END), 0) as esi_app
                FROM employees e
                LEFT JOIN client_companies c ON e.current_client_id = c.id
                WHERE ${periodEmpEligibilityAliasClause}${fEmpSalAnd.clause}`,
          args: [periodEnd, periodStart, ...fEmpSalAnd.args],
        },
        client
      );
      pfApplicableCount = Number(compRes?.pf_app || 0);
      esiApplicableCount = Number(compRes?.esi_app || 0);
    } catch {
      try {
        const compRes = await queryOne<{ pf_app: number; esi_app: number }>(
          {
            sql: `SELECT
                    COALESCE(SUM(CASE WHEN COALESCE(e.pf_applicable, 0) = 1 THEN 1 ELSE 0 END), 0) as pf_app,
                    COALESCE(SUM(CASE WHEN COALESCE(e.esi_applicable, 0) = 1 THEN 1 ELSE 0 END), 0) as esi_app
                  FROM employees e
                  WHERE ${periodEmpEligibilityAliasClause}${fEmpSalAnd.clause}`,
            args: [periodEnd, periodStart, ...fEmpSalAnd.args],
          },
          client
        );
        pfApplicableCount = Number(compRes?.pf_app || 0);
        esiApplicableCount = Number(compRes?.esi_app || 0);
      } catch {
        // Minimal schema without pf_applicable / esi_applicable columns
      }
    }

    let payrollStatus: string | null = null;
    if (payrollAgg && payrollAgg.run_count > 0) {
      if (payrollAgg.has_draft > 0) {
        payrollStatus = 'draft';
      } else if (payrollAgg.has_val > 0) {
        payrollStatus = 'validationRequired';
      } else if (payrollAgg.has_review > 0) {
        payrollStatus = 'readyForReview';
      } else if (payrollAgg.has_finalized > 0) {
        payrollStatus = 'finalized';
      } else if (payrollAgg.has_locked > 0) {
        payrollStatus = 'locked';
      } else {
        payrollStatus = payrollAgg.latest_status;
      }
    }

    const sortedAllClientsList = sortClientsByCode(allClientsList);
    const clientsList: { id: string; code: string; name: string; activeEmployeeCount: number }[] = isScopedQuery
      ? sortedAllClientsList
          .filter((c) => authorizedClientIds.includes(c.id))
          .map(({ id, code, name, activeEmployeeCount }) => ({ id, code, name, activeEmployeeCount }))
      : sortedAllClientsList.map(({ id, code, name, activeEmployeeCount }) => ({ id, code, name, activeEmployeeCount }));

    const totalEmployees = countsRow?.totalEmployees ?? 0;
    const activeEmployees = countsRow?.activeEmployees ?? 0;
    const inactiveEmployees = Math.max(0, totalEmployees - activeEmployees);
    const totalClients = countsRow?.totalClients ?? 0;
    const activeClients = countsRow?.activeClients ?? 0;
    const employeesWithSalaryStructure = countsRow?.employeesWithSalaryStructure ?? 0;
    const employeesMissingSalaryStructure = Math.max(0, activeEmployees - employeesWithSalaryStructure);

    // 5. Fetch daily attendance summary strictly scoped to the selected period (no cross-period date bleed)
    const latestAttendanceDate = latestInPeriodRow?.latestDate || null;
    const validRequestedDate =
      requestedDate && requestedDate.startsWith(period) ? requestedDate : null;
    const targetAttendanceDate = validRequestedDate || latestAttendanceDate;

    let dailyRow: {
      presentCount: number;
      absentCount: number;
      halfDayCount: number;
      leaveCount: number;
      weeklyOffCount: number;
      holidayCount: number;
      markedCount: number;
    } | null = null;

    if (targetAttendanceDate) {
      dailyRow = await queryOne<{
        presentCount: number;
        absentCount: number;
        halfDayCount: number;
        leaveCount: number;
        weeklyOffCount: number;
        holidayCount: number;
        markedCount: number;
      }>(
        {
          sql: `SELECT
                  COUNT(CASE WHEN status IN ('P', 'CO', 'CL') THEN 1 END) as presentCount,
                  COUNT(CASE WHEN status = 'A' THEN 1 END) as absentCount,
                  COUNT(CASE WHEN status = 'HD' THEN 1 END) as halfDayCount,
                  COUNT(CASE WHEN status IN ('PL', 'SL', 'LWP', 'L') THEN 1 END) as leaveCount,
                  COUNT(CASE WHEN status = 'WO' THEN 1 END) as weeklyOffCount,
                  COUNT(CASE WHEN status IN ('H', 'PH', 'NH', 'FH', 'CHD') THEN 1 END) as holidayCount,
                  COUNT(DISTINCT employee_id) as markedCount
                FROM daily_attendance
                WHERE date = ?${fAttAnd.clause}`,
          args: [targetAttendanceDate, ...fAttAnd.args],
        },
        client
      );
    }

    const markedCount = dailyRow?.markedCount ?? 0;
    const dailyCompletionPct =
      activeEmployees > 0 ? Math.min(100, Math.round((markedCount / activeEmployees) * 100)) : 0;

    const dailyAttendance = {
      selectedDate: targetAttendanceDate,
      presentCount: dailyRow?.presentCount ?? 0,
      absentCount: dailyRow?.absentCount ?? 0,
      halfDayCount: dailyRow?.halfDayCount ?? 0,
      leaveCount: dailyRow?.leaveCount ?? 0,
      weeklyOffCount: dailyRow?.weeklyOffCount ?? 0,
      holidayCount: dailyRow?.holidayCount ?? 0,
      markedCount,
      totalActiveEmployees: activeEmployees,
      completionPercentage: dailyCompletionPct,
      isComplete: activeEmployees > 0 && markedCount >= activeEmployees,
    };

    const presentDays = attAgg?.presentDays || 0;
    const absentDays = attAgg?.absentDays || 0;
    const halfDays = attAgg?.halfDays || 0;
    const compensatoryHolidays = attAgg?.compensatoryHolidays || 0;
    const weeklyOffDays = attAgg?.weeklyOffDays || 0;
    const paidLeaveDays = attAgg?.paidLeaveDays || 0;
    const sickLeaveDays = attAgg?.sickLeaveDays || 0;
    const casualLeaveDays = attAgg?.casualLeaveDays || 0;
    const generalLeaveDays = attAgg?.generalLeaveDays || 0;
    const holidayDays = attAgg?.holidayDays || 0;
    const leaveWithoutPayDays = attAgg?.leaveWithoutPayDays || 0;
    const totalRecords = attAgg?.total_records || 0;

    const totalLeaveDays = paidLeaveDays + sickLeaveDays + casualLeaveDays + leaveWithoutPayDays + generalLeaveDays;
    const totalTrackedWorkingDays = presentDays + absentDays + halfDays + totalLeaveDays;
    // FINAL PAYABLE DAYS BUSINESS RULE: P + CO + CL + PH + NH + FH + (HD * 0.5) + (CHD * 0.5)
    const totalPayableDays = calculatePayableDays({
      presentDays,
      casualLeaves: casualLeaveDays,
      publicHolidays: holidayDays,
      halfDays,
      compensatoryHolidays,
    });
    const attendancePercentage = totalTrackedWorkingDays > 0 ? Math.round(((presentDays + halfDays * 0.5) / totalTrackedWorkingDays) * 100) : 0;
    const unmarkedDays = activeEmployees === 0 ? 0 : Math.max(0, (activeEmployees * daysInMonth) - totalRecords);
    const employeesWithPresent = attAgg?.employeesWithPresent || 0;
    const employeesWithUnmarked = activeEmployees === 0 ? 0 : Math.max(0, activeEmployees - employeesWithPresent);

    const attendanceStats: AttendanceOverviewStats = {
      totalActiveEmployees: activeEmployees,
      totalEligibleEmployees: totalEmployees,
      totalCompanies: totalClients,
      presentDays,
      absentDays,
      halfDays,
      weeklyOffDays,
      paidLeaveDays,
      sickLeaveDays,
      casualLeaveDays,
      holidayDays,
      leaveWithoutPayDays,
      totalLeaveDays,
      unmarkedDays,
      totalPayableDays: Math.round(totalPayableDays * 10) / 10,
      totalOtHours: Math.round((attAgg?.totalOtHours || 0) * 10) / 10,
      attendancePercentage,
      employeesWithPresent,
      employeesWithAbsent: attAgg?.employeesWithAbsent || 0,
      employeesWithHalfDay: attAgg?.employeesWithHalfDay || 0,
      employeesWithWeeklyOff: attAgg?.employeesWithWeeklyOff || 0,
      employeesWithPaidLeave: attAgg?.employeesWithPaidLeave || 0,
      employeesWithSickLeave: attAgg?.employeesWithSickLeave || 0,
      employeesWithCasualLeave: attAgg?.employeesWithCasualLeave || 0,
      employeesWithHoliday: attAgg?.employeesWithHoliday || 0,
      employeesWithLwp: attAgg?.employeesWithLwp || 0,
      employeesWithUnmarked,
    };

    const payrollRunCount = payrollAgg?.run_count ?? 0;
    const payrollEmployeeCount = payrollAgg?.payroll_employee_count ?? 0;
    const payslipsEligible =
      (payslipDetailAgg?.eligible_count ?? 0) > 0
        ? (payslipDetailAgg?.eligible_count ?? 0)
        : payrollEmployeeCount;
    const payslipsGenerated =
      (payslipDetailAgg?.generated_count ?? 0) > 0
        ? (payslipDetailAgg?.generated_count ?? 0)
        : (payrollAgg?.payslips_generated ?? 0);
    const payslipsPending = Math.max(0, payslipsEligible - payslipsGenerated);

    // Aggregate Payroll Financial Summary from existing snapshots (no recalculation)
    let finBasic = 0;
    let finDa = 0;
    let finHra = 0;
    let finConveyance = 0;
    let finOther = 0;
    let finVarTransport = 0;
    let finWashing = 0;
    let finPf = 0;
    let finEsi = 0;
    let finOtherDed = 0;
    let finGross = 0;
    let finTotalDed = 0;
    let finNet = 0;
    const configuredCompSet = new Set<string>();

    for (const row of pedSnapshots) {
      let snap: any = null;
      if (row.snapshot_json) {
        try { snap = JSON.parse(row.snapshot_json); } catch {}
      }
      if (snap) {
        const b = Number(snap.earnedBasic || 0);
        const d = Number(snap.earnedDa || 0);
        const h = Number(snap.earnedHra || 0);
        const c = Number(snap.earnedConveyance || 0);
        const o = Number(snap.earnedOtherAllowance || 0) + Number(snap.earnedElWages || 0) + Number(snap.incentiveEarnings || 0) + Number(snap.attendanceBonus || 0) + Number(snap.bonus833 || 0);
        const vt = Number(snap.earnedVariableTransport || 0);
        const wa = Number(snap.earnedWashingAllowance || 0);
        const pf = Number(snap.empPf || 0);
        const esi = Number(snap.empEsi || 0);
        const td = Number(snap.totalDeductions || 0);
        const od = Math.max(0, td - pf - esi);
        finBasic += b;
        finDa += d;
        finHra += h;
        finConveyance += c;
        finOther += o;
        finVarTransport += vt;
        finWashing += wa;
        finPf += pf;
        finEsi += esi;
        finOtherDed += od;
        finGross += Number(snap.totalEarnings ?? (row.earned_gross_paise / 100));
        finTotalDed += td;
        finNet += Number(snap.netPay ?? (row.net_payable_paise / 100));

        if (Array.isArray(snap.configuredComponents)) {
          for (const code of snap.configuredComponents) configuredCompSet.add(code);
        }
        if (b > 0) configuredCompSet.add('basic');
        if (d > 0) configuredCompSet.add('da');
        if (h > 0) configuredCompSet.add('hra');
        if (c > 0) configuredCompSet.add('conveyance');
        if (o > 0) configuredCompSet.add('other_allowance');
        if (vt > 0) configuredCompSet.add('variable_transport');
        if (wa > 0) configuredCompSet.add('washing_allowance');
      } else {
        finGross += Number(row.earned_gross_paise || 0) / 100;
        finTotalDed += Number(row.total_deductions_paise || 0) / 100;
        finNet += Number(row.net_payable_paise || 0) / 100;
      }
    }

    const r2 = (n: number) => Math.round(n * 100) / 100;
    const hasPayrollRunInPeriod = payrollRunCount > 0;
    const isDraftOnly = hasPayrollRunInPeriod && (payrollAgg?.completed_runs ?? 0) === 0;
    const financialSummary = {
      hasPayrollRun: hasPayrollRunInPeriod,
      isDraft: isDraftOnly,
      basicEarnings: r2(finBasic),
      daEarnings: r2(finDa),
      hra: r2(finHra),
      conveyance: r2(finConveyance),
      otherAllowances: r2(finOther),
      variableTransport: r2(finVarTransport),
      washingAllowance: r2(finWashing),
      grossEarnings: hasPayrollRunInPeriod ? r2(finGross > 0 ? finGross : (payrollAgg?.total_gross_paise ?? 0) / 100) : 0,
      pfDeduction: r2(finPf),
      esiDeduction: r2(finEsi),
      otherDeductions: r2(finOtherDed),
      totalDeductions: hasPayrollRunInPeriod ? r2(finTotalDed > 0 ? finTotalDed : (payrollAgg?.total_deductions_paise ?? 0) / 100) : 0,
      netPayable: hasPayrollRunInPeriod ? r2(finNet > 0 ? finNet : (payrollAgg?.total_net_payable_paise ?? 0) / 100) : 0,
      applicableComponents: Array.from(configuredCompSet),
    };

    const workflowSummary = {
      draftCount: payrollAgg?.draft_runs ?? 0,
      draftAmount: payrollAgg?.draft_amount_paise ?? 0,
      pendingCount: payrollAgg?.pending_workflow_runs ?? 0,
      pendingAmount: payrollAgg?.pending_amount_paise ?? 0,
      completedCount: payrollAgg?.completed_runs ?? 0,
      completedAmount: payrollAgg?.completed_amount_paise ?? 0,
      payslipsGenerated,
      payslipsPending,
    };

    const attendanceExceptionsCount =
      (attAgg?.employeesWithAbsent || 0) + (attAgg?.employeesWithLwp || 0) + employeesWithUnmarked;
    const complianceSummary = {
      withSalaryStructure: employeesWithSalaryStructure,
      missingSalaryStructure: employeesMissingSalaryStructure,
      pfApplicable: pfApplicableCount,
      esiApplicable: esiApplicableCount,
      attendanceExceptions: attendanceExceptionsCount,
      pendingPayrollProcessing: Math.max(0, activeEmployees - (payrollAgg?.completed_emp_count ?? 0)),
    };

    stats = {
      period,
      availablePeriods: availablePeriods.length > 0 ? availablePeriods : [period],
      latestAttendanceDate,
      totalClients,
      activeClients,
      totalEmployees,
      activeEmployees,
      inactiveEmployees,
      employeesWithSalaryStructure,
      employeesMissingSalaryStructure,
      pendingPayrollRuns: countsRow?.pendingPayrollRuns ?? 0,
      attendanceMonths: countsRow?.monthlyAttendanceCount ?? 0,
      payrollStatus,
      payrollRunCount,
      completedPayrollRuns: payrollAgg?.completed_runs ?? 0,
      draftPayrollRuns: payrollAgg?.draft_runs ?? 0,
      failedPayrollRuns: payrollAgg?.failed_runs ?? 0,
      cancelledPayrollRuns: payrollAgg?.cancelled_runs ?? 0,
      totalPayrollRunsAllPeriods: allPeriodPayrollAgg?.total_runs ?? payrollRunCount,
      totalCompletedRunsAllPeriods: allPeriodPayrollAgg?.completed_runs ?? (payrollAgg?.completed_runs ?? 0),
      totalDraftRunsAllPeriods: allPeriodPayrollAgg?.draft_runs ?? (payrollAgg?.draft_runs ?? 0),
      payrollEmployeeCount,
      totalGross: payrollAgg?.total_gross_paise ?? 0,
      totalDeductions: payrollAgg?.total_deductions_paise ?? 0,
      totalNet: payrollAgg?.total_net_payable_paise ?? 0,
      payslipsGenerated,
      payslipsEligible,
      payslipsPending,
      finalizedRuns: payrollAgg?.finalized_runs ?? 0,
      clients: clientsList || [],
      allClients: sortedAllClientsList || [],
      dailyAttendance,
      attendance: attendanceStats,
      financialSummary,
      workflowSummary,
      complianceSummary,
    };

    return NextResponse.json(
      { ok: true, stats },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate' } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
