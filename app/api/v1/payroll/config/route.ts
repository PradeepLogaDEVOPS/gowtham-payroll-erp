import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient, queryAll, queryOne, batch } from '@/lib/db/sqlite';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  resolveAuthorizedClientIds,
  handleApiError,
} from '@/lib/auth/serverAuth';
import {
  evaluateCompanyConfigCompleteness,
  getEffectiveCentralStatutoryConfig,
  buildEffectivePayrollConfigSnapshot,
  type CompanyPayrollConfigRow,
} from '@/lib/payroll/statutoryConfigService';
import { sortClientsByCode } from '@/lib/utils/clientSorting';

function getPeriodBounds(period: string): { periodStart: string; periodEnd: string } {
  const periodStart = `${period}-01`;
  const [yr, mo] = period.split('-').map(Number);
  const lastDay = yr && mo ? new Date(Date.UTC(yr, mo, 0)).getUTCDate() : 28;
  return { periodStart, periodEnd: `${period}-${String(lastDay).padStart(2, '0')}` };
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('clientId') || '';
    const period = searchParams.get('period') || new Date().toISOString().slice(0, 7);
    const summaryAll = searchParams.get('summary') === 'true';

    const db = getDatabaseClient();

    if (summaryAll) {
      const authorizedIds = resolveAuthorizedClientIds(user);
      const [clients, allConfigs, centralConfig] = await Promise.all([
        queryAll<{ id: string; code: string; name: string; status: string }>(
          { sql: `SELECT id, code, name, status FROM client_companies WHERE status = 'active' ORDER BY code ASC`, args: [] },
          db
        ),
        queryAll<CompanyPayrollConfigRow>(
          {
            sql: `SELECT * FROM payroll_company_configs WHERE is_active = 1 ORDER BY effective_from DESC`,
            args: [],
          },
          db
        ),
        getEffectiveCentralStatutoryConfig(db, period),
      ]);

      const scopedClients = sortClientsByCode(
        authorizedIds !== null ? clients.filter((c) => authorizedIds.includes(c.id)) : clients
      );

      const { periodStart, periodEnd } = getPeriodBounds(period);
      const effectiveByClient = new Map<string, CompanyPayrollConfigRow>();
      const historyByClient = new Map<string, CompanyPayrollConfigRow[]>();
      for (const cfg of allConfigs) {
        const list = historyByClient.get(cfg.client_id) || [];
        list.push(cfg);
        historyByClient.set(cfg.client_id, list);

        if (
          !effectiveByClient.has(cfg.client_id) &&
          cfg.effective_from <= periodEnd &&
          (!cfg.effective_to || cfg.effective_to >= periodStart)
        ) {
          effectiveByClient.set(cfg.client_id, cfg);
        }
      }

      const items = scopedClients.map((c) => {
        const cfg = effectiveByClient.get(c.id) || null;
        const snapshot = buildEffectivePayrollConfigSnapshot({
          period,
          clientId: c.id,
          clientName: c.name,
          central: centralConfig,
          company: cfg,
        });
        const hasCustomPf = cfg !== null && Number(cfg.emp_pf_percent) >= 0;
        const hasCustomEsi = cfg !== null && Number(cfg.emp_esi_percent) >= 0;
        return {
          clientId: c.id,
          clientCode: c.code,
          clientName: c.name,
          config: cfg,
          history: historyByClient.get(c.id) || [],
          mode: hasCustomPf || hasCustomEsi ? 'custom_rates' : 'global_default',
          hasCustomPf,
          hasCustomEsi,
          resolvedPfPercent: snapshot.merged?.emp_pf_percent ?? 12,
          resolvedEsiPercent: snapshot.merged?.emp_esi_percent ?? 0.75,
          completeness: evaluateCompanyConfigCompleteness(cfg),
        };
      });

      return NextResponse.json({ ok: true, period, centralConfig, items });
    }

    if (!clientId) {
      return NextResponse.json({ ok: false, error: 'clientId is required' }, { status: 400 });
    }

    requireClientAccess(user, clientId);
    const [configs, centralConfig] = await Promise.all([
      queryAll<CompanyPayrollConfigRow>(
        {
          sql: `SELECT * FROM payroll_company_configs
                WHERE client_id = ? AND is_active = 1
                ORDER BY effective_from DESC`,
          args: [clientId],
        },
        db
      ),
      getEffectiveCentralStatutoryConfig(db, period),
    ]);

    const { periodStart, periodEnd } = getPeriodBounds(period);
    const activeForPeriod =
      configs.find(
        (cfg) =>
          cfg.effective_from <= periodEnd &&
          (!cfg.effective_to || cfg.effective_to >= periodStart)
      ) || null;
    const snapshot = buildEffectivePayrollConfigSnapshot({
      period,
      clientId,
      central: centralConfig,
      company: activeForPeriod,
    });
    const completeness = evaluateCompanyConfigCompleteness(activeForPeriod || configs[0] || null);

    return NextResponse.json({
      ok: true,
      period,
      centralConfig,
      configs,
      effectiveCompanyConfig: activeForPeriod,
      resolved: snapshot.merged,
      source: snapshot.source,
      completeness,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const body = await request.json();
    const mode = body.mode as 'global_default' | 'custom_rates' | undefined;
    const {
      clientId,
      effectiveFrom = new Date().toISOString().slice(0, 10),
      effectiveTo = null,
      useCustomPf = false,
      empPfPercent = 12,
      useCustomEsi = false,
      empEsiPercent = 0.75,
      empPfBase = 'earned_basic_da',
      empEsiGrossLimit = 21000,
      ptSlabs = [],
      canteenSlabs = [],
      emprPfPercent = 0,
      emprPfCap = 15000,
      emprEsiPercent = 0,
      emprEsiGrossLimit = 21000,
      serviceChargeSlabs = [],
      emprUniformMinDays = 0,
      emprUniformAmount = 0,
      roundingMethod = 'nearest',
      overwrite = false,
      replaceOverlapping = false,
      reason = '',
    } = body;

    if (!clientId) {
      return NextResponse.json({ ok: false, error: 'clientId is required' }, { status: 400 });
    }
    requireClientAccess(user, clientId);
    const db = getDatabaseClient();
    const now = new Date().toISOString();

    if (mode === 'global_default') {
      if (!String(reason || '').trim()) {
        return NextResponse.json(
          { ok: false, error: 'Audit reason is required when switching a company to Global Default.' },
          { status: 400 }
        );
      }
      const prevRows = await queryAll<CompanyPayrollConfigRow>(
        { sql: `SELECT * FROM payroll_company_configs WHERE client_id = ? AND is_active = 1`, args: [clientId] },
        db
      );
      const auditId = `audit_pcc_default_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await batch(
        [
          {
            sql: `UPDATE payroll_company_configs SET is_active = 0, updated_at = ? WHERE client_id = ? AND is_active = 1`,
            args: [now, clientId],
          },
          {
            sql: `INSERT INTO audit_logs (
                    id, user_id, user_email, action, module, record_id, client_id,
                    previous_value_json, new_value_json, reason, timestamp
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              auditId,
              user.id,
              user.email || user.id,
              'USE_GLOBAL_STATUTORY_DEFAULT',
              'payroll_company_config',
              `pcc_${clientId}_default`,
              clientId,
              prevRows.length ? JSON.stringify(prevRows) : null,
              JSON.stringify({ mode: 'global_default' }),
              String(reason).trim(),
              now,
            ],
          },
        ],
        db
      );
      return NextResponse.json({ ok: true, mode: 'global_default' });
    }

    if (mode === 'custom_rates') {
      if (!String(reason || '').trim()) {
        return NextResponse.json(
          { ok: false, error: 'Audit reason is required when saving custom company statutory rates.' },
          { status: 400 }
        );
      }
      if (!useCustomPf && !useCustomEsi) {
        return NextResponse.json(
          { ok: false, error: 'Select at least one custom rate (Employee PF % or Employee ESI %), or choose Use Global Default.' },
          { status: 400 }
        );
      }
      if (useCustomPf && (Number.isNaN(Number(empPfPercent)) || Number(empPfPercent) < 0 || Number(empPfPercent) > 100)) {
        return NextResponse.json({ ok: false, error: 'Employee PF % must be between 0 and 100.' }, { status: 400 });
      }
      if (useCustomEsi && (Number.isNaN(Number(empEsiPercent)) || Number(empEsiPercent) < 0 || Number(empEsiPercent) > 100)) {
        return NextResponse.json({ ok: false, error: 'Employee ESI % must be between 0 and 100.' }, { status: 400 });
      }
    } else {
      if (!Array.isArray(ptSlabs) || !Array.isArray(canteenSlabs) || !Array.isArray(serviceChargeSlabs)) {
        return NextResponse.json(
          { ok: false, error: 'ptSlabs, canteenSlabs, and serviceChargeSlabs arrays are required.' },
          { status: 400 }
        );
      }
      if (
        emprUniformMinDays === undefined ||
        emprUniformMinDays === null ||
        Number(emprUniformMinDays) < 0 ||
        emprUniformAmount === undefined ||
        emprUniformAmount === null ||
        Number(emprUniformAmount) < 0
      ) {
        return NextResponse.json(
          { ok: false, error: 'Valid non-negative emprUniformMinDays and emprUniformAmount are required.' },
          { status: 400 }
        );
      }
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(effectiveFrom))) {
      return NextResponse.json({ ok: false, error: 'effectiveFrom must be YYYY-MM-DD' }, { status: 400 });
    }
    if (effectiveTo && !/^\d{4}-\d{2}-\d{2}$/.test(String(effectiveTo))) {
      return NextResponse.json({ ok: false, error: 'effectiveTo must be YYYY-MM-DD' }, { status: 400 });
    }
    if (effectiveTo && String(effectiveTo) < String(effectiveFrom)) {
      return NextResponse.json({ ok: false, error: 'effectiveTo cannot be earlier than effectiveFrom' }, { status: 400 });
    }

    const storedEmpPfPercent = mode === 'custom_rates' ? (useCustomPf ? Number(empPfPercent) : -1) : Number(empPfPercent);
    const storedEmpEsiPercent = mode === 'custom_rates' ? (useCustomEsi ? Number(empEsiPercent) : -1) : Number(empEsiPercent);
    const storedEmprPfPercent = mode === 'custom_rates' ? 0 : Number(emprPfPercent);
    const storedEmprEsiPercent = mode === 'custom_rates' ? 0 : Number(emprEsiPercent);

    const id = `pcc_${clientId}_${effectiveFrom}`;
    const effectiveToCheck = effectiveTo || '9999-12-31';
    const preStmts: any[] = [];

    if (!overwrite) {
      const overlap = await queryOne<{ id: string; effective_from: string }>(
        {
          sql: `SELECT id, effective_from FROM payroll_company_configs
                WHERE client_id = ? AND is_active = 1 AND id != ?
                  AND effective_from <= ?
                  AND COALESCE(effective_to, '9999-12-31') >= ?
                LIMIT 1`,
          args: [clientId, id, effectiveToCheck, effectiveFrom],
        },
        db
      );
      if (overlap) {
        if (replaceOverlapping) {
          preStmts.push({
            sql: `UPDATE payroll_company_configs SET is_active = 0, updated_at = ? WHERE client_id = ? AND is_active = 1 AND id != ? AND effective_from <= ? AND COALESCE(effective_to, '9999-12-31') >= ?`,
            args: [now, clientId, id, effectiveToCheck, effectiveFrom],
          });
        } else {
          return NextResponse.json(
            {
              ok: false,
              error: `Overlapping active company payroll config exists (effective from ${overlap.effective_from}).`,
            },
            { status: 409 }
          );
        }
      }
    }

    const prev = await queryOne<CompanyPayrollConfigRow>(
      { sql: `SELECT * FROM payroll_company_configs WHERE id = ?`, args: [id] },
      db
    );

    const auditId = `audit_pcc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    await batch(
      [
        ...preStmts,
        {
          sql: `INSERT OR REPLACE INTO payroll_company_configs (
                  id, client_id, effective_from, effective_to, is_active,
                  emp_pf_percent, emp_pf_base, emp_esi_percent, emp_esi_gross_limit_paise, emp_esi_base,
                  pt_slabs_json, canteen_slabs_json,
                  empr_pf_percent, empr_pf_cap_paise, empr_esi_percent, empr_esi_gross_limit_paise,
                  service_charge_slabs_json, empr_uniform_min_days, empr_uniform_amount_paise,
                  rounding_method, created_by, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, 'total_earnings', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            id,
            clientId,
            effectiveFrom,
            effectiveTo,
            storedEmpPfPercent,
            empPfBase,
            storedEmpEsiPercent,
            Math.round(Number(empEsiGrossLimit) * 100),
            JSON.stringify(ptSlabs),
            JSON.stringify(canteenSlabs),
            storedEmprPfPercent,
            Math.round(Number(emprPfCap) * 100),
            storedEmprEsiPercent,
            Math.round(Number(emprEsiGrossLimit) * 100),
            JSON.stringify(serviceChargeSlabs),
            Number(emprUniformMinDays),
            Math.round(Number(emprUniformAmount) * 100),
            String(roundingMethod || 'nearest'),
            user.email || user.id,
            prev?.created_at || now,
            now,
          ],
        },
        {
          sql: `INSERT INTO audit_logs (
                  id, user_id, user_email, action, module, record_id, client_id,
                  previous_value_json, new_value_json, reason, timestamp
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            auditId,
            user.id,
            user.email || user.id,
            prev ? 'UPDATE_COMPANY_PAYROLL_CONFIG' : 'CREATE_COMPANY_PAYROLL_CONFIG',
            'payroll_company_config',
            id,
            clientId,
            prev ? JSON.stringify(prev) : null,
            JSON.stringify({
              effectiveFrom,
              effectiveTo,
              ptSlabs,
              canteenSlabs,
              serviceChargeSlabs,
              emprUniformMinDays,
              emprUniformAmount,
              roundingMethod,
            }),
            String(reason || 'Company payroll configuration saved'),
            now,
          ],
        },
      ],
      db
    );

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
