import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createClient, type Client } from '@libsql/client';
import { PayrollRepository } from '@/lib/db/repositories/payrollRepository';
import { mapRowToPayslip } from '@/components/payroll/PayslipsManager';
import { PayslipDocument } from '@/components/payroll/PayslipPrintSheet';
import type { ProcessedPayrollEmployeeRow } from '@/lib/payroll/payrollProcessingEngine';

const SCRATCH_DB_PATH = path.resolve(
  'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\reports_hub_test.sqlite'
);

const SAMPLE_ROW: ProcessedPayrollEmployeeRow = {
  employeeId: 'emp_1',
  employeeCode: 'GE001',
  employeeName: 'Ramesh Kumar',
  clientId: 'comp_a',
  clientName: 'Company A',
  department: 'Operations',
  designation: 'Technician',
  structureId: 'str_1',
  period: '2026-09',
  scheduledWorkingDays: 26,
  presentDays: 26,
  absentDays: 0,
  halfDays: 0,
  weeklyOffs: 4,
  holidays: 0,
  paidLeaves: 0,
  payableDays: 26,
  otHours: 0,
  actualGross: 16000,
  earnedBasic: 12000,
  earnedDa: 0,
  earnedBasicPlusDa: 12000,
  earnedHra: 4000,
  earnedOtherAllowance: 0,
  earnedElWages: 0,
  incentiveEarnings: 0,
  attendanceBonus: 0,
  bonus833: 0,
  totalEarnings: 16000,
  empPf: 1440,
  empEsi: 120,
  professionalTax: 0,
  canteen: 0,
  uniform: 0,
  advance: 0,
  room: 0,
  lwf: 0,
  totalDeductions: 1560,
  netPay: 14440,
  emprPf: 1560,
  emprEsi: 520,
  emprLwf: 0,
  serviceCharge: 800,
  emprUniform: 250,
  employerTotal: 3130,
  totalCtc: 19130,
  earningsComplete: true,
  deductionsComplete: true,
  canteenOverridden: false,
  canteenOverrideReason: null,
  validationStatus: 'Ready',
  validationMessages: [],
  pendingDeductionReasons: [],
  deductionStatuses: {
    pf: 'Calculated',
    esi: 'Calculated',
    pt: 'Calculated',
    canteen: 'Calculated',
    uniform: 'Confirmed Zero',
    advance: 'Confirmed Zero',
    room: 'Confirmed Zero',
    lwf: 'Confirmed Zero',
  },
};

