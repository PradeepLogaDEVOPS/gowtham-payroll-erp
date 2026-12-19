import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const TEST_DB_PATH = path.join(os.tmpdir(), `editable_stat_cfg_${Date.now()}.sqlite`);
process.env.PAYROLL_DB_PATH = TEST_DB_PATH;

const mockUser = {
  id: 'u_super_stat',
  email: 'super@gowtham.local',
  role: 'superAdmin',
  assignedClientIds: [],
  isActive: true,
};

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

import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { POST as postStatutory } from '@/app/api/v1/payroll/statutory-config/route';
import { POST as postCompanyConfig, GET as getCompanyConfig } from '@/app/api/v1/payroll/config/route';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';
import { invalidateEarningsLedgerCache } from '@/lib/salary/earningsEngine';

function makeJsonReq(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: { cookie: '__session=test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Editable Employee PF & ESI Statutory Configuration (Global + Company Overrides)', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await runMigrations(db);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
            VALUES (?, ?, 'hash', 'Super Admin', 'superAdmin', 1, ?, ?)`,
      args: [mockUser.id, mockUser.email, now, now],
    });

    const companies = [
      { id: 'comp_global', code: 'CC-G', name: 'Global Inherit Co' },
      { id: 'comp_pf_only', code: 'CC-PF', name: 'Custom PF Only Co' },
      { id: 'comp_esi_only', code: 'CC-ESI', name: 'Custom ESI Only Co' },
      { id: 'comp_both', code: 'CC-BOTH', name: 'Custom Both Co' },
    ];

    for (const c of companies) {
      await db.execute({
        sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
              VALUES (?, ?, ?, 'Mgr', '9000000000', 'm@test.local', 'active', ?, ?)`,
        args: [c.id, c.code, c.name, now, now],
      });

      const empId = `emp_${c.id}`;
      await db.execute({
        sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, '2025-01-01', 'Staff', 'Ops', '9000000000', 'active', ?, ?)`,
        args: [empId, `E_${c.code}`, c.id, `${c.name} Worker`, now, now],
      });

      // Actual Basic+DA = 10000, HRA = 5000, Gross = 15000 (<= 21000 ESI eligible)
      await db.execute({
        sql: `INSERT INTO salary_structures (
                id, employee_id, client_id, salary_type, base_rate_paise, version, effective_from, is_active,
                basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise,
                conveyance_paise, total_actual_earnings_paise, gross_salary_paise, status, created_at, updated_at
              ) VALUES (?, ?, ?, 'monthly_fixed', 1500000, 1, '2026-01-01', 1, 600000, 400000, 500000, 0, 0, 0, 1500000, 1500000, 'active', ?, ?)`,
        args: [`sal_${c.id}`, empId, c.id, now, now],
      });

      const daysByMonth: Array<[string, number]> = [
        ['2026-10', 27],
        ['2026-11', 25],
      ];
      for (const [month, count] of daysByMonth) {
        for (let d = 1; d <= count; d++) {
          await db.execute({
            sql: `INSERT INTO daily_attendance (id, employee_id, client_id, date, status, ot_hours, created_at, updated_at)
                  VALUES (?, ?, ?, ?, 'P', 0, ?, ?)`,
            args: [`att_${c.id}_${month}_${d}`, empId, c.id, `${month}-${String(d).padStart(2, '0')}`, now, now],
          });
        }
      }
    }
  });

  afterAll(() => {
    try {
      getDatabaseClient()?.close();
    } catch {}
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(TEST_DB_PATH + suffix)) fs.unlinkSync(TEST_DB_PATH + suffix);
      } catch {}
    }
  });

  it('uses built-in global defaults (12% PF, 0.75% ESI, 0% employer) and reflects edited global defaults', async () => {
    const engine = new PayrollProcessingEngine(getDatabaseClient());
    invalidateEarningsLedgerCache();

    // Built-in default: 12% PF, 0.75% ESI, 0% employer
    const builtInPreview = await engine.previewCompanyPayroll({ clientId: 'comp_global', period: '2026-10' });
    expect(builtInPreview.config?.emp_pf_percent).toBe(12);
    expect(builtInPreview.config?.emp_esi_percent).toBe(0.75);
    expect(builtInPreview.config?.empr_pf_percent).toBe(0);
    expect(builtInPreview.config?.empr_esi_percent).toBe(0);
    expect(builtInPreview.rows[0].empPf).toBe(Math.round(builtInPreview.rows[0].earnedBasicPlusDa * 0.12));
    expect(builtInPreview.rows[0].empEsi).toBe(Math.round(builtInPreview.rows[0].totalEarnings * 0.0075));
    expect(builtInPreview.rows[0].emprPf).toBe(0);
    expect(builtInPreview.rows[0].emprEsi).toBe(0);

    // Edit Global Defaults to 10% PF, 0.5% ESI effective 2026-10-01
    const res = await postStatutory(
      makeJsonReq('http://localhost/api/v1/payroll/statutory-config', {
        name: 'Revised Global Statutory Policy',
        effectiveFrom: '2026-10-01',
        pfEmployeePercent: 10,
        pfWageCeiling: 15000,
        esiEmployeePercent: 0.5,
        esiWageLimit: 21000,
        reason: 'Statutory rate revision for Oct 2026',
        autoClosePrevious: true,
      })
    );
    expect(res.status).toBe(201);

    const updatedPreview = await engine.previewCompanyPayroll({ clientId: 'comp_global', period: '2026-10' });
    expect(updatedPreview.config?.emp_pf_percent).toBe(10);
    expect(updatedPreview.config?.emp_esi_percent).toBe(0.5);
    expect(updatedPreview.rows[0].empPf).toBe(Math.round(updatedPreview.rows[0].earnedBasicPlusDa * 0.10));
    expect(updatedPreview.rows[0].empEsi).toBe(Math.round(updatedPreview.rows[0].totalEarnings * 0.005));
    expect(updatedPreview.rows[0].emprPf).toBe(0);
    expect(updatedPreview.rows[0].emprEsi).toBe(0);
  });

  it('supports company-specific custom PF only, custom ESI only, and both custom rates while preserving global inheritance', async () => {
    // 1. Custom PF Only (8% PF; ESI inherits global 0.5%)
    const resPf = await postCompanyConfig(
      makeJsonReq('http://localhost/api/v1/payroll/config', {
        clientId: 'comp_pf_only',
        mode: 'custom_rates',
        useCustomPf: true,
        empPfPercent: 8,
        useCustomEsi: false,
        effectiveFrom: '2026-10-01',
        reason: 'Custom PF 8% for CC-PF',
        replaceOverlapping: true,
      })
    );
    expect(resPf.status).toBe(200);

    // 2. Custom ESI Only (1.25% ESI; PF inherits global 10%)
    const resEsi = await postCompanyConfig(
      makeJsonReq('http://localhost/api/v1/payroll/config', {
        clientId: 'comp_esi_only',
        mode: 'custom_rates',
        useCustomPf: false,
        useCustomEsi: true,
        empEsiPercent: 1.25,
        effectiveFrom: '2026-10-01',
        reason: 'Custom ESI 1.25% for CC-ESI',
        replaceOverlapping: true,
      })
    );
    expect(resEsi.status).toBe(200);

    // 3. Both Custom Rates (9% PF, 1.0% ESI) effective 2026-11-01 ONLY (to verify effective-date fallback!)
    const resBoth = await postCompanyConfig(
      makeJsonReq('http://localhost/api/v1/payroll/config', {
        clientId: 'comp_both',
        mode: 'custom_rates',
        useCustomPf: true,
        empPfPercent: 9,
        useCustomEsi: true,
        empEsiPercent: 1.0,
        effectiveFrom: '2026-11-01',
        reason: 'Custom PF+ESI starting Nov 2026',
        replaceOverlapping: true,
      })
    );
    expect(resBoth.status).toBe(200);

    const engine = new PayrollProcessingEngine(getDatabaseClient());
    invalidateEarningsLedgerCache();

    // Custom PF Only in 2026-10: PF = 8%, ESI = global 0.5%
    const pfPreview = await engine.previewCompanyPayroll({ clientId: 'comp_pf_only', period: '2026-10' });
    expect(pfPreview.config?.emp_pf_percent).toBe(8);
    expect(pfPreview.config?.emp_esi_percent).toBe(0.5);
    expect(pfPreview.rows[0].empPf).toBe(Math.round(pfPreview.rows[0].earnedBasicPlusDa * 0.08));
    expect(pfPreview.rows[0].empEsi).toBe(Math.round(pfPreview.rows[0].totalEarnings * 0.005));
    expect(pfPreview.rows[0].emprPf).toBe(0);
    expect(pfPreview.rows[0].emprEsi).toBe(0);

    // Custom ESI Only in 2026-10: PF = global 10%, ESI = 1.25%
    const esiPreview = await engine.previewCompanyPayroll({ clientId: 'comp_esi_only', period: '2026-10' });
    expect(esiPreview.config?.emp_pf_percent).toBe(10);
    expect(esiPreview.config?.emp_esi_percent).toBe(1.25);
    expect(esiPreview.rows[0].empPf).toBe(Math.round(esiPreview.rows[0].earnedBasicPlusDa * 0.10));
    expect(esiPreview.rows[0].empEsi).toBe(Math.round(esiPreview.rows[0].totalEarnings * 0.0125));

    // Effective-date check for comp_both:
    // 2026-10 falls back to Global Default (10% PF, 0.5% ESI)
    const bothOct = await engine.previewCompanyPayroll({ clientId: 'comp_both', period: '2026-10' });
    expect(bothOct.config?.emp_pf_percent).toBe(10);
    expect(bothOct.config?.emp_esi_percent).toBe(0.5);

    // 2026-11 uses Custom Both (9% PF, 1.0% ESI)
    const bothNov = await engine.previewCompanyPayroll({ clientId: 'comp_both', period: '2026-11' });
    expect(bothNov.config?.emp_pf_percent).toBe(9);
    expect(bothNov.config?.emp_esi_percent).toBe(1.0);
    expect(bothNov.rows[0].empPf).toBe(Math.round(bothNov.rows[0].earnedBasicPlusDa * 0.09));
    expect(bothNov.rows[0].empEsi).toBe(Math.round(bothNov.rows[0].totalEarnings * 0.01));

    // Revert comp_pf_only back to Global Default
    const revertRes = await postCompanyConfig(
      makeJsonReq('http://localhost/api/v1/payroll/config', {
        clientId: 'comp_pf_only',
        mode: 'global_default',
        reason: 'Revert to global default',
      })
    );
    expect(revertRes.status).toBe(200);

    const summaryRes = await getCompanyConfig(
      new NextRequest('http://localhost/api/v1/payroll/config?summary=true&period=2026-11', {
        headers: { cookie: '__session=test-token' },
      })
    );
    const summaryJson = await summaryRes.json();
    const revertedItem = summaryJson.items.find((i: any) => i.clientId === 'comp_pf_only');
    expect(revertedItem.mode).toBe('global_default');
    expect(revertedItem.resolvedPfPercent).toBe(10);
    expect(revertedItem.resolvedEsiPercent).toBe(0.5);
  });
});
