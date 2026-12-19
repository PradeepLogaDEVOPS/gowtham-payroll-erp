import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import * as XLSX from 'xlsx';
import { PayrollProcessingEngine } from 'D:/payroll Erp/payroll-erp/lib/payroll/payrollProcessingEngine';

const ROOT = 'D:\\payroll Erp\\payroll-erp';
const BACKUP_B = path.join(ROOT, 'backups', 'gowtham_erp_pre_mig015_20261128_1003.sqlite');
const REHEARSAL_DB = 'C:\\Users\\pradeep\\.gemini\\antigravity\\brain\\c258001b-f4b0-4fc0-acdb-b03549b35403\\scratch\\recovery_rehearsal_final_20261128.sqlite';
const XLSX_PATH = path.join(ROOT, 'data', 'source_excel', 'Paharpur_workings_for_Software.xlsx');
const EXPORT_JSON = path.join(ROOT, 'backups', 'forensic_historical_export_20261128.json');
const CLASS_JSON = path.join(ROOT, 'backups', 'forensic_audit_classification_20261128.json');

const PAHARPUR_ID = 'comp_1795676712883_t7la6';
const PERIOD = '2026-09';

describe('Final Isolated Recovery Rehearsal (No Live DB Changes)', () => {
  it('restores Backup B, applies 015+016, archives genuine audit evidence, reconstructs Draft 2026-09, and reconciles 156 employees', async () => {
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(REHEARSAL_DB + ext)) fs.unlinkSync(REHEARSAL_DB + ext);
    }

    fs.copyFileSync(BACKUP_B, REHEARSAL_DB);
    process.env.PAYROLL_DB_PATH = REHEARSAL_DB;
    const db = createClient({ url: `file:${REHEARSAL_DB.replace(/\\/g, '/')}` });

    const scalar = async (sql: string, args: any[] = []) => {
      const res = await db.execute({ sql, args });
      return Object.values(res.rows[0])[0];
    };

    const runSqlFile = async (filePath: string, migId: string, version: number, name: string) => {
      const sqlText = fs.readFileSync(filePath, 'utf8');
      const start = Date.now();
      for (const stmt of sqlText.split(';').map((s) => s.trim()).filter(Boolean)) {
        const clean = stmt
          .split('\n')
          .filter((l) => !l.trim().startsWith('--'))
          .join('\n')
          .trim();
        if (clean) await db.execute(clean);
      }
      const elapsed = Date.now() - start;
      await db.execute({
        sql: `INSERT OR IGNORE INTO database_migration_history (id, version, name, applied_at, execution_time_ms, checksum) VALUES (?, ?, ?, ?, ?, NULL)`,
        args: [migId, version, name, new Date().toISOString(), elapsed],
      });
    };

    try {
      const baselineIntegrity = await scalar('PRAGMA integrity_check');
      const baselineCounts = {
        employees: Number(await scalar('SELECT COUNT(*) FROM employees')),
        client_companies: Number(await scalar('SELECT COUNT(*) FROM client_companies')),
        salary_structures: Number(await scalar('SELECT COUNT(*) FROM salary_structures')),
        salary_structure_components: Number(await scalar('SELECT COUNT(*) FROM salary_structure_components')),
        daily_attendance: Number(await scalar('SELECT COUNT(*) FROM daily_attendance')),
        maxMigration: Number(await scalar('SELECT MAX(version) FROM database_migration_history')),
      };

      expect(baselineIntegrity).toBe('ok');
      expect(baselineCounts.employees).toBe(297);
      expect(baselineCounts.client_companies).toBe(3);
      expect(baselineCounts.salary_structures).toBe(156);
      expect(baselineCounts.salary_structure_components).toBe(780);
      expect(baselineCounts.daily_attendance).toBe(9175);

      await runSqlFile(
        path.join(ROOT, 'migrations', '015_paharpur_bonus_precision_v8.sql'),
        'mig_15',
        15,
        '015_paharpur_bonus_precision_v8.sql'
      );
      await runSqlFile(
        path.join(ROOT, 'migrations', '016_payroll_workflow_deduction_control.sql'),
        'mig_16',
        16,
        '016_payroll_workflow_deduction_control.sql'
      );
      const postMigMax = Number(await scalar('SELECT MAX(version) FROM database_migration_history'));
      const postMigIntegrity = await scalar('PRAGMA integrity_check');
      expect(postMigMax).toBe(16);
      expect(postMigIntegrity).toBe('ok');

      // Preserve ONLY genuine historical audit evidence
      const exportData = JSON.parse(fs.readFileSync(EXPORT_JSON, 'utf8'));
      const classData = JSON.parse(fs.readFileSync(CLASS_JSON, 'utf8'));
      const genuineAuditIds = new Set(
        classData.records.filter((r: any) => r.classification === 'GENUINE_BUSINESS').map((r: any) => r.id)
      );
      const genuineAuditRows = exportData.audit_logs_only_in_forensic.filter((r: any) => genuineAuditIds.has(r.id));
      expect(genuineAuditRows.length).toBe(314);

      const now = new Date().toISOString();
      await db.execute({
        sql: `INSERT INTO audit_logs (id, user_id, user_email, action, module, record_id, client_id, previous_value_json, new_value_json, reason, ip_address, timestamp)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          `aud_archive_hist_approvals_${Date.now()}`,
          'system-recovery',
          'system-recovery@gowtham.local',
          'HISTORICAL_APPROVAL_PRESERVED',
          'payroll',
          'pr_comp_1795676712883_t7la6_2026-09',
          PAHARPUR_ID,
          null,
          JSON.stringify({
            superseded_payroll_run: exportData.payroll_runs[0],
            historical_approvals: exportData.payroll_approvals,
            genuine_audit_summary: classData.genuine_counts_by_action,
            excluded_vitest_audit_ids: classData.test_generated_records.map((t: any) => t.id),
          }),
          'Preserved pre-recovery historical approval metadata and audit summary without attaching Approved status to reconstructed Draft run',
          '127.0.0.1',
          now,
        ],
      });

      const wb = XLSX.read(fs.readFileSync(XLSX_PATH), { type: 'buffer' });
      const paysheet = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Paysheet'], { header: 1, defval: '' });
      const xlByGe3p = new Map<string, any>();
      for (let i = 2; i < paysheet.length; i++) {
        const r = paysheet[i];
        const ge3p = String(r[1] || '').trim().toUpperCase();
        if (!ge3p.startsWith('GE3P')) continue;
        xlByGe3p.set(ge3p, {
          ge3p,
          name: String(r[2] || '').trim(),
          totalEarnings: Number(r[30] || 0),
          empPf: Number(r[31] || 0),
          empEsi: Number(r[32] || 0),
          pt: Number(r[33] || 0),
          canteen: Number(r[34] || 0),
          uniform: Number(r[35] || 0),
          advance: Number(r[36] || 0),
          room: Number(r[37] || 0),
          lwf: Number(r[38] || 0),
          totalDed: Number(r[39] || 0),
          netPay: Number(r[40] || 0),
          emprPf: Number(r[41] || 0),
          emprEsi: Number(r[42] || 0),
          emprLwf: Number(r[43] || 0),
          totalCtc: Number(r[47] || 0),
        });
      }
      expect(xlByGe3p.size).toBe(156);

      const emps = (
        await db.execute({
          sql: `SELECT id, employee_code, old_code, name FROM employees WHERE current_client_id = ? AND status != 'archived' ORDER BY employee_code`,
          args: [PAHARPUR_ID],
        })
      ).rows as any[];
      expect(emps.length).toBe(156);

      let uniformNonZero = 0;
      let uniformSum = 0;
      let advanceNonZero = 0;
      let advanceSum = 0;
      let roomNonZero = 0;
      let roomSum = 0;
      let lwfNonZero = 0;
      let explicitZeroCount = 0;
      let canteenOverrideCount = 0;

      const tx = await db.transaction('write');
      try {
        for (const emp of emps) {
          const ge3p = String(emp.old_code || '').toUpperCase();
          const xl = xlByGe3p.get(ge3p);
          expect(xl).toBeDefined();

          const isZero = xl.uniform === 0 && xl.advance === 0 && xl.room === 0 && xl.lwf === 0;
          if (xl.uniform > 0) { uniformNonZero++; uniformSum += xl.uniform; }
          if (xl.advance > 0) { advanceNonZero++; advanceSum += xl.advance; }
          if (xl.room > 0) { roomNonZero++; roomSum += xl.room; }
          if (xl.lwf > 0) lwfNonZero++;
          if (isZero) explicitZeroCount++;

          const canteenOverridePaise = emp.employee_code === 'PPE038' ? 0 : null;
          if (canteenOverridePaise !== null) canteenOverrideCount++;

          const pmdId = `pmd_${PAHARPUR_ID}_${emp.id}_${PERIOD}`;
          const srcTag = isZero ? 'zero_confirmed' : 'excel_import';
          const reason =
            emp.employee_code === 'PPE038'
              ? 'Recovered from Paharpur Sep 2026 workbook + verified PPE038 canteen exemption ₹0'
              : isZero
                ? 'Explicit zero confirmation from Paharpur Sep 2026 workbook'
                : 'Recovered from Paharpur Sep 2026 workbook';

          await tx.execute({
            sql: `INSERT INTO payroll_manual_deductions (
                    id, client_id, employee_id, period, uniform_paise, advance_paise, room_paise, lwf_paise,
                    reason, entered_by, created_at, updated_at, is_confirmed, confirmed_by, confirmed_at,
                    canteen_override_paise, canteen_override_reason, source
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
            args: [
              pmdId,
              PAHARPUR_ID,
              emp.id,
              PERIOD,
              Math.round(xl.uniform * 100),
              Math.round(xl.advance * 100),
              Math.round(xl.room * 100),
              Math.round(xl.lwf * 100),
              reason,
              'recovery-rehearsal@gowtham.local',
              now,
              now,
              'recovery-rehearsal@gowtham.local',
              now,
              canteenOverridePaise,
              canteenOverridePaise !== null ? 'Verified Sep 2026 canteen exemption' : null,
              srcTag,
            ],
          });
        }
        await tx.commit();
      } catch (err) {
        await tx.rollback();
        throw err;
      }

      const engine = new PayrollProcessingEngine(db);
      const draftRes = await engine.createOrUpdateDraftPayrollRun({
        clientId: PAHARPUR_ID,
        period: PERIOD,
        userEmail: 'recovery-rehearsal@gowtham.local',
        allowRecalculate: true,
      });

      const runHeader = (
        await db.execute({
          sql: `SELECT id, status, employee_count, approved_by, approved_at, submitted_by, submitted_at, total_earned_gross_paise, total_deductions_paise, total_net_payable_paise, total_employer_cost_paise FROM payroll_runs WHERE client_id = ? AND payroll_period = ?`,
          args: [PAHARPUR_ID, PERIOD],
        })
      ).rows[0] as any;

      const approvalRows = (
        await db.execute({
          sql: `SELECT id, action, from_status, to_status, performed_by FROM payroll_approvals WHERE payroll_run_id = ?`,
          args: [runHeader.id],
        })
      ).rows as any[];

      const snapshotCount = Number(
        await scalar('SELECT COUNT(*) FROM payroll_employee_details WHERE payroll_run_id = ?', [runHeader.id])
      );
      const pmdConfirmedCount = Number(
        await scalar('SELECT COUNT(*) FROM payroll_manual_deductions WHERE client_id = ? AND period = ? AND is_confirmed = 1', [PAHARPUR_ID, PERIOD])
      );

      expect(runHeader.status).toBe('draft');
      expect(runHeader.approved_by).toBeNull();
      expect(runHeader.approved_at).toBeNull();
      expect(snapshotCount).toBe(156);
      expect(pmdConfirmedCount).toBe(156);
      expect(approvalRows.every((a: any) => a.to_status === 'draft')).toBe(true);

      const empById = new Map(emps.map((e) => [String(e.id), e]));
      const mismatches: any[] = [];
      let sumErpEarnings = 0;
      let sumXlEarnings = 0;
      let sumErpDed = 0;
      let sumXlDed = 0;
      let sumErpNet = 0;
      let sumXlNet = 0;
      let sumErpCtc = 0;
      let sumXlCtc = 0;

      for (const row of draftRes.rows) {
        const emp = empById.get(String(row.employeeId));
        const ge3p = String(emp?.old_code || '').toUpperCase();
        const xl = xlByGe3p.get(ge3p);

        const erpCtc = row.totalCtc;
        const xlCtc = Math.round(xl.totalCtc * 100) / 100;

        sumErpEarnings += row.totalEarnings;
        sumXlEarnings += xl.totalEarnings;
        sumErpDed += row.totalDeductions;
        sumXlDed += xl.totalDed;
        sumErpNet += row.netPay;
        sumXlNet += xl.netPay;
        sumErpCtc += erpCtc;
        sumXlCtc += xlCtc;

        if (
          Math.abs(row.totalEarnings - xl.totalEarnings) > 0.02 ||
          Math.abs(row.totalDeductions - xl.totalDed) > 0.01 ||
          Math.abs(row.netPay - xl.netPay) > 0.02 ||
          Math.abs(erpCtc - xlCtc) > 0.02
        ) {
          mismatches.push({
            code: row.employeeCode,
            ge3p,
            erp: { earn: row.totalEarnings, ded: row.totalDeductions, net: row.netPay, ctc: erpCtc },
            xl: { earn: xl.totalEarnings, ded: xl.totalDed, net: xl.netPay, ctc: xlCtc },
          });
        }
      }

      const r2 = (n: number) => Math.round(n * 100) / 100;
      console.log('FINAL_REHEARSAL_RESULT:', JSON.stringify({
        rehearsalDb: REHEARSAL_DB,
        baselineIntegrity,
        baselineCounts,
        postMigMax,
        postMigIntegrity,
        archivedGenuineAuditCount: genuineAuditRows.length,
        excludedTestAuditCount: classData.test_generated_records.length,
        manualDeductions: {
          totalRows: emps.length,
          confirmedRows: pmdConfirmedCount,
          uniformNonZero,
          uniformSum,
          advanceNonZero,
          advanceSum,
          roomNonZero,
          roomSum,
          lwfNonZero,
          explicitZeroCount,
          canteenOverrideCount,
        },
        runHeader,
        approvalRows,
        snapshotCount,
        reconciliation: {
          employeeCount: draftRes.rows.length,
          mismatchCount: mismatches.length,
          mismatches,
          totals: {
            erpEarnings: r2(sumErpEarnings),
            xlEarnings: r2(sumXlEarnings),
            erpDeductions: r2(sumErpDed),
            xlDeductions: r2(sumXlDed),
            erpNetPay: r2(sumErpNet),
            xlNetPay: r2(sumXlNet),
            erpEmployerCtc: r2(sumErpCtc),
            xlEmployerCtc: r2(sumXlCtc),
          },
        },
      }, null, 2));

      expect(mismatches.length).toBe(0);
    } finally {
      delete process.env.PAYROLL_DB_PATH;
      db.close();
    }
  });
});
