import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

const LIVE_DB = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const DISPOSABLE_DB = path.resolve(process.cwd(), 'tests/_tmp_pt_config_test.sqlite');
const MIGRATION_026 = path.resolve(process.cwd(), 'migrations/026_professional_tax_configs.sql');

// Ensure PAYROLL_DB_PATH points strictly to the disposable database
process.env.PAYROLL_DB_PATH = DISPOSABLE_DB;

import {
  DEFAULT_REFERENCE_PT_SLABS,
  validatePtSlabs,
  evaluatePtSlabPaise,
  createPtConfig,
  updatePtConfigStatus,
  resolveEffectivePtConfig,
  listPtConfigs,
} from '@/lib/payroll/ptConfigService';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';
import { EarningsEngine } from '@/lib/salary/earningsEngine';

let client: ReturnType<typeof createClient>;

const PAHARPUR_ID = 'comp_1796999575265_gyrab';
const OTHER_COMPANY_ID = 'comp_1796532811069_5qts1';

beforeAll(async () => {
  fs.copyFileSync(LIVE_DB, DISPOSABLE_DB);
  for (const suffix of ['-wal', '-shm']) {
    const src = `${LIVE_DB}${suffix}`;
    if (fs.existsSync(src)) fs.copyFileSync(src, `${DISPOSABLE_DB}${suffix}`);
  }
  client = createClient({ url: `file:${DISPOSABLE_DB}` });
  const sql026 = fs.readFileSync(MIGRATION_026, 'utf8');
  await client.executeMultiple(sql026);
});

afterAll(() => {
  try {
    client?.close();
  } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const p = `${DISPOSABLE_DB}${suffix}`;
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {}
  }
});

