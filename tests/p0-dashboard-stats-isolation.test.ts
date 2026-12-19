import { NextRequest } from 'next/server';
import { describe, it, expect, beforeEach, vi } from 'vitest';

let mockUser: any = null;
const recordedQueries: Array<{ sql: string; args: unknown[] }> = [];

vi.mock('@/lib/auth/session', () => ({
  sessionService: {
    validateSession: vi.fn(async () => mockUser),
  },
}));

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));

vi.mock('@/lib/db/sqlite', () => ({
  getDatabaseClient: () => ({}),
  queryOne: vi.fn(async (stmt: { sql: string; args?: unknown[] }) => {
    const sql = stmt.sql;
    const args = stmt.args ?? [];
    recordedQueries.push({ sql, args });

    if (sql.includes('as totalClients')) {
      const scopedToAmmega = args.includes('comp_ammega') && !args.includes('comp_paharpur');
      return scopedToAmmega
        ? {
            totalClients: 1,
            activeClients: 1,
            totalEmployees: 5,
            activeEmployees: 5,
            employeesWithSalaryStructure: 0,
            pendingPayrollRuns: 0,
            monthlyAttendanceCount: 1,
          }
        : {
            totalClients: 2,
            activeClients: 2,
            totalEmployees: 187,
            activeEmployees: 151,
            employeesWithSalaryStructure: 146,
            pendingPayrollRuns: 0,
            monthlyAttendanceCount: 2,
          };
    }

    if (sql.includes('FROM payroll_runs')) {
      const scopedToAmmega = args.includes('comp_ammega') && !args.includes('comp_paharpur');
      return scopedToAmmega
        ? {
            run_count: 0,
            payroll_employee_count: 0,
            total_gross_paise: 0,
            total_deductions_paise: 0,
            total_net_payable_paise: 0,
            pending_runs: 0,
            has_draft: 0,
            has_val: 0,
            has_review: 0,
            latest_status: null,
            payslips_generated: 0,
            finalized_runs: 0,
          }
        : {
            run_count: 1,
            payroll_employee_count: 145,
            total_gross_paise: 252613000,
            total_deductions_paise: 37493000,
            total_net_payable_paise: 215120000,
            pending_runs: 0,
            has_draft: 0,
            has_val: 0,
            has_review: 0,
            latest_status: 'finalized',
            payslips_generated: 145,
            finalized_runs: 1,
          };
    }

    if (sql.includes('FROM payroll_employee_details')) {
      const scopedToAmmega = args.includes('comp_ammega') && !args.includes('comp_paharpur');
      return scopedToAmmega
        ? { eligible_count: 0, generated_count: 0 }
        : { eligible_count: 145, generated_count: 145 };
    }

    if (sql.includes('MAX(date) as latestDate')) {
      return { latestDate: '2026-10-31' };
    }

    if (sql.includes('as markedCount')) {
      return {
        presentCount: 5,
        absentCount: 0,
        halfDayCount: 0,
        leaveCount: 0,
        weeklyOffCount: 0,
        holidayCount: 0,
        markedCount: 5,
      };
    }

    if (sql.includes('as total_records')) {
      return {
        total_records: 99,
        presentDays: 94,
        absentDays: 0,
        halfDays: 0,
        weeklyOffDays: 0,
        paidLeaveDays: 0,
        sickLeaveDays: 0,
        casualLeaveDays: 1,
        holidayDays: 0,
        leaveWithoutPayDays: 0,
        totalWorkingHours: 0,
        totalOtHours: 12,
        employeesWithPresent: 5,
        employeesWithAbsent: 0,
        employeesWithHalfDay: 0,
        employeesWithWeeklyOff: 0,
        employeesWithPaidLeave: 0,
        employeesWithSickLeave: 0,
        employeesWithCasualLeave: 1,
        employeesWithHoliday: 0,
        employeesWithLwp: 0,
      };
    }

    return null;
  }),
  queryAll: vi.fn(async (stmt: { sql: string; args?: unknown[] }) => {
    const sql = stmt.sql;
    const args = stmt.args ?? [];
    recordedQueries.push({ sql, args });

    if (sql.includes('SELECT DISTINCT period')) {
      return [{ period: '2026-10' }];
    }

    if (sql.includes('FROM client_companies c')) {
      const all = [
        { id: 'comp_ammega', name: 'Ammega Poonamalae', status: 'active', activeEmployeeCount: 5 },
        { id: 'comp_paharpur', name: 'Paharpur', status: 'active', activeEmployeeCount: 146 },
      ];
      const clientFilterIds = args.slice(2);
      if (clientFilterIds.length > 0) {
        return all.filter((c) => clientFilterIds.includes(c.id));
      }
      return all;
    }

    return [];
  }),
}));

