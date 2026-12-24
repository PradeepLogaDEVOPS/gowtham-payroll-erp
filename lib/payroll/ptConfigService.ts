import type { Client, InStatement } from '@libsql/client';
import { queryAll, queryOne, batch } from '@/lib/db/sqlite';

export interface PtSlabPaise {
  minPaise: number;
  maxPaise: number | null;
  amountPaise: number;
  label?: string;
}

export interface PayrollPtConfigRow {
  id: string;
  client_scope: 'all' | 'company';
  client_id: string | null;
  version: number;
  name: string;
  slabs_json: string;
  effective_from: string;
  effective_to: string | null;
  status: 'draft' | 'active' | 'inactive';
  is_active: number;
  reason: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ResolvedPtPolicy {
  source: 'company' | 'global' | 'none';
  config: PayrollPtConfigRow | null;
  slabs: PtSlabPaise[];
}

export const DEFAULT_REFERENCE_PT_SLABS: PtSlabPaise[] = [
  { minPaise: 0, maxPaise: 1500099, amountPaise: 0, label: 'Below ₹15,001' },
  { minPaise: 1500100, maxPaise: 2000100, amountPaise: 15000, label: '₹15,001 – ₹20,001' },
  { minPaise: 2000101, maxPaise: null, amountPaise: 20000, label: 'Above ₹20,001' },
];

export async function ptConfigTableExists(db?: Client): Promise<boolean> {
  try {
    const row = await queryOne<{ name: string }>(
      { sql: `SELECT name FROM sqlite_master WHERE type='table' AND name='payroll_pt_configs'`, args: [] },
      db
    );
    return Boolean(row?.name);
  } catch {
    return false;
  }
}

export function getPeriodBounds(period: string): { periodStart: string; periodEnd: string } {
  const periodStart = `${period}-01`;
  const [yr, mo] = period.split('-').map(Number);
  const lastDay = yr && mo ? new Date(Date.UTC(yr, mo, 0)).getUTCDate() : 28;
  return { periodStart, periodEnd: `${period}-${String(lastDay).padStart(2, '0')}` };
}

function minusOneDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Validates PT slabs in paise:
 * - Non-empty array
 * - Non-negative integer paise
 * - minPaise <= maxPaise
 * - Strictly non-overlapping and contiguous (next.minPaise === prev.maxPaise + 1)
 */
export function validatePtSlabs(slabs: PtSlabPaise[]): PtSlabPaise[] {
  if (!Array.isArray(slabs) || slabs.length === 0) {
    throw new Error('At least one Professional Tax slab is required.');
  }

  const normalized = slabs.map((s, idx) => {
    const minPaise = Math.round(Number(s.minPaise));
    const maxPaise = s.maxPaise === null || s.maxPaise === undefined ? null : Math.round(Number(s.maxPaise));
    const amountPaise = Math.round(Number(s.amountPaise));

    if (!Number.isFinite(minPaise) || minPaise < 0) {
      throw new Error(`Slab ${idx + 1}: minimum salary must be 0 or greater.`);
    }
    if (maxPaise !== null && (!Number.isFinite(maxPaise) || maxPaise < minPaise)) {
      throw new Error(`Slab ${idx + 1}: maximum salary must be greater than or equal to minimum salary.`);
    }
    if (!Number.isFinite(amountPaise) || amountPaise < 0) {
      throw new Error(`Slab ${idx + 1}: PT amount cannot be negative.`);
    }

    return {
      minPaise,
      maxPaise,
      amountPaise,
      label: s.label ? String(s.label).trim() : undefined,
    };
  });

  normalized.sort((a, b) => a.minPaise - b.minPaise);

  for (let i = 0; i < normalized.length; i++) {
    const curr = normalized[i];
    if (i < normalized.length - 1) {
      if (curr.maxPaise === null) {
        throw new Error(`Slab ${i + 1} has no upper limit, so no subsequent slabs can follow it.`);
      }
      const next = normalized[i + 1];
      if (next.minPaise <= curr.maxPaise) {
        throw new Error(
          `Overlapping PT slabs detected between ₹${(curr.minPaise / 100).toFixed(2)}–₹${(curr.maxPaise / 100).toFixed(2)} and ₹${(next.minPaise / 100).toFixed(2)}.`
        );
      }
      if (next.minPaise !== curr.maxPaise + 1) {
        throw new Error(
          `Gap detected between PT slabs: ₹${(curr.maxPaise / 100).toFixed(2)} and ₹${(next.minPaise / 100).toFixed(2)} must be contiguous.`
        );
      }
    }
  }

  return normalized;
}

export function parsePtSlabsJson(raw: string | null | undefined): PtSlabPaise[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && typeof s.minPaise === 'number' && typeof s.amountPaise === 'number')
      .map((s) => ({
        minPaise: s.minPaise,
        maxPaise: s.maxPaise === null || s.maxPaise === undefined ? null : Number(s.maxPaise),
        amountPaise: s.amountPaise,
        label: s.label,
      }));
  } catch {
    return [];
  }
}