describe('Reports & Payslips Hub — Snapshot Isolation, History & Privacy', () => {
  let db: Client;
  let repo: PayrollRepository;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.executeMultiple(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        employee_code TEXT NOT NULL,
        client_id TEXT NOT NULL
      );
      CREATE TABLE payroll_runs (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        payroll_period TEXT NOT NULL,
        status TEXT NOT NULL,
        employee_count INTEGER NOT NULL DEFAULT 0,
        total_gross_paise INTEGER NOT NULL DEFAULT 0,
        total_earned_gross_paise INTEGER NOT NULL DEFAULT 0,
        total_deductions_paise INTEGER NOT NULL DEFAULT 0,
        total_net_payable_paise INTEGER NOT NULL DEFAULT 0,
        total_employer_cost_paise INTEGER NOT NULL DEFAULT 0,
        finalized_by TEXT,
        finalized_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE payroll_employee_details (
        id TEXT PRIMARY KEY,
        payroll_run_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        structure_id TEXT NOT NULL,
        fixed_gross_paise INTEGER DEFAULT 0,
        earned_gross_paise INTEGER DEFAULT 0,
        total_deductions_paise INTEGER DEFAULT 0,
        net_payable_paise INTEGER DEFAULT 0,
        employer_cost_paise INTEGER DEFAULT 0,
        present_days REAL DEFAULT 26,
        absent_days REAL DEFAULT 0,
        half_days REAL DEFAULT 0,
        paid_leaves REAL DEFAULT 0,
        weekly_offs REAL DEFAULT 4,
        holidays REAL DEFAULT 0,
        payable_days REAL DEFAULT 26,
        ot_hours REAL DEFAULT 0,
        snapshot_json TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO client_companies (id, name) VALUES
        ('comp_a', 'Company A'),
        ('comp_b', 'Company B');

      INSERT INTO employees (id, name, employee_code, client_id) VALUES
        ('emp_1', 'Ramesh Kumar', 'GE001', 'comp_a'),
        ('emp_2', 'Suresh Verma', 'GE002', 'comp_b');

      -- 1. Draft run (MUST be excluded from finalized history)
      INSERT INTO payroll_runs (id, client_id, payroll_period, status, employee_count, total_gross_paise, total_earned_gross_paise, total_deductions_paise, total_net_payable_paise, total_employer_cost_paise)
      VALUES ('run_draft', 'comp_a', '2026-10', 'draft', 1, 2000000, 2000000, 200000, 1800000, 2300000);

      -- 2. Locked run for comp_a (MUST be included)
      INSERT INTO payroll_runs (id, client_id, payroll_period, status, employee_count, total_gross_paise, total_earned_gross_paise, total_deductions_paise, total_net_payable_paise, total_employer_cost_paise, finalized_at)
      VALUES ('run_locked', 'comp_a', '2026-09', 'locked', 1, 1600000, 1600000, 156000, 1444000, 1913000, '2026-10-01T10:00:00Z');

      -- 3. Paid run for comp_b (MUST be included only for emp_2 / comp_b)
      INSERT INTO payroll_runs (id, client_id, payroll_period, status, employee_count, total_gross_paise, total_earned_gross_paise, total_deductions_paise, total_net_payable_paise, total_employer_cost_paise, finalized_at)
      VALUES ('run_paid_b', 'comp_b', '2026-09', 'paid', 1, 1800000, 1800000, 180000, 1620000, 2100000, '2026-10-02T10:00:00Z');
    `);

    const snapJson = JSON.stringify(SAMPLE_ROW);
    await db.execute({
      sql: `INSERT INTO payroll_employee_details (
              id, payroll_run_id, employee_id, structure_id,
              fixed_gross_paise, earned_gross_paise, total_deductions_paise, net_payable_paise, employer_cost_paise,
              snapshot_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: ['det_draft', 'run_draft', 'emp_1', 'str_1', 2000000, 2000000, 200000, 1800000, 2300000, snapJson],
    });
    await db.execute({
      sql: `INSERT INTO payroll_employee_details (
              id, payroll_run_id, employee_id, structure_id,
              fixed_gross_paise, earned_gross_paise, total_deductions_paise, net_payable_paise, employer_cost_paise,
              snapshot_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: ['det_locked', 'run_locked', 'emp_1', 'str_1', 1600000, 1600000, 156000, 1444000, 1913000, snapJson],
    });
    await db.execute({
      sql: `INSERT INTO payroll_employee_details (
              id, payroll_run_id, employee_id, structure_id,
              fixed_gross_paise, earned_gross_paise, total_deductions_paise, net_payable_paise, employer_cost_paise,
              snapshot_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: ['det_paid_b', 'run_paid_b', 'emp_2', 'str_2', 1800000, 1800000, 180000, 1620000, 2100000, snapJson],
    });

    repo = new PayrollRepository(db);
  });

  afterAll(async () => {
    db.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {
      // Ignore Windows file-handle release delay on scratch cleanup
    }
  });

  it('excludes draft runs and isolates employee salary history', async () => {
    const emp1History = await repo.getEmployeeSalaryHistory({ employeeId: 'emp_1' });
    expect(emp1History).toHaveLength(1);
    expect(emp1History[0].payroll_run_id).toBe('run_locked');
    expect(emp1History[0].period).toBe('2026-09');
    expect(emp1History[0].employee_id).toBe('emp_1');
    expect(emp1History[0].net_payable_paise).toBe(1444000);

    const emp1WrongComp = await repo.getEmployeeSalaryHistory({
      clientId: 'comp_b',
      employeeId: 'emp_1',
    });
    expect(emp1WrongComp).toHaveLength(0);
  });

  it('reconciles register detail totals 1:1 with saved payroll run headers', async () => {
    const run = await repo.findRunById('run_locked');
    expect(run).not.toBeNull();
    const details = await repo.getEmployeeDetails('run_locked');
    expect(details).toHaveLength(1);

    const sumGross = details.reduce((s, d) => s + Number(d.earned_gross_paise), 0);
    const sumDed = details.reduce((s, d) => s + Number(d.total_deductions_paise), 0);
    const sumNet = details.reduce((s, d) => s + Number(d.net_payable_paise), 0);

    expect(sumGross).toBe(run!.total_earned_gross_paise);
    expect(sumDed).toBe(run!.total_deductions_paise);
    expect(sumNet).toBe(run!.total_net_payable_paise);
  });

  it('maps snapshot rows to payslip without exposing employer-side contributions or CTC', () => {
    const payslip = mapRowToPayslip(SAMPLE_ROW, 'run_locked', 'locked', 'Locked');
    const html = renderToStaticMarkup(React.createElement(PayslipDocument, { payslip }));

    expect(html).toContain('Ramesh Kumar');
    expect(html).toContain('GE001');
    expect(html).toContain('14,440');
    expect(html).not.toContain('Employer PF');
    expect(html).not.toContain('Employer ESI');
    expect(html).not.toContain('Service Charge');
    expect(html).not.toContain('Employer Uniform');
    expect(html).not.toContain('Total CTC');
    expect(html).not.toContain('19,130');
  });
});