import { GET as getDashboardStats } from '@/app/api/v1/dashboard/stats/route';

function makeReq(url: string): NextRequest {
  return new NextRequest(url, {
    method: 'GET',
    headers: { cookie: '__session=mock-session' },
  });
}

describe('P0 Dashboard Stats Cross-Company Isolation (In-Memory Mocked)', () => {
  beforeEach(() => {
    recordedQueries.length = 0;
  });

  it('scopes hrAdmin assigned only to Ammega on unscoped GET (no clientId / clientId=all)', async () => {
    mockUser = {
      id: 'usr_hr_ammega',
      email: 'hr.ammega@test.local',
      displayName: 'Smoke HR Ammega',
      role: 'hrAdmin',
      isActive: true,
      assignedClientIds: ['comp_ammega'],
    };

    const res = await getDashboardStats(makeReq('http://localhost:3000/api/v1/dashboard/stats?period=2026-10'));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.ok).toBe(true);
    expect(body.stats.totalClients).toBe(1);
    expect(body.stats.activeEmployees).toBe(5);
    expect(body.stats.totalGross).toBe(0);
    expect(body.stats.totalNet).toBe(0);
    expect(body.stats.clients.map((c: any) => c.id)).toEqual(['comp_ammega']);
    expect(body.stats.allClients.map((c: any) => c.id)).toEqual(['comp_ammega']);

    // Every executed query must have scoped to comp_ammega (zero unscoped global queries)
    expect(recordedQueries.length).toBeGreaterThanOrEqual(7);
    for (const q of recordedQueries) {
      expect(q.sql).toContain('IN (?)');
      expect(q.args).toContain('comp_ammega');
      expect(q.args).not.toContain('comp_paharpur');
    }
  });

  it('blocks hrAdmin requesting unauthorized clientId or having empty assignedClientIds with 403 before querying DB', async () => {
    mockUser = {
      id: 'usr_hr_ammega',
      email: 'hr.ammega@test.local',
      displayName: 'Smoke HR Ammega',
      role: 'hrAdmin',
      isActive: true,
      assignedClientIds: ['comp_ammega'],
    };

    const crossRes = await getDashboardStats(
      makeReq('http://localhost:3000/api/v1/dashboard/stats?period=2026-10&clientId=comp_paharpur')
    );
    expect(crossRes.status).toBe(403);
    expect(recordedQueries).toHaveLength(0);

    mockUser = {
      id: 'usr_hr_empty',
      email: 'hr.empty@test.local',
      displayName: 'Empty HR',
      role: 'hrAdmin',
      isActive: true,
      assignedClientIds: [],
    };
    const emptyRes = await getDashboardStats(makeReq('http://localhost:3000/api/v1/dashboard/stats?period=2026-10'));
    expect(emptyRes.status).toBe(403);
    expect(recordedQueries).toHaveLength(0);
  });

  it('preserves global access and full company dropdown for superAdmin and admin', async () => {
    for (const role of ['superAdmin', 'admin'] as const) {
      recordedQueries.length = 0;
      mockUser = {
        id: `usr_${role}`,
        email: `${role}@gowtham.local`,
        displayName: role,
        role,
        isActive: true,
        assignedClientIds: [],
      };

      const res = await getDashboardStats(makeReq('http://localhost:3000/api/v1/dashboard/stats?period=2026-10'));
      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.stats.totalClients).toBe(2);
      expect(body.stats.activeEmployees).toBe(151);
      expect(body.stats.totalNet).toBe(215120000);
      expect(body.stats.clients.map((c: any) => c.id)).toEqual(['comp_ammega', 'comp_paharpur']);
      expect(body.stats.allClients.map((c: any) => c.id)).toEqual(['comp_ammega', 'comp_paharpur']);
    }
  });
});