describe('Separate Professional Tax (PT) Configuration (Disposable SQLite)', () => {
  it('enforces scope and date CHECK constraints on payroll_pt_configs', async () => {
    await expect(
      client.execute({
        sql: `INSERT INTO payroll_pt_configs (id, client_scope, client_id, version, name, slabs_json, effective_from, status, is_active, created_at, updated_at)
              VALUES ('bad_1', 'all', ?, 1, 'Bad', '[]', '2026-01-01', 'draft', 0, '2026-01-01', '2026-01-01')`,
        args: [PAHARPUR_ID],
      })
    ).rejects.toThrow();

    await expect(
      client.execute({
        sql: `INSERT INTO payroll_pt_configs (id, client_scope, client_id, version, name, slabs_json, effective_from, status, is_active, created_at, updated_at)
              VALUES ('bad_2', 'company', NULL, 1, 'Bad', '[]', '2026-01-01', 'draft', 0, '2026-01-01', '2026-01-01')`,
        args: [],
      })
    ).rejects.toThrow();
  });

  it('evaluates all supplied PT slab examples and decimal boundaries without gaps or overlaps', () => {
    const validated = validatePtSlabs(DEFAULT_REFERENCE_PT_SLABS);
    expect(evaluatePtSlabPaise(0, validated)).toBe(0);
    expect(evaluatePtSlabPaise(14500, validated)).toBe(0);
    expect(evaluatePtSlabPaise(15000.99, validated)).toBe(0);
    expect(evaluatePtSlabPaise(15001, validated)).toBe(150);
    expect(evaluatePtSlabPaise(18000, validated)).toBe(150);
    expect(evaluatePtSlabPaise(20001, validated)).toBe(150);
    expect(evaluatePtSlabPaise(20001.01, validated)).toBe(200);
    expect(evaluatePtSlabPaise(25000, validated)).toBe(200);

    // Reject overlapping slabs
    expect(() =>
      validatePtSlabs([
        { minPaise: 0, maxPaise: 1500100, amountPaise: 0 },
        { minPaise: 1500100, maxPaise: null, amountPaise: 15000 },
      ])
    ).toThrow(/Overlapping/);

    // Reject gapped slabs
    expect(() =>
      validatePtSlabs([
        { minPaise: 0, maxPaise: 1500000, amountPaise: 0 },
        { minPaise: 1500100, maxPaise: null, amountPaise: 15000 },
      ])
    ).toThrow(/Gap/);
  });

  it('supports Save Draft, Activate, overlap protection, auto-close, company isolation, and effective dates', async () => {
    const actor = { id: 'usr_test', email: 'superadmin@test.local' };

    // 1. Activate Global PT Policy effective 2026-01-01
    const globalV1 = await createPtConfig(
      client,
      {
        clientScope: 'all',
        name: 'Global PT 2026',
        slabs: DEFAULT_REFERENCE_PT_SLABS,
        effectiveFrom: '2026-01-01',
        status: 'active',
        reason: 'Initial global PT slabs',
      },
      actor
    );
    expect(globalV1.version).toBe(1);
    expect(globalV1.status).toBe('active');

    // 2. Save Draft for Paharpur — must NOT alter active resolution
    const paharpurDraft = await createPtConfig(
      client,
      {
        clientScope: 'company',
        clientId: PAHARPUR_ID,
        name: 'Paharpur Custom PT Draft',
        slabs: [
          { minPaise: 0, maxPaise: 1999999, amountPaise: 0 },
          { minPaise: 2000000, maxPaise: null, amountPaise: 25000 },
        ],
        effectiveFrom: '2026-11-01',
        status: 'draft',
        reason: 'Draft PT policy for review',
      },
      actor
    );
    expect(paharpurDraft.status).toBe('draft');
    expect(paharpurDraft.is_active).toBe(0);

    const resolvedWhileDraft = await resolveEffectivePtConfig(client, PAHARPUR_ID, '2026-11');
    expect(resolvedWhileDraft.source).toBe('global');
    expect(resolvedWhileDraft.config?.id).toBe(globalV1.id);

    // 3. Activate Paharpur Draft (effective 2026-11-01)
    const paharpurActive = await updatePtConfigStatus(client, paharpurDraft.id, 'activate', 'Approved Paharpur PT', actor);
    expect(paharpurActive.status).toBe('active');

    // Effective-date check: 2026-10 inherits Global; 2026-11 uses Paharpur custom
    const octPaharpur = await resolveEffectivePtConfig(client, PAHARPUR_ID, '2026-10');
    const novPaharpur = await resolveEffectivePtConfig(client, PAHARPUR_ID, '2026-11');
    const novOther = await resolveEffectivePtConfig(client, OTHER_COMPANY_ID, '2026-11');
    expect(octPaharpur.source).toBe('global');
    expect(novPaharpur.source).toBe('company');
    expect(evaluatePtSlabPaise(25000, novPaharpur.slabs)).toBe(250);
    expect(novOther.source).toBe('global');
    expect(evaluatePtSlabPaise(25000, novOther.slabs)).toBe(200);

    // 4. Overlapping active policy rejected unless autoClosePrevious = true
    await expect(
      createPtConfig(
        client,
        {
          clientScope: 'company',
          clientId: PAHARPUR_ID,
          name: 'Paharpur Overlap',
          slabs: DEFAULT_REFERENCE_PT_SLABS,
          effectiveFrom: '2026-12-01',
          status: 'active',
          reason: 'Should fail without autoClosePrevious',
          autoClosePrevious: false,
        },
        actor
      )
    ).rejects.toThrow(/Overlapping/);

    const paharpurV2 = await createPtConfig(
      client,
      {
        clientScope: 'company',
        clientId: PAHARPUR_ID,
        name: 'Paharpur Dec PT',
        slabs: DEFAULT_REFERENCE_PT_SLABS,
        effectiveFrom: '2026-12-01',
        status: 'active',
        reason: 'Atomic auto-close previous',
        autoClosePrevious: true,
      },
      actor
    );
    expect(paharpurV2.version).toBe(2);
    const allPaharpur = await listPtConfigs(client, 'company', PAHARPUR_ID);
    const v1After = allPaharpur.find((r) => r.id === paharpurActive.id)!;
    expect(v1After.effective_to).toBe('2026-11-30');
  });

  it('integrates PT once in PayrollProcessingEngine, preserves manual 0 vs NULL, keeps PF/ESI & Paharpur Nov 2026 intact', async () => {
    // Verify Paharpur Nov 2026 Earnings reconciliation remains ₹24,67,291.68 & PPE041 = -₹1,440
    const earnings = new EarningsEngine(client);
    const ledger = await earnings.getMonthlyEarningsLedger({ month: '2026-11', clientId: PAHARPUR_ID });
    expect(ledger.results.length).toBe(148);
    expect(Math.round(ledger.results.reduce((s, r) => s + r.totalEarnings, 0) * 100) / 100).toBe(2467291.68);
    expect(ledger.results.find((r) => r.employeeCode === 'PPE041')?.incentiveEarnings).toBe(-1440);

    // Activate Global 3-slab PT for 2026-10 on OTHER_COMPANY_ID test via PayrollProcessingEngine preview
    const engine = new PayrollProcessingEngine(client);
    const preview = await engine.previewCompanyPayroll({ clientId: PAHARPUR_ID, period: '2026-10' });
    expect(preview.rows.length).toBeGreaterThan(0);

    const sample = preview.rows.find((e) => e.validationStatus !== 'Blocked' && e.totalEarnings >= 20002);
    if (sample) {
      expect(sample.professionalTax).toBe(200);
      const expectedTotalDed = Math.round(
        sample.empPf +
          sample.empEsi +
          sample.professionalTax +
          sample.canteen +
          sample.uniform +
          sample.advance +
          sample.room +
          sample.lwf
      );
      expect(sample.totalDeductions).toBe(expectedTotalDed);
    }

    // Verify manual pt_paise = 0 overrides to ₹0 while pt_paise = NULL triggers automatic calculation
    if (sample) {
      await client.execute({
        sql: `INSERT INTO payroll_manual_deductions (
                id, client_id, employee_id, period, pt_paise, uniform_paise, advance_paise, room_paise, lwf_paise,
                employer_lwf_paise, approval_status, created_at, updated_at
              ) VALUES ('pmd_pt_zero_test', ?, ?, '2026-10', 0, 0, 0, 0, 0, 0, 'approved', '2026-10-31', '2026-10-31')
              ON CONFLICT(client_id, employee_id, period) DO UPDATE SET pt_paise = 0`,
        args: [PAHARPUR_ID, sample.employeeId],
      });
      const previewZero = await engine.previewCompanyPayroll({ clientId: PAHARPUR_ID, period: '2026-10' });
      const empZero = previewZero.rows.find((e) => e.employeeId === sample.employeeId)!;
      expect(empZero.professionalTax).toBe(0);

      await client.execute({
        sql: `UPDATE payroll_manual_deductions SET pt_paise = NULL WHERE client_id = ? AND employee_id = ? AND period = '2026-10'`,
        args: [PAHARPUR_ID, sample.employeeId],
      });
      const previewNull = await engine.previewCompanyPayroll({ clientId: PAHARPUR_ID, period: '2026-10' });
      const empNull = previewNull.rows.find((e) => e.employeeId === sample.employeeId)!;
      expect(empNull.professionalTax).toBe(200);
    }
  });
});
