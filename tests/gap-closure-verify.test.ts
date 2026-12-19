import { describe, it, expect } from 'vitest';
import { createClient } from '@libsql/client';
import fs from 'node:fs';
import { SalaryRepository } from '../lib/db/repositories/salaryRepository';
import { EmployeeRepository } from '../lib/db/repositories/employeeRepository';
import { AttendanceRepository } from '../lib/db/repositories/attendanceRepository';
import { createAttendanceEmployeeMatcher } from '../lib/excel/attendanceImport';

const REHEARSAL_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/recovery_rehearsal_final_20261128.sqlite';
const BENCH_10K_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/bench_10k.sqlite';
const BENCH_50K_DB = 'C:/Users/pradeep/.gemini/antigravity/brain/c258001b-f4b0-4fc0-acdb-b03549b35403/scratch/bench_50k.sqlite';
const PAHARPUR_ID = 'comp_1795676712883_t7la6';

describe('Gap-Closure Verification — Server-Wide Totals, Pagination, Slim Import & Attendance KPIs', () => {
  it('computes server-wide Salary Master totals across all 156 Paharpur structures even when paginated to 50 rows', async () => {
    process.env.PAYROLL_DB_PATH = REHEARSAL_DB;
    const db = createClient({ url: `file:${REHEARSAL_DB}` });
    try {
      const repo = new SalaryRepository(db);
      const full = await repo.listStructures({ clientId: PAHARPUR_ID, status: 'active', limit: 1000, offset: 0 });
      const page1 = await repo.listStructures({ clientId: PAHARPUR_ID, status: 'active', limit: 50, offset: 0 });
      const page4 = await repo.listStructures({ clientId: PAHARPUR_ID, status: 'active', limit: 50, offset: 150 });
      const empty = await repo.listStructures({ clientId: PAHARPUR_ID, status: 'active', search: '__NON_EXISTENT_999__', limit: 50, offset: 0 });

      expect(page1.structures.length).toBe(50);
      expect(page4.structures.length).toBe(6);
      expect(page1.total).toBe(156);
      expect(page1.totals.count).toBe(156);
      expect(page1.totals).toEqual(full.totals);
      expect(page1.totals.totalActualEarningsPaise).toBeGreaterThan(0);

      expect(empty.structures.length).toBe(0);
      expect(empty.total).toBe(0);
      expect(empty.totals.count).toBe(0);

      // Search & status filters (including multi-page search totals)
      const ppe004 = await repo.listStructures({ clientId: PAHARPUR_ID, status: 'active', search: 'PPE004', limit: 50, offset: 0 });
      expect(ppe004.structures.length).toBe(1);
      expect(ppe004.totals.count).toBe(1);

      const searchFull = await repo.listStructures({ clientId: PAHARPUR_ID, status: 'active', search: 'PPE0', limit: 1000, offset: 0 });
      const searchPage1 = await repo.listStructures({ clientId: PAHARPUR_ID, status: 'active', search: 'PPE0', limit: 20, offset: 0 });
      const searchPage2 = await repo.listStructures({ clientId: PAHARPUR_ID, status: 'active', search: 'PPE0', limit: 20, offset: 20 });
      expect(searchFull.total).toBeGreaterThan(20);
      expect(searchPage1.structures.length).toBe(20);
      expect(searchPage2.structures.length).toBeGreaterThan(0);
      expect(searchPage1.totals).toEqual(searchFull.totals);
      expect(searchPage2.totals).toEqual(searchFull.totals);
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
    }
  });

  it('verifies Attendance KPIs across complete Paharpur Sep 2026 dataset', async () => {
    process.env.PAYROLL_DB_PATH = REHEARSAL_DB;
    const db = createClient({ url: `file:${REHEARSAL_DB}` });
    try {
      const attRepo = new AttendanceRepository(db);
      const summaries = await attRepo.getComprehensiveMonthlySummary({ clientId: PAHARPUR_ID, month: '2026-09' });
      expect(summaries.length).toBe(156);
      const withAtt = summaries.filter((s) => s.presentDays + s.halfDays + s.absentDays + s.weeklyOffs + s.holidays > 0);
      expect(withAtt.length).toBe(156);
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
    }
  });

  it('verifies ultra-slim listForAttendanceMatching on 10,000+ employees without name-only matching or cross-company bleed', async () => {
    process.env.PAYROLL_DB_PATH = BENCH_10K_DB;
    const db = createClient({ url: `file:${BENCH_10K_DB}` });
    try {
      const empRepo = new EmployeeRepository(db);
      const t0 = performance.now();
      const rows = await empRepo.listForAttendanceMatching('comp_10k_bench');
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      const kb = Math.round((Buffer.byteLength(JSON.stringify(rows), 'utf8') / 1024) * 10) / 10;

      expect(rows.length).toBe(10000);
      const sample: any = rows[0];
      expect(sample.designation).toBeUndefined();
      expect(sample.department).toBeUndefined();
      expect(sample.bank_account_no).toBeUndefined();

      const matcher = createAttendanceEmployeeMatcher(rows, 'comp_10k_bench');
      expect(matcher.match('SK09999').status).toBe('matched');
      // Name-only string must NOT match
      expect(matcher.match('Scale Worker 1').status).toBe('unmatched');
      // Cross-company code must NOT match
      expect(matcher.match('PPE001').status).toBe('unmatched');

      console.log('SLIM_MATCHER_10K:', JSON.stringify({ count: rows.length, ms, kb }));
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
    }
  });

  it('verifies server-side Attendance KPIs on 10,000 employees and 30,000+ attendance rows against independent SQL', async () => {
    process.env.PAYROLL_DB_PATH = BENCH_10K_DB;
    const db = createClient({ url: `file:${BENCH_10K_DB}` });
    try {
      const attRepo = new AttendanceRepository(db);
      const t0 = performance.now();
      const overview = await attRepo.getMonthlyOverviewKPIs({ clientId: 'comp_10k_bench', month: '2026-10' });
      const overviewMs = Math.round((performance.now() - t0) * 100) / 100;

      const t1 = performance.now();
      const dash = await attRepo.getAttendanceDashboardStats({
        clientId: 'comp_10k_bench',
        date: '2026-10-01',
        month: '2026-10',
      });
      const dashMs = Math.round((performance.now() - t1) * 100) / 100;

      const sqlEmp = await db.execute({
        sql: `SELECT COUNT(*) as total, COUNT(CASE WHEN status = 'active' THEN 1 END) as active FROM employees WHERE current_client_id = ?`,
        args: ['comp_10k_bench'],
      });
      const sqlAtt = await db.execute({
        sql: `SELECT
                COUNT(DISTINCT employee_id) as withAtt,
                COUNT(CASE WHEN status = 'P' THEN 1 END) as presentDays,
                COUNT(CASE WHEN date = '2026-10-01' AND status = 'P' THEN 1 END) as presentToday,
                COALESCE(SUM(ot_hours), 0) as otHours
              FROM daily_attendance
              WHERE client_id = ? AND date >= '2026-10-01' AND date <= '2026-10-31'`,
        args: ['comp_10k_bench'],
      });

      const empRow = sqlEmp.rows[0] as any;
      const attRow = sqlAtt.rows[0] as any;

      expect(overview.totalEligibleEmployees).toBe(Number(empRow.total));
      expect(overview.totalActiveEmployees).toBe(Number(empRow.active));
      expect(overview.employeesWithAttendance).toBe(Number(attRow.withAtt));
      expect(overview.presentDays).toBe(Number(attRow.presentDays));
      expect(overview.totalOtHours).toBe(Number(attRow.otHours));
      expect(overview.totalPayableDays).toBe(Number(attRow.presentDays));

      expect(dash.totalActiveEmployees).toBe(Number(empRow.active));
      expect(dash.presentToday).toBe(Number(attRow.presentToday));
      expect(dash.monthlySummary.presentDays).toBe(Number(attRow.presentDays));
      expect(dash.monthlySummary.totalOvertimeHours).toBe(Number(attRow.otHours));

      console.log('KPI_SERVER_10K:', JSON.stringify({ overviewMs, dashMs, totalActive: overview.totalActiveEmployees, presentDays: overview.presentDays, otHours: overview.totalOtHours }));
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
    }
  });

  it('paginates Salary Excel export cleanly beyond 50,000 synthetic structures with zero duplicates or drops', async () => {
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(BENCH_50K_DB + ext)) fs.unlinkSync(BENCH_50K_DB + ext);
    }
    fs.copyFileSync(REHEARSAL_DB, BENCH_50K_DB);
    process.env.PAYROLL_DB_PATH = BENCH_50K_DB;
    const db = createClient({ url: `file:${BENCH_50K_DB}` });
    try {
      const CID = 'comp_50k_bench';
      const now = new Date().toISOString();
      await db.execute({
        sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at) VALUES (?, 'CC-50K', 'Scale Test 50K Co', 'Admin', '9999999999', '50k@test.local', 'active', ?, ?)`,
        args: [CID, now, now],
      });

      const tx = await db.transaction('write');
      for (let i = 0; i < 50500; i++) {
        const eid = `emp_50k_${i}`;
        const code = `S50K${String(i + 1).padStart(5, '0')}`;
        await tx.execute({
          sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, actual_gross_salary_paise, created_at, updated_at)
                VALUES (?, ?, ?, ?, '2026-01-01', 'Operator', 'Ops', '9876543210', 'active', 1500000, ?, ?)`,
          args: [eid, code, CID, `Worker ${i + 1}`, now, now],
        });
        await tx.execute({
          sql: `INSERT INTO salary_structures (id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise, total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date, status, is_active, version, basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise, created_at, updated_at)
                VALUES (?, ?, ?, 'monthly_fixed', 1500000, 1500000, 0, 1500000, 1500000, '2026-01-01', '2026-01-01', 'active', 1, 1, 800000, 400000, 200000, 100000, 0, 1500000, ?, ?)`,
          args: [`sal_50k_${i}`, eid, CID, now, now],
        });
      }
      await tx.commit();

      const repo = new SalaryRepository(db);
      const EXPORT_PAGE_SIZE = 5000;
      const collected: any[] = [];
      const seenIds = new Set<string>();
      let offset = 0;
      let hasMore = true;
      let pages = 0;
      while (hasMore) {
        const page = await repo.listStructures({
          clientId: CID,
          status: 'active',
          limit: EXPORT_PAGE_SIZE,
          offset,
        });
        pages += 1;
        for (const s of page.structures) {
          const key = String(s.id || s.employee_id);
          if (!seenIds.has(key)) {
            seenIds.add(key);
            collected.push(s);
          }
        }
        hasMore = offset + page.structures.length < page.total && page.structures.length > 0;
        offset += page.structures.length;
      }

      expect(pages).toBe(11);
      expect(collected.length).toBe(50500);
      expect(seenIds.size).toBe(50500);
      console.log('EXPORT_50K_PAGINATION:', JSON.stringify({ pages, exported: collected.length, unique: seenIds.size }));
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
      for (const ext of ['', '-wal', '-shm']) {
        try {
          if (fs.existsSync(BENCH_50K_DB + ext)) fs.unlinkSync(BENCH_50K_DB + ext);
        } catch {
          // Windows file handle release may lag briefly after db.close()
        }
      }
    }
  }, 60000);
});
