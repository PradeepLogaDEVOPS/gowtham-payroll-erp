import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));
import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { UserRepository } from '@/lib/db/repositories/userRepository';
import { AuditRepository } from '@/lib/db/repositories/auditRepository';
import { sessionService } from '@/lib/auth/session';
import { GET as getDashboardStats } from '@/app/api/v1/dashboard/stats/route';
import { GET as getAuditLogs } from '@/app/api/v1/audit-logs/route';

describe('Dashboard Accuracy & Operational Activity APIs', () => {
  const tempDbPath =
    process.env.PAYROLL_DB_PATH ||
    path.join(os.tmpdir(), `dashboard_accuracy_${Date.now()}.sqlite`);
  let superAdminCookie = '';
  let adminCookie = '';

  beforeAll(async () => {
    process.env.PAYROLL_DB_PATH = tempDbPath;
    const db = getDatabaseClient();
    await runMigrations(db);

    const userRepo = new UserRepository(db);
    const saUser =
      (await userRepo.findByEmail('sa-dash-test@example.invalid')) ??
      (await userRepo.create({
        id: 'u-sa-dash',
        email: 'sa-dash-test@example.invalid',
        password: 'Test@Password123',
        displayName: 'Main Super Admin',
        role: 'superAdmin',
      }));
    const admUser =
      (await userRepo.findByEmail('adm-dash-test@example.invalid')) ??
      (await userRepo.create({
        id: 'u-adm-dash',
        email: 'adm-dash-test@example.invalid',
        password: 'Test@Password123',
        displayName: 'Admin 02',
        role: 'admin',
      }));

    const saToken = await sessionService.createSession(saUser.id);
    const admToken = await sessionService.createSession(admUser.id);
    superAdminCookie = `__session=${saToken}`;
    adminCookie = `__session=${admToken}`;

    const now = '2026-09-30T10:00:00.000Z';

    // Seed 2 active companies + 1 inactive company
    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at) VALUES ('c1', 'C1', 'Company One', 'Raj', '9999999991', 'c1@example.invalid', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at) VALUES ('c2', 'C2', 'Company Two', 'Sam', '9999999992', 'c2@example.invalid', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at) VALUES ('c3', 'C3', 'Inactive Co', 'Bob', '9999999993', 'c3@example.invalid', 'inactive', ?, ?)`,
      args: [now, now],
    });

    // Seed 3 employees (2 active in c1, 1 active in c2)
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, name, date_of_joining, designation, department, mobile, current_client_id, status, created_at, updated_at) VALUES ('e1', 'E001', 'Emp One', '2026-01-01', 'Staff', 'Ops', '9000000001', 'c1', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, name, date_of_joining, designation, department, mobile, current_client_id, status, created_at, updated_at) VALUES ('e2', 'E002', 'Emp Two', '2026-01-01', 'Staff', 'Ops', '9000000002', 'c1', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, name, date_of_joining, designation, department, mobile, current_client_id, status, created_at, updated_at) VALUES ('e3', 'E003', 'Emp Three', '2026-01-01', 'Staff', 'Ops', '9000000003', 'c2', 'active', ?, ?)`,
      args: [now, now],
    });

    // Seed salary structure for e1 & e2 only (e3 missing)
    await db.execute({
      sql: `INSERT INTO salary_structures (id, employee_id, salary_type, base_rate_paise, gross_salary_paise, effective_from, created_at, updated_at) VALUES ('ss1', 'e1', 'monthly_fixed', 1500000, 1500000, '2026-09-01', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO salary_structures (id, employee_id, salary_type, base_rate_paise, gross_salary_paise, effective_from, created_at, updated_at) VALUES ('ss2', 'e2', 'monthly_fixed', 1200000, 1200000, '2026-09-01', ?, ?)`,
      args: [now, now],
    });

    // Seed daily_attendance for 2026-09-30 (e1=P, e2=A, e3=PL)
    await db.execute({
      sql: `INSERT INTO daily_attendance (id, client_id, employee_id, date, status, working_hours, ot_hours, created_at, updated_at) VALUES ('da1', 'c1', 'e1', '2026-09-30', 'P', 8, 0, ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO daily_attendance (id, client_id, employee_id, date, status, working_hours, ot_hours, created_at, updated_at) VALUES ('da2', 'c1', 'e2', '2026-09-30', 'A', 0, 0, ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO daily_attendance (id, client_id, employee_id, date, status, working_hours, ot_hours, created_at, updated_at) VALUES ('da3', 'c2', 'e3', '2026-09-30', 'PL', 0, 0, ?, ?)`,
      args: [now, now],
    });

    // Seed locked payroll run for c1 in 2026-09 with 2 employee details
    await db.execute({
      sql: `INSERT INTO payroll_runs (id, client_id, payroll_period, status, employee_count, total_gross_paise, total_deductions_paise, total_net_payable_paise, created_at, updated_at) VALUES ('pr1', 'c1', '2026-09', 'locked', 2, 2700000, 300000, 2400000, ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO payroll_employee_details (id, payroll_run_id, employee_id, structure_id, fixed_gross_paise, earned_gross_paise, total_deductions_paise, net_payable_paise, employer_cost_paise, present_days, absent_days, half_days, paid_leaves, weekly_offs, holidays, payable_days, ot_hours, snapshot_json, created_at) VALUES ('ped1', 'pr1', 'e1', 'ss1', 1500000, 1500000, 180000, 1320000, 0, 26, 0, 0, 0, 4, 0, 26, 0, '{}', ?)`,
      args: [now],
    });
    await db.execute({
      sql: `INSERT INTO payroll_employee_details (id, payroll_run_id, employee_id, structure_id, fixed_gross_paise, earned_gross_paise, total_deductions_paise, net_payable_paise, employer_cost_paise, present_days, absent_days, half_days, paid_leaves, weekly_offs, holidays, payable_days, ot_hours, snapshot_json, created_at) VALUES ('ped2', 'pr1', 'e2', 'ss2', 1200000, 1200000, 120000, 1080000, 0, 25, 1, 0, 0, 4, 0, 25, 0, '{}', ?)`,
      args: [now],
    });

    // Seed audit logs: 1 internal recovery, 1 bulk_cleanup, 1 operational salary approval
    const auditRepo = new AuditRepository(db);
    await auditRepo.log({
      userId: 'sys',
      userEmail: 'system_recovery@gowtham.local',
      action: 'RECONSTRUCTED_SNAPSHOT_RECOVERY',
      module: 'payroll',
      recordId: 'pr1',
      reason: 'Internal recovery event',
    });
    await auditRepo.log({
      userId: 'sys',
      userEmail: 'system_cleanup@gowtham.local',
      action: 'bulk_cleanup',
      module: 'clients',
      recordId: 'c3',
      reason: 'Internal cleanup event',
    });
    await auditRepo.log({
      userId: admUser.id,
      userEmail: admUser.email,
      action: 'APPROVE_MONTHLY_EARNINGS',
      module: 'salary',
      recordId: 'pr1',
      reason: 'Approved September 2026 payroll',
    });
  });

  afterAll(() => {
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(tempDbPath + suffix)) {
        try {
          fs.unlinkSync(tempDbPath + suffix);
        } catch {
          // ignore cleanup lock on Windows
        }
      }
    }
  });

  it('returns accurate KPIs, daily attendance, payroll overview, and payslip counts for all companies', async () => {
    const req = new NextRequest('http://localhost:3001/api/v1/dashboard/stats?period=2026-09', {
      headers: { cookie: adminCookie },
    });
    const res = await getDashboardStats(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    const s = data.stats;

    expect(s.totalClients).toBe(3);
    expect(s.activeClients).toBe(2);
    expect(s.totalEmployees).toBe(3);
    expect(s.activeEmployees).toBe(3);
    expect(s.employeesWithSalaryStructure).toBe(2);
    expect(s.employeesMissingSalaryStructure).toBe(1);
    expect(s.payrollRunCount).toBe(1);
    expect(s.payrollEmployeeCount).toBe(2);
    expect(s.totalGross).toBe(2700000);
    expect(s.totalDeductions).toBe(300000);
    expect(s.totalNet).toBe(2400000);
    expect(s.payslipsGenerated).toBe(2);
    expect(s.payslipsEligible).toBe(2);
    expect(s.payslipsPending).toBe(0);
    expect(s.dailyAttendance.selectedDate).toBe('2026-09-30');
    expect(s.dailyAttendance.presentCount).toBe(1);
    expect(s.dailyAttendance.absentCount).toBe(1);
    expect(s.dailyAttendance.leaveCount).toBe(1);
    expect(s.dailyAttendance.markedCount).toBe(3);
    expect(s.dailyAttendance.completionPercentage).toBe(100);
    expect(s.allClients).toHaveLength(2);
  });

  it('filters stats accurately by company while preserving allClients for the selector', async () => {
    const req = new NextRequest('http://localhost:3001/api/v1/dashboard/stats?period=2026-09&clientId=c2', {
      headers: { cookie: superAdminCookie },
    });
    const res = await getDashboardStats(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    const s = data.stats;

    expect(s.activeEmployees).toBe(1);
    expect(s.employeesWithSalaryStructure).toBe(0);
    expect(s.employeesMissingSalaryStructure).toBe(1);
    expect(s.payrollRunCount).toBe(0);
    expect(s.totalGross).toBe(0);
    expect(s.payslipsGenerated).toBe(0);
    expect(s.dailyAttendance.presentCount).toBe(0);
    expect(s.dailyAttendance.leaveCount).toBe(1);
    expect(s.allClients).toHaveLength(2);
  });

  it('excludes internal recovery/cleanup events from operational audit logs and allows admin access', async () => {
    const req = new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=10&scope=operational', {
      headers: { cookie: adminCookie },
    });
    const res = await getAuditLogs(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.logs).toHaveLength(1);
    expect(data.logs[0].action).toBe('APPROVE_MONTHLY_EARNINGS');
  });

  it('keeps full audit logs strictly restricted to superAdmin', async () => {
    const admReq = new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=10', {
      headers: { cookie: adminCookie },
    });
    const admRes = await getAuditLogs(admReq);
    expect(admRes.status).toBe(403);

    const saReq = new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=10', {
      headers: { cookie: superAdminCookie },
    });
    const saRes = await getAuditLogs(saReq);
    expect(saRes.status).toBe(200);
    const saData = await saRes.json();
    expect(saData.logs.length).toBeGreaterThanOrEqual(3);
  });
});