export function evaluatePtSlabPaise(totalEarningsInr: number, slabs: PtSlabPaise[]): number {
  if (!slabs || slabs.length === 0) return 0;
  const totalPaise = Math.round((Number(totalEarningsInr) || 0) * 100);
  for (const s of slabs) {
    const minOk = totalPaise >= s.minPaise;
    const maxOk = s.maxPaise === null || totalPaise <= s.maxPaise;
    if (minOk && maxOk) {
      return Math.round(s.amountPaise / 100);
    }
  }
  return 0;
}

export async function resolveEffectivePtConfig(
  db: Client | undefined,
  clientId: string,
  period: string
): Promise<ResolvedPtPolicy> {
  if (!(await ptConfigTableExists(db))) {
    return { source: 'none', config: null, slabs: [] };
  }

  const { periodStart, periodEnd } = getPeriodBounds(period);

  if (clientId && clientId !== 'all') {
    const companyRow = await queryOne<PayrollPtConfigRow>(
      {
        sql: `SELECT * FROM payroll_pt_configs
              WHERE client_scope = 'company'
                AND client_id = ?
                AND status = 'active'
                AND is_active = 1
                AND effective_from <= ?
                AND (effective_to IS NULL OR effective_to >= ?)
              ORDER BY effective_from DESC, version DESC
              LIMIT 1`,
        args: [clientId, periodEnd, periodStart],
      },
      db
    );
    if (companyRow) {
      return {
        source: 'company',
        config: companyRow,
        slabs: parsePtSlabsJson(companyRow.slabs_json),
      };
    }
  }

  const globalRow = await queryOne<PayrollPtConfigRow>(
    {
      sql: `SELECT * FROM payroll_pt_configs
            WHERE client_scope = 'all'
              AND client_id IS NULL
              AND status = 'active'
              AND is_active = 1
              AND effective_from <= ?
              AND (effective_to IS NULL OR effective_to >= ?)
            ORDER BY effective_from DESC, version DESC
            LIMIT 1`,
      args: [periodEnd, periodStart],
    },
    db
  );
  if (globalRow) {
    return {
      source: 'global',
      config: globalRow,
      slabs: parsePtSlabsJson(globalRow.slabs_json),
    };
  }

  return { source: 'none', config: null, slabs: [] };
}

export async function listPtConfigs(
  db: Client | undefined,
  clientScope?: 'all' | 'company',
  clientId?: string | null
): Promise<PayrollPtConfigRow[]> {
  if (!(await ptConfigTableExists(db))) return [];

  if (clientScope === 'all') {
    return queryAll<PayrollPtConfigRow>(
      {
        sql: `SELECT * FROM payroll_pt_configs
              WHERE client_scope = 'all' AND client_id IS NULL
              ORDER BY version DESC, created_at DESC`,
        args: [],
      },
      db
    );
  }

  if (clientScope === 'company' && clientId) {
    return queryAll<PayrollPtConfigRow>(
      {
        sql: `SELECT * FROM payroll_pt_configs
              WHERE client_scope = 'company' AND client_id = ?
              ORDER BY version DESC, created_at DESC`,
        args: [clientId],
      },
      db
    );
  }

  return queryAll<PayrollPtConfigRow>(
    {
      sql: `SELECT * FROM payroll_pt_configs ORDER BY client_scope ASC, version DESC, created_at DESC`,
      args: [],
    },
    db
  );
}

export interface CreatePtConfigInput {
  clientScope: 'all' | 'company';
  clientId?: string | null;
  name: string;
  slabs: PtSlabPaise[];
  effectiveFrom: string;
  effectiveTo?: string | null;
  status: 'draft' | 'active';
  reason: string;
  autoClosePrevious?: boolean;
}

