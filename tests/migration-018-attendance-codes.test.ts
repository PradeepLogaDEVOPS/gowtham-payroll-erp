import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { calculateCentralizedPayroll } from '@/lib/payroll/calculationService';
import { exportEmployeeDetailedGridExcel } from '@/lib/excel/attendanceExport';
import { calculateMonthlyAttendance } from '@/lib/attendance/calculations';

const LIVE_DB_PATH = 'D:/payroll Erp/payroll-erp/data/gowtham_erp.sqlite';
const MIGRATION_SQL_PATH = 'D:/payroll Erp/payroll-erp/migrations/018_attendance_codes_chd_fh_l.sql';

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
}

describe('Migration 018 – Safe SQLite Attendance Schema Migration (Scratch Copy Only)', () => {
  let tmpDir = '';
  let scratchDbPath = '';
  let client: Client;
  let liveHashBefore = '';
  let initialDailyCount = 0;
  let initialMappingCount = 0;
  let initialDailyIds: string[] = [];

  beforeAll(async () => {
    liveHashBefore = sha256File(LIVE_DB_PATH);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig018-scratch-'));
    scratchDbPath = path.join(tmpDir, 'gowtham_erp_scratch.sqlite');
    fs.copyFileSync(LIVE_DB_PATH, scratchDbPath);
    if (fs.existsSync(`${LIVE_DB_PATH}-wal`)) {
      fs.copyFileSync(`${LIVE_DB_PATH}-wal`, `${scratchDbPath}-wal`);
    }
    if (fs.existsSync(`${LIVE_DB_PATH}-shm`)) {
      fs.copyFileSync(`${LIVE_DB_PATH}-shm`, `${scratchDbPath}-shm`);
    }

    client = createClient({ url: `file:${scratchDbPath.replace(/\\/g, '/')}` });

    const cntDaily = await client.execute('SELECT COUNT(*) AS cnt FROM daily_attendance');
    initialDailyCount = Number(cntDaily.rows[0].cnt);
    const cntMap = await client.execute('SELECT COUNT(*) AS cnt FROM company_attendance_code_mappings');
    initialMappingCount = Number(cntMap.rows[0].cnt);

    const idsRes = await client.execute('SELECT id FROM daily_attendance ORDER BY id');
    initialDailyIds = idsRes.rows.map((r) => String(r.id));
  });

  afterAll(() => {
    try { client?.close(); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    const liveHashAfter = sha256File(LIVE_DB_PATH);
    expect(liveHashAfter).toBe(liveHashBefore);
  });

  it('applies migration 018 on the scratch copy while preserving all rows, IDs, FKs, indexes, and integrity', async () => {
    const rawSql = fs.readFileSync(MIGRATION_SQL_PATH, 'utf8');
    const statements = rawSql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);

    for (const stmt of statements) {
      await client.execute(stmt);
    }

    const integrity = await client.execute('PRAGMA integrity_check');
    expect(integrity.rows[0].integrity_check).toBe('ok');

    const fkCheck = await client.execute('PRAGMA foreign_key_check');
    expect(fkCheck.rows).toHaveLength(0);

    const cntDailyAfter = await client.execute('SELECT COUNT(*) AS cnt FROM daily_attendance');
    expect(Number(cntDailyAfter.rows[0].cnt)).toBe(initialDailyCount);

    const cntMapAfter = await client.execute('SELECT COUNT(*) AS cnt FROM company_attendance_code_mappings');
    expect(Number(cntMapAfter.rows[0].cnt)).toBe(initialMappingCount);

    const idsAfterRes = await client.execute('SELECT id FROM daily_attendance ORDER BY id');
    const idsAfter = idsAfterRes.rows.map((r) => String(r.id));
    expect(idsAfter).toEqual(initialDailyIds);

    const idxRes = await client.execute(
      `SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='daily_attendance' AND name LIKE 'idx_att_%' ORDER BY name`
    );
    expect(idxRes.rows.map((r) => String(r.name))).toEqual([
      'idx_att_client_date_status',
      'idx_att_date_client',
      'idx_att_date_status',
      'idx_att_date_working_hours',
      'idx_att_emp_date',
      'idx_att_emp_date_status',
    ]);
  });

  it('accepts L, CHD, FH, and all existing codes, rejects duplicates/invalid codes, and supports rollback', async () => {
    const am002Id = 'emp_1796533736750_4yucp_1';
    const ammegaId = 'comp_1796532811069_5qts1';
    const now = '2026-12-06T00:00:00.000Z';

    // Insert L, CHD, FH into daily_attendance on scratch DB
    await client.execute({
      sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, created_at, updated_at)
            VALUES (?, ?, ?, '2026-10-09', 'L', ?, ?)`,
      args: ['test_l_1', am002Id, ammegaId, now, now],
    });
    await client.execute({
      sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, created_at, updated_at)
            VALUES (?, ?, ?, '2026-10-03', 'CHD', ?, ?)`,
      args: ['test_chd_1', am002Id, ammegaId, now, now],
    });
    await client.execute({
      sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, created_at, updated_at)
            VALUES (?, ?, ?, '2026-10-31', 'FH', ?, ?)`,
      args: ['test_fh_1', am002Id, ammegaId, now, now],
    });

    const inserted = await client.execute(
      `SELECT id, status FROM daily_attendance WHERE id IN ('test_l_1', 'test_chd_1', 'test_fh_1') ORDER BY date`
    );
    expect(inserted.rows.map((r) => r.status)).toEqual(['CHD', 'L', 'FH']);

    // Insert L, CHD, FH into company_attendance_code_mappings
    await client.execute({
      sql: `INSERT INTO company_attendance_code_mappings (id, client_id, source_code, target_code, created_at, updated_at)
            VALUES ('map_l', ?, 'L', 'L', ?, ?)`,
      args: [ammegaId, now, now],
    });
    const mapRow = await client.execute(`SELECT target_code FROM company_attendance_code_mappings WHERE id = 'map_l'`);
    expect(mapRow.rows[0].target_code).toBe('L');

    // Reject duplicate (employee_id, date)
    await expect(
      client.execute({
        sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, created_at, updated_at)
              VALUES ('dup_row', ?, ?, '2026-10-09', 'P', ?, ?)`,
        args: [am002Id, ammegaId, now, now],
      })
    ).rejects.toThrow(/UNIQUE/i);

    // Reject invalid status code
    await expect(
      client.execute({
        sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, created_at, updated_at)
              VALUES ('bad_code', ?, ?, '2026-11-01', 'INVALID_XYZ', ?, ?)`,
        args: [am002Id, ammegaId, now, now],
      })
    ).rejects.toThrow(/CHECK/i);

    // Test ROLLBACK behaviour
    const tx = await client.transaction('write');
    await tx.execute({
      sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, created_at, updated_at)
            VALUES ('rollback_row', ?, ?, '2026-11-02', 'L', ?, ?)`,
      args: [am002Id, ammegaId, now, now],
    });
    await tx.rollback();

    const afterRollback = await client.execute(`SELECT id FROM daily_attendance WHERE id = 'rollback_row'`);
    expect(afterRollback.rows).toHaveLength(0);
  });

  it('verifies end-to-end AttendanceRepository, Payroll, Policy isolation, and Export on the migrated scratch DB', async () => {
    const repo = new AttendanceRepository(client);
    const am002Id = 'emp_1796533736750_4yucp_1';
    const ammegaId = 'comp_1796532811069_5qts1';

    // Add 2 more L days (Oct 20, Oct 24) to match AM002 fixture (already has Oct 9=L, Oct 15=CHD, plus existing 25 P and 1 CL)
    await repo.bulkUpsertDailyRecords([
      { employeeId: am002Id, clientId: ammegaId, date: '2026-10-20', status: 'L' },
      { employeeId: am002Id, clientId: ammegaId, date: '2026-10-24', status: 'L' },
    ]);
    // Remove test_fh_1 so AM002 matches exact Oct 2026 fixture (P=25, CL=1, CHD=1, L=3)
    await repo.deleteDailyRecord('test_fh_1');

    const summary = await repo.getComprehensiveMonthlySummary({
      month: '2026-10',
      clientId: ammegaId,
    });
    const am002 = summary.find((r) => r.employeeCode === 'AM002');
    console.log('SCRATCH AM002 SUMMARY:', am002);
    expect(am002).toBeDefined();
    expect(am002?.purePresentDays).toBe(25);
    expect(am002?.casualLeave).toBe(1);
    expect(am002?.compensatoryHolidays).toBe(1);
    expect(am002?.generalLeaves).toBe(3);
    expect(am002?.presentDays).toBe(25.5);
    expect(am002?.totalPayableDays).toBe(26.5);

    const totalPresent = summary.reduce((s, r) => s + r.presentDays, 0);
    const totalPayable = summary.reduce((s, r) => s + r.totalPayableDays, 0);
    expect(totalPresent).toBe(94.5);
    expect(totalPayable).toBe(95.5);

    // Verify Payroll Engine with retrieved daily records & policy isolation
    const dailyRows = await repo.getDailyRecords({ employeeId: am002Id, month: '2026-10' });
    const mappedDaily = dailyRows.map((d) => ({
      id: d.id,
      employeeId: d.employee_id,
      employeeCode: 'AM002',
      employeeName: 'YOGESH RAO',
      companyId: d.client_id,
      companyName: 'Ammega Poonamalae',
      department: 'Operations',
      designation: 'Staff',
      date: d.date,
      status: d.status,
      workingHours: d.working_hours,
      otHours: d.ot_hours,
      createdAt: d.created_at,
      createdBy: 'test',
      updatedAt: d.updated_at,
      updatedBy: 'test',
    }));

    const ammegaPayroll = calculateCentralizedPayroll({
      companyId: ammegaId,
      employeeId: am002Id,
      period: '2026-10',
      structure: null,
      attendance: { dailyRecords: mappedDaily },
    });
    expect(ammegaPayroll.calculationBase.paidDays).toBe(26.5);
    expect(ammegaPayroll.warnings.some((w) => w.includes('General Leave (L)'))).toBe(false);

    // Other company does not inherit Ammega's L policy
    const otherPayroll = calculateCentralizedPayroll({
      companyId: 'comp_1795676712883_t7la6',
      employeeId: am002Id,
      period: '2026-10',
      structure: null,
      attendance: { dailyRecords: mappedDaily },
    });
    expect(otherPayroll.warnings.some((w) => w.includes('General Leave (L) recorded for 3 day(s)'))).toBe(true);

    // Export check
    const monthly = calculateMonthlyAttendance(
      [{
        id: am002Id,
        slNo: 2,
        employeeCode: 'AM002',
        employeeId: 'AM002',
        name: 'YOGESH RAO',
        currentClientId: ammegaId,
        currentClientName: 'Ammega Poonamalae',
        status: 'active',
        dateOfJoining: '2025-01-01',
        createdAt: '2025-01-01T00:00:00.000Z',
        createdBy: 'test',
        updatedAt: '2025-01-01T00:00:00.000Z',
        updatedBy: 'test',
      } as any],
      mappedDaily,
      2026,
      10
    );
    const exportBlob = await exportEmployeeDetailedGridExcel(monthly, 2026, 10);
    expect(exportBlob.size).toBeGreaterThan(0);
  });
});
