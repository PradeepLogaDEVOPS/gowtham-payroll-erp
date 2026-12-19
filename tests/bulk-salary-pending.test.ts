import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import * as XLSX from 'xlsx';
import {
  getPendingSalaryStructureSummary,
  processBulkSalaryMasterImport,
} from '@/lib/salary/bulkMasterService';
import { parseSalaryMasterExcel } from '@/lib/excel/salaryMasterExcel';

const SCRATCH_DB_PATH = path.resolve(
  'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\bulk_salary_pending_test.sqlite'
);

function buildWorkbookBuffer(rows: any[][]): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Actual Salary Master');
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return buf as ArrayBuffer;
}

describe('Company-Based Pending Employee Selection for Bulk Salary Structure Import', () => {
  let db: Client;

  beforeAll(async () => {
    fs.mkdirSync(path.dirname(SCRATCH_DB_PATH), { recursive: true });
    if (fs.existsSync(SCRATCH_DB_PATH)) {
      fs.unlinkSync(SCRATCH_DB_PATH);
    }
    db = createClient({ url: `file:${SCRATCH_DB_PATH}` });
    await db.executeMultiple(`
      CREATE TABLE client_companies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active'
      );
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL
      );
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        employee_code TEXT NOT NULL,
        old_code TEXT,
        name TEXT NOT NULL,
        designation TEXT,
        department TEXT,
        current_client_id TEXT,
        status TEXT DEFAULT 'active'
      );
      CREATE TABLE salary_structures (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        salary_type TEXT DEFAULT 'monthly_fixed',
        base_rate_paise INTEGER DEFAULT 0,
        effective_from TEXT NOT NULL,
        effective_from_date TEXT,
        effective_to TEXT,
        basic_paise INTEGER DEFAULT 0,
        da_paise INTEGER DEFAULT 0,
        hra_paise INTEGER DEFAULT 0,
        other_allowance_paise INTEGER DEFAULT 0,
        el_wages_paise INTEGER DEFAULT 0,
        total_actual_earnings_paise INTEGER DEFAULT 0,
        gross_salary_paise INTEGER DEFAULT 0,
        total_deductions_paise INTEGER DEFAULT 0,
        net_salary_paise INTEGER DEFAULT 0,
        employer_cost_paise INTEGER DEFAULT 0,
        components_json TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        version INTEGER DEFAULT 1,
        approved_by TEXT,
        approved_at TEXT,
        is_active INTEGER DEFAULT 1,
        remarks TEXT,
        created_at TEXT,
        updated_at TEXT
      );
      CREATE TABLE salary_structure_components (
        id TEXT PRIMARY KEY,
        structure_id TEXT NOT NULL,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT,
        calc_type TEXT,
        amount_paise INTEGER DEFAULT 0,
        percentage REAL DEFAULT 0,
        base_component_code TEXT,
        formula_expression TEXT,
        is_attendance_dependent INTEGER DEFAULT 0,
        is_statutory INTEGER DEFAULT 0,
        sort_order INTEGER DEFAULT 0
      );
      CREATE TABLE salary_revisions (
        id TEXT PRIMARY KEY,
        structure_id TEXT,
        employee_id TEXT,
        client_id TEXT,
        revision_number INTEGER,
        effective_date TEXT,
        previous_gross_paise INTEGER,
        new_gross_paise INTEGER,
        previous_components_json TEXT,
        new_components_json TEXT,
        reason TEXT,
        changed_by TEXT,
        created_at TEXT
      );
      CREATE TABLE audit_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        user_email TEXT,
        action TEXT,
        resource_type TEXT,
        resource_id TEXT,
        details TEXT,
        created_at TEXT
      );

      INSERT INTO users (id, email) VALUES ('admin-1', 'admin@gowtham.local');

      INSERT INTO client_companies (id, name, code, status) VALUES
        ('comp_paharpur', 'Paharpur', 'CC-001', 'active'),
        ('comp_gowtham', 'Gowtham Enterprises', 'CC-002', 'active'),
        ('comp_ammega', 'Ammega', 'CC-003', 'active');

      INSERT INTO employees (id, employee_code, name, designation, department, current_client_id, status) VALUES
        ('e_p1', 'PPE001', 'Paharpur Assigned', 'Operator', 'Ops', 'comp_paharpur', 'active'),
        ('e_p2', 'PPE002', 'Paharpur Pending', 'Helper', 'Ops', 'comp_paharpur', 'active'),
        ('e_g1', 'GE001', 'Gowtham Pending 1', 'Supervisor', 'Admin', 'comp_gowtham', 'active'),
        ('e_g2', 'GE002', 'Gowtham Pending 2', 'Technician', 'Maint', 'comp_gowtham', 'active'),
        ('e_a1', 'AMM001', 'Ammega Assigned', 'Fitter', 'Prod', 'comp_ammega', 'active'),
        ('e_a2', 'AMM002', 'Ammega Pending', 'Welder', 'Prod', 'comp_ammega', 'active');

      -- Pre-assign salary structures for e_p1 and e_a1
      INSERT INTO salary_structures (id, employee_id, client_id, effective_from, gross_salary_paise, basic_paise, is_active, status, version)
      VALUES
        ('sal_p1', 'e_p1', 'comp_paharpur', '2026-09-01', 1500000, 1500000, 1, 'active', 1),
        ('sal_a1', 'e_a1', 'comp_ammega', '2026-09-01', 1800000, 1800000, 1, 'active', 1);
    `);
  });

  afterAll(async () => {
    db.close();
    try {
      if (fs.existsSync(SCRATCH_DB_PATH)) {
        fs.unlinkSync(SCRATCH_DB_PATH);
      }
    } catch {
      // Ignore Windows handle release delay
    }
  });

  it('loads isolated pending counts & employees for CC-001, CC-002, and CC-003', async () => {
    const p = await getPendingSalaryStructureSummary(db, 'comp_paharpur');
    expect(p.totalEmployees).toBe(2);
    expect(p.assignedCount).toBe(1);
    expect(p.pendingCount).toBe(1);
    expect(p.pendingEmployees.map((e) => e.employee_code)).toEqual(['PPE002']);

    const g = await getPendingSalaryStructureSummary(db, 'comp_gowtham');
    expect(g.totalEmployees).toBe(2);
    expect(g.assignedCount).toBe(0);
    expect(g.pendingCount).toBe(2);
    expect(g.pendingEmployees.map((e) => e.employee_code)).toEqual(['GE001', 'GE002']);

    const a = await getPendingSalaryStructureSummary(db, 'comp_ammega');
    expect(a.totalEmployees).toBe(2);
    expect(a.assignedCount).toBe(1);
    expect(a.pendingCount).toBe(1);
    expect(a.pendingEmployees.map((e) => e.employee_code)).toEqual(['AMM002']);
  });

  it('validates strict code match, duplicates, missing/invalid salary, cross-company, and existing masters', async () => {
    const summary = await getPendingSalaryStructureSummary(db, 'comp_paharpur');
    const existingMap = new Map(summary.assignedEmployeeIds.map((id) => [id, { employee_id: id }]));

    const buf = buildWorkbookBuffer([
      ['Original Employee Code', 'Employee Name', 'Actual Basic (₹)', 'Actual DA / VDA (₹)', 'Actual HRA (₹)'],
      ['PPE002', 'Paharpur Pending', 12000, 2000, 1000],        // Valid pending
      ['PPE001', 'Paharpur Assigned', 15000, 0, 0],             // Already assigned
      ['PPE002', 'Paharpur Pending', 12000, 2000, 1000],        // Duplicate
      ['GE001', 'Gowtham Pending 1', 14000, 0, 0],              // Cross-company
      ['UNKNOWN99', 'Unknown Person', 10000, 0, 0],             // Unmatched code
      ['', 'Paharpur Pending', 12000, 0, 0],                    // Name-only (must fail)
      ['PPE002_MISSING', 'Missing', '', '', ''],                // Unmatched + missing
    ]);

    const parsed = await parseSalaryMasterExcel(
      buf,
      summary.companyEmployees,
      'comp_paharpur',
      existingMap
    );

    const eligiblePending = parsed.rows.filter((r) => r.status === 'valid' && !r.isExistingMaster);
    const existingMatched = parsed.rows.filter((r) => r.status === 'valid' && r.isExistingMaster);
    expect(eligiblePending).toHaveLength(1);
    expect(eligiblePending[0].employeeCode).toBe('PPE002');
    expect(existingMatched).toHaveLength(1);
    expect(existingMatched[0].employeeCode).toBe('PPE001');
    expect(parsed.duplicateCount).toBe(1);
    expect(parsed.unmatchedCount).toBe(4);
  });

  it('creates salary structures only for pending employees, preserves existing, and removes created from pending list', async () => {
    const result = await processBulkSalaryMasterImport(db, {
      clientId: 'comp_gowtham',
      overwriteExisting: false,
      userId: 'admin-1',
      userEmail: 'admin@gowtham.local',
      records: [
        {
          employeeId: 'e_g1',
          employeeCode: 'GE001',
          effectiveFrom: '2026-09-01',
          basic: 14000,
          da: 1000,
          hra: 2000,
          otherAllowance: 0,
          elWages: 0,
        },
      ],
    });

    expect(result.ok).toBe(true);
    expect(result.stats.created).toBe(1);
    expect(result.stats.skipped).toBe(0);

    // Refresh pending list for Gowtham Enterprises: GE001 disappears, GE002 remains pending
    const after = await getPendingSalaryStructureSummary(db, 'comp_gowtham');
    expect(after.totalEmployees).toBe(2);
    expect(after.assignedCount).toBe(1);
    expect(after.pendingCount).toBe(1);
    expect(after.pendingEmployees.map((e) => e.employee_code)).toEqual(['GE002']);
  });
});