export async function createPtConfig(
  db: Client | undefined,
  input: CreatePtConfigInput,
  actor: { id: string; email: string }
): Promise<PayrollPtConfigRow> {
  if (!(await ptConfigTableExists(db))) {
    throw new Error('Professional Tax configuration table is not initialized yet (Migration 026 pending).');
  }

  const scope = input.clientScope === 'company' ? 'company' : 'all';
  const targetClientId = scope === 'company' ? String(input.clientId || '').trim() : null;
  if (scope === 'company' && !targetClientId) {
    throw new Error('Company ID is required for company-specific PT configuration.');
  }

  const name = String(input.name || '').trim() || (scope === 'all' ? 'Global PT Policy' : 'Company PT Policy');
  const effectiveFrom = String(input.effectiveFrom || '').trim();
  const effectiveTo = input.effectiveTo ? String(input.effectiveTo).trim() : null;
  const reason = String(input.reason || '').trim();

  if (!effectiveFrom || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
    throw new Error('Effective From must be a valid YYYY-MM-DD date.');
  }
  if (effectiveTo && !/^\d{4}-\d{2}-\d{2}$/.test(effectiveTo)) {
    throw new Error('Effective To must be a valid YYYY-MM-DD date.');
  }
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw new Error('Effective To cannot be earlier than Effective From.');
  }
  if (!reason) {
    throw new Error('Audit reason is required.');
  }

  const validatedSlabs = validatePtSlabs(input.slabs);
  const slabsJson = JSON.stringify(validatedSlabs);
  const status: 'draft' | 'active' = input.status === 'draft' ? 'draft' : 'active';
  const isActive = status === 'active' ? 1 : 0;
  const now = new Date().toISOString();

  const statements: InStatement[] = [];

  if (status === 'active') {
    const newEnd = effectiveTo || '9999-12-31';
    const existingActive = await queryAll<PayrollPtConfigRow>(
      {
        sql:
          scope === 'all'
            ? `SELECT * FROM payroll_pt_configs
               WHERE client_scope = 'all' AND client_id IS NULL
                 AND status = 'active' AND is_active = 1
                 AND effective_from <= ?
                 AND (effective_to IS NULL OR effective_to >= ?)`
            : `SELECT * FROM payroll_pt_configs
               WHERE client_scope = 'company' AND client_id = ?
                 AND status = 'active' AND is_active = 1
                 AND effective_from <= ?
                 AND (effective_to IS NULL OR effective_to >= ?)`,
        args: scope === 'all' ? [newEnd, effectiveFrom] : [targetClientId, newEnd, effectiveFrom],
      },
      db
    );

    if (existingActive.length > 0) {
      if (!input.autoClosePrevious) {
        throw new Error(
          `Overlapping active PT policy (${existingActive[0].name}, v${existingActive[0].version}) already exists for this scope and effective date range.`
        );
      }

      for (const prev of existingActive) {
        if (prev.effective_from < effectiveFrom) {
          const closedEnd = minusOneDay(effectiveFrom);
          statements.push({
            sql: `UPDATE payroll_pt_configs
                  SET effective_to = ?, updated_by = ?, updated_at = ?
                  WHERE id = ?`,
            args: [closedEnd, actor.email, now, prev.id],
          });
        } else {
          statements.push({
            sql: `UPDATE payroll_pt_configs
                  SET status = 'inactive', is_active = 0, updated_by = ?, updated_at = ?
                  WHERE id = ?`,
            args: [actor.email, now, prev.id],
          });
        }
      }
    }
  }

  const verRow = await queryOne<{ max_v: number }>(
    {
      sql:
        scope === 'all'
          ? `SELECT COALESCE(MAX(version), 0) as max_v FROM payroll_pt_configs WHERE client_scope = 'all' AND client_id IS NULL`
          : `SELECT COALESCE(MAX(version), 0) as max_v FROM payroll_pt_configs WHERE client_scope = 'company' AND client_id = ?`,
      args: scope === 'all' ? [] : [targetClientId],
    },
    db
  );
  const nextVersion = (verRow?.max_v || 0) + 1;
  const newId = `ptcfg_${scope}_${targetClientId || 'global'}_v${nextVersion}_${Date.now()}`;

  statements.push({
    sql: `INSERT INTO payroll_pt_configs (
      id, client_scope, client_id, version, name, slabs_json,
      effective_from, effective_to, status, is_active, reason,
      created_by, updated_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      newId,
      scope,
      targetClientId,
      nextVersion,
      name,
      slabsJson,
      effectiveFrom,
      effectiveTo,
      status,
      isActive,
      reason,
      actor.email,
      actor.email,
      now,
      now,
    ],
  });

  statements.push({
    sql: `INSERT INTO audit_logs (
      id, user_id, user_email, action, module, record_id, client_id,
      previous_value_json, new_value_json, reason, timestamp
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      `audit_pt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      actor.id,
      actor.email,
      status === 'draft' ? 'SAVE_PT_CONFIG_DRAFT' : 'ACTIVATE_PT_CONFIG',
      'payroll_pt_config',
      newId,
      targetClientId,
      null,
      JSON.stringify({
        id: newId,
        client_scope: scope,
        client_id: targetClientId,
        version: nextVersion,
        status,
        effective_from: effectiveFrom,
        effective_to: effectiveTo,
        slabs: validatedSlabs,
      }),
      reason,
      now,
    ],
  });

  await batch(statements, db);

  const created = await queryOne<PayrollPtConfigRow>(
    { sql: `SELECT * FROM payroll_pt_configs WHERE id = ?`, args: [newId] },
    db
  );
  return created!;
}

export async function updatePtConfigStatus(
  db: Client | undefined,
  id: string,
  action: 'activate' | 'deactivate',
  reason: string,
  actor: { id: string; email: string },
  autoClosePrevious = false
): Promise<PayrollPtConfigRow> {
  if (!(await ptConfigTableExists(db))) {
    throw new Error('Professional Tax configuration table is not initialized yet.');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    throw new Error('Audit reason is required.');
  }

  const target = await queryOne<PayrollPtConfigRow>(
    { sql: `SELECT * FROM payroll_pt_configs WHERE id = ?`, args: [id] },
    db
  );
  if (!target) {
    throw new Error('PT configuration not found.');
  }

  const now = new Date().toISOString();
  const statements: InStatement[] = [];

  if (action === 'activate') {
    const newEnd = target.effective_to || '9999-12-31';
    const existingActive = await queryAll<PayrollPtConfigRow>(
      {
        sql:
          target.client_scope === 'all'
            ? `SELECT * FROM payroll_pt_configs
               WHERE id != ? AND client_scope = 'all' AND client_id IS NULL
                 AND status = 'active' AND is_active = 1
                 AND effective_from <= ?
                 AND (effective_to IS NULL OR effective_to >= ?)`
            : `SELECT * FROM payroll_pt_configs
               WHERE id != ? AND client_scope = 'company' AND client_id = ?
                 AND status = 'active' AND is_active = 1
                 AND effective_from <= ?
                 AND (effective_to IS NULL OR effective_to >= ?)`,
        args:
          target.client_scope === 'all'
            ? [target.id, newEnd, target.effective_from]
            : [target.id, target.client_id, newEnd, target.effective_from],
      },
      db
    );

    if (existingActive.length > 0) {
      if (!autoClosePrevious) {
        throw new Error(
          `Overlapping active PT policy (${existingActive[0].name}, v${existingActive[0].version}) already exists for this scope and effective date range.`
        );
      }
      for (const prev of existingActive) {
        if (prev.effective_from < target.effective_from) {
          statements.push({
            sql: `UPDATE payroll_pt_configs SET effective_to = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
            args: [minusOneDay(target.effective_from), actor.email, now, prev.id],
          });
        } else {
          statements.push({
            sql: `UPDATE payroll_pt_configs SET status = 'inactive', is_active = 0, updated_by = ?, updated_at = ? WHERE id = ?`,
            args: [actor.email, now, prev.id],
          });
        }
      }
    }

    statements.push({
      sql: `UPDATE payroll_pt_configs SET status = 'active', is_active = 1, reason = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
      args: [cleanReason, actor.email, now, target.id],
    });
  } else {
    statements.push({
      sql: `UPDATE payroll_pt_configs SET status = 'inactive', is_active = 0, reason = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
      args: [cleanReason, actor.email, now, target.id],
    });
  }

  statements.push({
    sql: `INSERT INTO audit_logs (
      id, user_id, user_email, action, module, record_id, client_id,
      previous_value_json, new_value_json, reason, timestamp
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      `audit_pt_status_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      actor.id,
      actor.email,
      action === 'activate' ? 'ACTIVATE_PT_CONFIG' : 'DEACTIVATE_PT_CONFIG',
      'payroll_pt_config',
      target.id,
      target.client_id,
      JSON.stringify({ status: target.status, is_active: target.is_active }),
      JSON.stringify({ status: action === 'activate' ? 'active' : 'inactive', is_active: action === 'activate' ? 1 : 0 }),
      cleanReason,
      now,
    ],
  });

  await batch(statements, db);

  const updated = await queryOne<PayrollPtConfigRow>(
    { sql: `SELECT * FROM payroll_pt_configs WHERE id = ?`, args: [target.id] },
    db
  );
  return updated!;
}
