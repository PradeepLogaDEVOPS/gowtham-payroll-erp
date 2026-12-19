import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import {
  calculatePayrollRowFromEarnings,
  type DeductionCompletionSummary,
  type ProcessedPayrollEmployeeRow,
} from '@/lib/payroll/payrollProcessingEngine';

const SCRATCH_DB_PATH = path.join(os.tmpdir(), 'ammega_oct2026_test.sqlite');

function buildDashboardStats(rows: ProcessedPayrollEmployeeRow[]): DeductionCompletionSummary {
  return {
    totalEmployees: rows.length,
    earningsComplete: rows.filter((r) => r.earningsComplete).length,
    deductionsComplete: rows.filter((r) => r.deductionsComplete).length,
    pendingConfirmations: rows.filter(
      (r) => r.earningsComplete && r.deductionStatuses.uniform === 'Pending Confirmation'
    ).length,
    validationErrors: rows.filter((r) => r.validationStatus === 'Blocked').length,
    netPayReady: rows.filter(
      (r) => r.earningsComplete && r.deductionsComplete && r.validationStatus !== 'Blocked'
    ).length,
    incompleteEmployeeCodes: rows.filter((r) => !r.deductionsComplete).map((r) => r.employeeCode),
  };
}

describe('Ammega CC-003 October 2026 Dashboard Counts & Validation Blockers', () => {
  let db: Client;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.execute('CREATE TABLE marker (id TEXT PRIMARY KEY)');
  });

  afterAll(async () => {
    db?.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {
      // Ignore Windows handle release delay
    }
  });

  function makeAmmegaRow(idx: number, opts: { hasAttendance: boolean; isConfirmed: boolean; cfg: any }) {
    const code = `AME${String(idx).padStart(3, '0')}`;
    return calculatePayrollRowFromEarnings(
      {
        employeeId: `emp_${idx}`,
        employeeCode: code,
        employeeName: idx === 44 ? 'NAME' : `Ammega Emp ${idx}`,
        clientId: 'comp_1795688144189_0bm6w',
        clientName: 'Ammega',
        department: 'Ops',
        designation: 'Operator',
        month: '2026-10',
        scheduledWorkingDays: 27,
        presentDays: opts.hasAttendance ? 26 : 0,
        absentDays: 0,
        halfDays: 0,
        weeklyOffs: 4,
        publicHolidays: 0,
        holidays: 0,
        payableDays: opts.hasAttendance ? 26 : 0,
        otHours: 0,
        totalActualEarnings: 18459,
        earnedBasic: opts.hasAttendance ? 7267 : 0,
        earnedDa: 0,
        earnedBasicPlusDa: opts.hasAttendance ? 7267 : 0,
        earnedHra: 0,
        earnedOtherAllowance: opts.hasAttendance ? 10000 : 0,
        earnedElWages: 0,
        incentiveEarnings: 0,
        attendanceBonus: 0,
        bonus: 0,
        totalEarnings: opts.hasAttendance ? 17267 : 0,
        hasStructure: true,
        hasAttendance: opts.hasAttendance,
      },
      opts.cfg,
      {
        uniform: 0,
        advance: 0,
        room: 0,
        lwf: 0,
        employerLwf: 0,
        isConfirmed: opts.isConfirmed,
        approvalStatus: opts.isConfirmed ? 'approved' : 'pending',
      },
      `sal_${idx}`
    );
  }

  it('reports 46/47 earnings & deductions, 0 pending confirmations, 47 blocked, 0 netPayReady when cfg is missing and all 47 are confirmed', () => {
    const rows = Array.from({ length: 47 }, (_, i) => {
      const idx = i + 1;
      return makeAmmegaRow(idx, {
        hasAttendance: idx !== 44, // AME044 has 0 attendance
        isConfirmed: true,
        cfg: null,
      });
    });

    const stats = buildDashboardStats(rows);
    expect(stats.totalEmployees).toBe(47);
    expect(stats.earningsComplete).toBe(46);
    expect(stats.deductionsComplete).toBe(46);
    expect(stats.pendingConfirmations).toBe(0);
    expect(stats.validationErrors).toBe(47);
    expect(stats.netPayReady).toBe(0);

    // AME044 exception check
    const ame044 = rows.find((r) => r.employeeCode === 'AME044')!;
    expect(ame044.validationStatus).toBe('Blocked');
    expect(ame044.validationMessages).toContain('Attendance Missing');
    expect(ame044.validationMessages).toContain('Missing payroll configuration for company Ammega.');
  });

  it('counts genuine pending confirmations when an employee has isConfirmed=false', () => {
    const rows = Array.from({ length: 47 }, (_, i) => {
      const idx = i + 1;
      return makeAmmegaRow(idx, {
        hasAttendance: idx !== 44,
        isConfirmed: idx !== 1, // AME001 unconfirmed
        cfg: null,
      });
    });

    const stats = buildDashboardStats(rows);
    expect(stats.earningsComplete).toBe(46);
    expect(stats.deductionsComplete).toBe(45);
    expect(stats.pendingConfirmations).toBe(1);
    expect(stats.validationErrors).toBe(47);
    expect(stats.netPayReady).toBe(0);
  });

  it('unblocks 46/47 when Ammega config is present while keeping AME044 blocked for missing attendance', () => {
    const mockCfg = {
      id: 'cfg_ammega',
      client_id: 'comp_1795688144189_0bm6w',
      effective_from: '2026-01-01',
      effective_to: null,
      is_active: 1,
      emp_pf_percent: 12,
      emp_pf_base: 'earned_basic_da',
      emp_esi_percent: 0.75,
      emp_esi_gross_limit_paise: 2100000,
      emp_esi_base: 'total_earnings',
      pt_slabs_json: '[]',
      canteen_slabs_json: '[]',
      empr_pf_percent: 13,
      empr_pf_cap_paise: 1500000,
      empr_esi_percent: 3.25,
      empr_esi_gross_limit_paise: 2100000,
      service_charge_slabs_json: '[]',
      empr_uniform_min_days: 0,
      empr_uniform_amount_paise: 0,
      rounding_method: 'round',
    };

    const rows = Array.from({ length: 47 }, (_, i) => {
      const idx = i + 1;
      return makeAmmegaRow(idx, {
        hasAttendance: idx !== 44,
        isConfirmed: true,
        cfg: mockCfg,
      });
    });

    const stats = buildDashboardStats(rows);
    expect(stats.earningsComplete).toBe(46);
    expect(stats.deductionsComplete).toBe(46);
    expect(stats.pendingConfirmations).toBe(0);
    expect(stats.validationErrors).toBe(1);
    expect(stats.netPayReady).toBe(46);
    expect(stats.incompleteEmployeeCodes).toEqual(['AME044']);
  });
});
