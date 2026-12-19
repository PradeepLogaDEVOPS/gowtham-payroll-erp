import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { UserRepository } from '@/lib/db/repositories/userRepository';
import { sessionService } from '@/lib/auth/session';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';
import { POST as postDeductions } from '@/app/api/v1/payroll/deductions/route';
import {
  findDraftSnapshotDeductionMismatches,
  isDeductionEditingLockedStage,
  isPostApprovalImmutableStage,
} from '@/lib/payroll/reconciliation';

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));

describe('Payroll Snapshot Reconciliation Lifecycle', () => {
  const tempDbPath =
    process.env.PAYROLL_DB_PATH ||
    path.join(os.tmpdir(), `snapshot_reconciliation_${Date.now()}.sqlite`);
  let superAdminCookie = '';

  const snapshotRows = [
    { employeeId: 'e1', uniform: 800, advance: 0, room: 0, lwf: 0 },
    { employeeId: 'e2', uniform: 0, advance: 1000, room: 500, lwf: 0 },
  ];
  const mismatchedManual = [
    { employee_id: 'e1', employee_code: 'EMP001', uniform_paise: 0, advance_paise: 0, room_paise: 0, lwf_paise: 0 },
    { employee_id: 'e2', employee_code: 'EMP002', uniform_paise: 0, advance_paise: 100000, room_paise: 50000, lwf_paise: 0 },
  ];

  beforeAll(async () => {
    process.env.PAYROLL_DB_PATH = tempDbPath;
    const db = getDatabaseClient();
    await runMigrations(db);

    const userRepo = new UserRepository(db);
    const saUser =
      (await userRepo.findByEmail('sa-recon-test@example.invalid')) ??
      (await userRepo.create({
        id: 'u-sa-recon',
        email: 'sa-recon-test@example.invalid',
        password: 'Test@Password123',
        displayName: 'Main Super Admin',
        role: 'superAdmin',
      }));
    const saToken = await sessionService.createSession(saUser.id);
    superAdminCookie = `__session=${saToken}`;

    const now = '2026-09-30T10:00:00.000Z';
    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at) VALUES ('c1', 'C1', 'Paharpur Test', 'Raj', '9999999991', 'c1@example.invalid', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, name, date_of_joining, designation, department, mobile, current_client_id, status, created_at, updated_at) VALUES ('e1', 'EMP001', 'Emp One', '2026-01-01', 'Staff', 'Ops', '9000000001', 'c1', 'active', ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO salary_structures (id, employee_id, salary_type, base_rate_paise, gross_salary_paise, effective_from, created_at, updated_at) VALUES ('ss1', 'e1', 'monthly_fixed', 1500000, 1500000, '2026-09-01', ?, ?)`,
      args: [now, now],
    });

    // Locked / Paid run (simulating September 2026 Paharpur)
    await db.execute({
      sql: `INSERT INTO payroll_runs (id, client_id, payroll_period, status, employee_count, total_gross_paise, total_deductions_paise, total_net_payable_paise, created_at, updated_at) VALUES ('pr_locked', 'c1', '2026-09', 'locked', 1, 1500000, 80000, 1420000, ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO payroll_employee_details (id, payroll_run_id, employee_id, structure_id, fixed_gross_paise, earned_gross_paise, total_deductions_paise, net_payable_paise, employer_cost_paise, present_days, absent_days, half_days, paid_leaves, weekly_offs, holidays, payable_days, ot_hours, snapshot_json, created_at) VALUES ('ped_locked', 'pr_locked', 'e1', 'ss1', 1500000, 1500000, 80000, 1420000, 0, 26, 0, 0, 0, 4, 0, 26, 0, ?, ?)`,
      args: [
        JSON.stringify({
          employeeId: 'e1',
          employeeCode: 'EMP001',
          clientId: 'c1',
          period: '2026-09',
          actualGross: 15000,
          totalEarnings: 15000,
          empPf: 0,
          empEsi: 0,
          professionalTax: 0,
          canteen: 0,
          uniform: 800,
          advance: 0,
          room: 0,
          lwf: 0,
          totalDeductions: 800,
          netPay: 14200,
        }),
        now,
      ],
    });
    await db.execute({
      sql: `INSERT INTO payroll_manual_deductions (id, client_id, employee_id, period, uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise, reason, entered_by, approval_status, created_at, updated_at) VALUES ('pmd1', 'c1', 'e1', '2026-09', 0, 0, 0, 0, 0, 'Bulk zero', 'admin', 'approved', ?, ?)`,
      args: [now, now],
    });

    // Draft / Submitted for Approval run with genuine mismatch
    await db.execute({
      sql: `INSERT INTO payroll_runs (id, client_id, payroll_period, status, employee_count, total_gross_paise, total_deductions_paise, total_net_payable_paise, created_at, updated_at) VALUES ('pr_sub', 'c1', '2026-10', 'readyForReview', 1, 1500000, 80000, 1420000, ?, ?)`,
      args: [now, now],
    });
    await db.execute({
      sql: `INSERT INTO payroll_approvals (id, payroll_run_id, action, from_status, to_status, performed_by, performed_at) VALUES ('pa1', 'pr_sub', 'submit', 'Validated', 'Submitted for Approval', 'sa@example.invalid', ?)`,
      args: [now],
    });
    await db.execute({
      sql: `INSERT INTO payroll_employee_details (id, payroll_run_id, employee_id, structure_id, fixed_gross_paise, earned_gross_paise, total_deductions_paise, net_payable_paise, employer_cost_paise, present_days, absent_days, half_days, paid_leaves, weekly_offs, holidays, payable_days, ot_hours, snapshot_json, created_at) VALUES ('ped_sub', 'pr_sub', 'e1', 'ss1', 1500000, 1500000, 80000, 1420000, 0, 26, 0, 0, 0, 4, 0, 26, 0, ?, ?)`,
      args: [
        JSON.stringify({
          employeeId: 'e1',
          employeeCode: 'EMP001',
          employeeName: 'Emp One',
          clientId: 'c1',
          period: '2026-10',
          payableDays: 26,
          presentDays: 26,
          absentDays: 0,
          halfDays: 0,
          paidLeaves: 0,
          weeklyOffs: 4,
          holidays: 0,
          otHours: 0,
          actualGross: 15000,
          earnedBasic: 15000,
          earnedDa: 0,
          earnedHra: 0,
          earnedOtherAllowance: 0,
          earnedElWages: 0,
          incentiveEarnings: 0,
          attendanceBonus: 0,
          bonus833: 0,
          totalEarnings: 15000,
          empPf: 0,
          empEsi: 0,
          professionalTax: 0,
          canteen: 0,
          uniform: 800,
          advance: 0,
          room: 0,
          lwf: 0,
          totalDeductions: 800,
          netPay: 14200,
          emprPf: 0,
          emprEsi: 0,
          emprLwf: 0,
          serviceCharge: 0,
          emprUniform: 0,
          totalCtc: 15000,
          earningsComplete: true,
          deductionsComplete: true,
          validationStatus: 'Valid',
        }),
        now,
      ],
    });
    await db.execute({
      sql: `INSERT INTO payroll_manual_deductions (id, client_id, employee_id, period, uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise, reason, entered_by, approval_status, created_at, updated_at) VALUES ('pmd2', 'c1', 'e1', '2026-10', 0, 0, 0, 0, 0, 'Changed after draft', 'admin', 'approved', ?, ?)`,
      args: [now, now],
    });
  });

  afterAll(() => {
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(tempDbPath + suffix)) {
        try {
          fs.unlinkSync(tempDbPath + suffix);
        } catch {
          // ignore
        }
      }
    }
  });

  it('detects genuine deduction mismatches in Draft, Validation Required, Validated, and Rejected stages', () => {
    for (const stage of [undefined, 'Draft', 'draft', 'Validation Required', 'Validated', 'Rejected']) {
      expect(isPostApprovalImmutableStage(stage)).toBe(false);
      const mismatches = findDraftSnapshotDeductionMismatches({
        runStatus: stage,
        snapshotRows,
        manualDeductions: mismatchedManual,
      });
      expect(mismatches).toEqual(['EMP001']);
    }
  });

  it('does not report draft-only snapshot mismatches for Approved, Finalized, Locked, or Paid runs', () => {
    for (const stage of ['Approved', 'Finalized', 'Locked', 'Paid', 'approved', 'finalized', 'locked', 'paid']) {
      expect(isPostApprovalImmutableStage(stage)).toBe(true);
      expect(isDeductionEditingLockedStage(stage)).toBe(true);
      const mismatches = findDraftSnapshotDeductionMismatches({
        runStatus: stage,
        snapshotRows,
        manualDeductions: mismatchedManual,
      });
      expect(mismatches).toEqual([]);
    }
  });

  it('blocks recalculation and deduction edits on locked/paid runs while preserving immutable snapshots', async () => {
    const db = getDatabaseClient();
    const engine = new PayrollProcessingEngine(db);

    await expect(
      engine.createOrUpdateDraftPayrollRun({
        clientId: 'c1',
        period: '2026-09',
        userEmail: 'sa@example.invalid',
        allowRecalculate: true,
      })
    ).rejects.toThrow(/locked/i);

    const req = new NextRequest('http://localhost:3001/api/v1/payroll/deductions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: superAdminCookie,
      },
      body: JSON.stringify({
        clientId: 'c1',
        employeeId: 'e1',
        period: '2026-09',
        uniform: 100,
        advance: 0,
        room: 0,
        lwf: 0,
        employerLwf: 0,
        reason: 'Attempted edit on locked run',
      }),
    });
    const res = await postDeductions(req);
    expect(res.status).toBe(409);
  });

  it('blocks approval when a Submitted for Approval run has unresolved manual deduction mismatches', async () => {
    const db = getDatabaseClient();
    const engine = new PayrollProcessingEngine(db);

    await expect(
      engine.transitionPayrollRunStatus({
        runId: 'pr_sub',
        action: 'approve',
        userId: 'u-sa-recon',
        userEmail: 'sa@example.invalid',
        userRole: 'superAdmin',
      })
    ).rejects.toThrow(/Deduction reconciliation mismatch/i);
  });
});
