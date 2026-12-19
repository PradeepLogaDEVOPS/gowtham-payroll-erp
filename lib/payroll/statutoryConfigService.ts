import type { Client, InStatement } from '@libsql/client';
import { queryAll, queryOne, batch } from '@/lib/db/sqlite';

export interface CentralStatutoryConfig {
  id: string;
  name: string;
  version: number;
  effective_from: string;
  effective_to: string | null;
  is_active: number;
  status: 'draft' | 'active' | 'archived';
  pf_wage_ceiling_paise: number;
  pf_employee_percent: number;
  emp_pf_base: string;
  pf_employer_percent: number;
  empr_epf_percent: number;
  empr_eps_percent: number;
  empr_eps_cap_paise: number;
  empr_edli_percent: number;
  empr_admin_percent: number;
  esi_wage_limit_paise: number;
  esi_employee_percent: number;
  esi_employer_percent: number;
  emp_esi_base: string;
  reason: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyPayrollConfigRow {
  id: string;
  client_id: string;
  effective_from: string;
  effective_to: string | null;
  is_active: number;
  emp_pf_percent: number;
  emp_pf_base: string;
  emp_esi_percent: number;
  emp_esi_gross_limit_paise: number;
  emp_esi_base: string;
  pt_slabs_json: string;
  canteen_slabs_json: string;
  empr_pf_percent: number;
  empr_pf_cap_paise: number;
  empr_esi_percent: number;
  empr_esi_gross_limit_paise: number;
  service_charge_slabs_json: string;
  empr_uniform_min_days: number;
  empr_uniform_amount_paise: number;
  rounding_method: string;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CompanyConfigCompleteness {
  isComplete: boolean;
  missingFields: string[];
  hasPtSlabs: boolean;
  hasCanteenSlabs: boolean;
  hasServiceChargeSlabs: boolean;
  hasUniformRules: boolean;
  hasRoundingMethod: boolean;
}

export interface EffectivePayrollConfigSnapshot {
  period: string;
  clientId: string;
  central: CentralStatutoryConfig | null;
  company: CompanyPayrollConfigRow | null;
  merged: CompanyPayrollConfigRow | null;
  completeness: CompanyConfigCompleteness;
  missingReasons: string[];
  source: 'central' | 'central+company' | 'company_legacy' | 'built_in' | 'incomplete';
}

function isValidJsonArray(raw: string | null | undefined): boolean {
  if (!raw || !raw.trim() || raw.trim() === 'PENDING') return false;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed);
  } catch {
    return false;
  }
}

export function evaluateCompanyConfigCompleteness(
  company: CompanyPayrollConfigRow | null
): CompanyConfigCompleteness {
  if (!company) {
    return {
      isComplete: false,
      missingFields: ['PT Slabs', 'Canteen Slabs', 'Service Charge Slabs', 'Uniform Rules'],
      hasPtSlabs: false,
      hasCanteenSlabs: false,
      hasServiceChargeSlabs: false,
      hasUniformRules: false,
      hasRoundingMethod: false,
    };
  }

  const hasPtSlabs = isValidJsonArray(company.pt_slabs_json);
  const hasCanteenSlabs = isValidJsonArray(company.canteen_slabs_json);
  const hasServiceChargeSlabs = isValidJsonArray(company.service_charge_slabs_json);
  const hasUniformRules =
    typeof company.empr_uniform_min_days === 'number' &&
    company.empr_uniform_min_days >= 0 &&
    typeof company.empr_uniform_amount_paise === 'number' &&
    company.empr_uniform_amount_paise >= 0;
  const hasRoundingMethod = Boolean(company.rounding_method && company.rounding_method.trim());

  const missingFields: string[] = [];
  if (!hasPtSlabs) missingFields.push('PT Slabs');
  if (!hasCanteenSlabs) missingFields.push('Canteen Slabs');
  if (!hasServiceChargeSlabs) missingFields.push('Service Charge Slabs');
  if (!hasUniformRules) missingFields.push('Uniform Rules');
  if (!hasRoundingMethod) missingFields.push('Rounding Method');

  return {
    isComplete: missingFields.length === 0,
    missingFields,
    hasPtSlabs,
    hasCanteenSlabs,
    hasServiceChargeSlabs,
    hasUniformRules,
    hasRoundingMethod,
  };
}

interface CentralConfigSchemaFlags {
  hasIsActive: boolean;
  hasVersion: boolean;
  hasExtendedCols: boolean;
}

async function getCentralConfigSchemaFlags(db: Client): Promise<CentralConfigSchemaFlags> {
  try {
    const cols = await queryAll<{ name: string }>(
      { sql: `PRAGMA table_info(payroll_configurations)`, args: [] },
      db
    );
    const names = new Set(cols.map((c) => c.name));
    return {
      hasIsActive: names.has('is_active'),
      hasVersion: names.has('version'),
      hasExtendedCols: names.has('is_active') && names.has('version') && names.has('emp_pf_base') && names.has('reason'),
    };
  } catch {
    return { hasIsActive: false, hasVersion: false, hasExtendedCols: false };
  }
}

export async function getEffectiveCentralStatutoryConfig(
  db: Client,
  period: string
): Promise<CentralStatutoryConfig | null> {
  const periodStart = `${period}-01`;
  // Use month-end so mid-month effective dates (e.g., 2026-09-17) are visible when evaluating 2026-09,
  // while still honoring effective_from <= monthEnd and (effective_to IS NULL OR effective_to >= periodStart).
  const [yr, mo] = period.split('-').map(Number);
  const lastDay = yr && mo ? new Date(Date.UTC(yr, mo, 0)).getUTCDate() : 28;
  const periodEnd = `${period}-${String(lastDay).padStart(2, '0')}`;

  const normalizeRow = (row: CentralStatutoryConfig | null): CentralStatutoryConfig | null => {
    if (!row) return null;
    return {
      ...row,
      version: row.version ?? 1,
      is_active: row.is_active ?? 1,
      emp_pf_base: row.emp_pf_base || 'earned_basic_da',
      emp_esi_base: row.emp_esi_base || 'total_earnings',
      empr_epf_percent: row.empr_epf_percent ?? 0,
      empr_eps_percent: row.empr_eps_percent ?? 0,
      empr_eps_cap_paise: row.empr_eps_cap_paise ?? 0,
      empr_edli_percent: row.empr_edli_percent ?? 0,
      empr_admin_percent: row.empr_admin_percent ?? 0,
      reason: row.reason ?? null,
      created_by: row.created_by ?? null,
      updated_by: row.updated_by ?? null,
    };
  };

  try {
    const row = await queryOne<CentralStatutoryConfig>(
      {
        sql: `SELECT * FROM payroll_configurations
              WHERE status = 'active' AND is_active = 1
                AND effective_from <= ?
                AND (effective_to IS NULL OR effective_to >= ?)
              ORDER BY effective_from DESC, version DESC
              LIMIT 1`,
        args: [periodEnd, periodStart],
      },
      db
    );
    return normalizeRow(row || null);
  } catch (err: any) {
    // Fallback for pre-Migration 020 schemas (missing is_active/version) or minimal unit test schemas
    if (String(err?.message || '').includes('no such column')) {
      try {
        const row = await queryOne<CentralStatutoryConfig>(
          {
            sql: `SELECT * FROM payroll_configurations
                  WHERE status = 'active'
                    AND effective_from <= ?
                    AND (effective_to IS NULL OR effective_to >= ?)
                  ORDER BY effective_from DESC, created_at DESC
                  LIMIT 1`,
            args: [periodEnd, periodStart],
          },
          db
        );
        return normalizeRow(row || null);
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function buildEffectivePayrollConfigSnapshot(options: {
  period: string;
  clientId: string;
  clientName?: string;
  central: CentralStatutoryConfig | null;
  company: CompanyPayrollConfigRow | null;
}): EffectivePayrollConfigSnapshot {
  const { period, clientId, clientName, central, company } = options;
  const completeness = evaluateCompanyConfigCompleteness(company);
  const label = clientName || clientId;
  const missingReasons: string[] = [];

  const hasCustomPf =
    company !== null &&
    company.emp_pf_percent !== null &&
    company.emp_pf_percent !== undefined &&
    Number(company.emp_pf_percent) >= 0;
  const hasCustomEsi =
    company !== null &&
    company.emp_esi_percent !== null &&
    company.emp_esi_percent !== undefined &&
    Number(company.emp_esi_percent) >= 0;

  if (central) {
    const invalidCentral =
      Number(central.pf_employee_percent) < 0 ||
      Number(central.pf_wage_ceiling_paise) < 0 ||
      Number(central.esi_employee_percent) < 0 ||
      Number(central.esi_wage_limit_paise) < 0 ||
      Number.isNaN(Number(central.pf_employee_percent)) ||
      Number.isNaN(Number(central.esi_employee_percent));

    if (invalidCentral) {
      missingReasons.push(
        `Invalid centralized statutory PF/ESI configuration for period ${period} (${label}).`
      );
      return Object.freeze({
        period,
        clientId,
        central: Object.freeze({ ...central }),
        company: company ? Object.freeze({ ...company }) : null,
        merged: null,
        completeness,
        missingReasons,
        source: 'incomplete',
      });
    }

    const resolvedPfPercent = hasCustomPf ? Number(company!.emp_pf_percent) : Number(central.pf_employee_percent ?? 12);
    const resolvedEsiPercent = hasCustomEsi ? Number(company!.emp_esi_percent) : Number(central.esi_employee_percent ?? 0.75);

    const merged: CompanyPayrollConfigRow = Object.freeze({
      id: company?.id || `central_${central.id}_${clientId}`,
      client_id: clientId,
      effective_from: (hasCustomPf || hasCustomEsi) && company ? company.effective_from : central.effective_from,
      effective_to: (hasCustomPf || hasCustomEsi) && company ? company.effective_to : central.effective_to,
      is_active: 1,
      emp_pf_percent: resolvedPfPercent,
      emp_pf_base: central.emp_pf_base || 'earned_basic_da',
      empr_pf_percent: 0,
      empr_pf_cap_paise: Number(central.pf_wage_ceiling_paise ?? 1500000),
      emp_esi_percent: resolvedEsiPercent,
      empr_esi_percent: 0,
      emp_esi_gross_limit_paise: Number(central.esi_wage_limit_paise ?? 2100000),
      empr_esi_gross_limit_paise: Number(central.esi_wage_limit_paise ?? 2100000),
      emp_esi_base: central.emp_esi_base || 'total_earnings',
      pt_slabs_json: company?.pt_slabs_json || '[]',
      canteen_slabs_json: company?.canteen_slabs_json || '[]',
      service_charge_slabs_json: company?.service_charge_slabs_json || '[]',
      empr_uniform_min_days: company?.empr_uniform_min_days ?? 0,
      empr_uniform_amount_paise: company?.empr_uniform_amount_paise ?? 0,
      rounding_method: company?.rounding_method || 'nearest',
    });

    return Object.freeze({
      period,
      clientId,
      central: Object.freeze({ ...central }),
      company: company ? Object.freeze({ ...company }) : null,
      merged,
      completeness,
      missingReasons,
      source: company && (completeness.isComplete || hasCustomPf || hasCustomEsi) ? 'central+company' : 'central',
    });
  }

  // Backward compatibility: isolated legacy test fixtures with only payroll_company_configs populated
  const isPartialStatutoryOverride =
    company !== null &&
    (Number(company.emp_pf_percent) < 0 || Number(company.emp_esi_percent) < 0);
  if (!central && company && completeness.isComplete && !isPartialStatutoryOverride) {
    return Object.freeze({
      period,
      clientId,
      central: null,
      company: Object.freeze({ ...company }),
      merged: Object.freeze({ ...company }),
      completeness,
      missingReasons,
      source: 'company_legacy',
    });
  }

  // Built-in automatic employee-only PF/ESI fallback (12% / 0.75%) with optional company-specific overrides
  const resolvedPfPercent = hasCustomPf ? Number(company!.emp_pf_percent) : 12;
  const resolvedEsiPercent = hasCustomEsi ? Number(company!.emp_esi_percent) : 0.75;

  const builtInMerged: CompanyPayrollConfigRow = Object.freeze({
    id: company?.id || `builtin_statutory_${clientId}`,
    client_id: clientId,
    effective_from: (hasCustomPf || hasCustomEsi) && company ? company.effective_from : '2000-01-01',
    effective_to: (hasCustomPf || hasCustomEsi) && company ? company.effective_to : null,
    is_active: 1,
    emp_pf_percent: resolvedPfPercent,
    emp_pf_base: 'earned_basic_da',
    empr_pf_percent: 0,
    empr_pf_cap_paise: 1500000,
    emp_esi_percent: resolvedEsiPercent,
    empr_esi_percent: 0,
    emp_esi_gross_limit_paise: 2100000,
    empr_esi_gross_limit_paise: 2100000,
    emp_esi_base: 'total_earnings',
    pt_slabs_json: company?.pt_slabs_json || '[]',
    canteen_slabs_json: company?.canteen_slabs_json || '[]',
    service_charge_slabs_json: company?.service_charge_slabs_json || '[]',
    empr_uniform_min_days: company?.empr_uniform_min_days ?? 0,
    empr_uniform_amount_paise: company?.empr_uniform_amount_paise ?? 0,
    rounding_method: company?.rounding_method || 'nearest',
  });

  return Object.freeze({
    period,
    clientId,
    central: null,
    company: company ? Object.freeze({ ...company }) : null,
    merged: builtInMerged,
    completeness,
    missingReasons,
    source: hasCustomPf || hasCustomEsi ? 'central+company' : 'built_in',
  });
}

export async function listCentralStatutoryConfigs(db: Client): Promise<CentralStatutoryConfig[]> {
  try {
    const flags = await getCentralConfigSchemaFlags(db);
    const orderBy = flags.hasVersion ? `effective_from DESC, version DESC` : `effective_from DESC, created_at DESC`;
    const rows = await queryAll<CentralStatutoryConfig>(
      {
        sql: `SELECT * FROM payroll_configurations ORDER BY ${orderBy}`,
        args: [],
      },
      db
    );
    return rows.map((row) => ({
      ...row,
      version: row.version ?? 1,
      is_active: row.is_active ?? (row.status === 'active' ? 1 : 0),
      emp_pf_base: row.emp_pf_base || 'earned_basic_da',
      emp_esi_base: row.emp_esi_base || 'total_earnings',
      reason: row.reason ?? null,
    }));
  } catch {
    return [];
  }
}

export interface UpsertCentralStatutoryInput {
  name: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  pfWageCeilingPaise: number;
  pfEmployeePercent: number;
  empPfBase?: string;
  emprEpfPercent: number;
  emprEpsPercent: number;
  emprEpsCapPaise: number;
  emprEdliPercent: number;
  emprAdminPercent: number;
  esiWageLimitPaise: number;
  esiEmployeePercent: number;
  esiEmployerPercent: number;
  empEsiBase?: string;
  reason: string;
  status?: 'active' | 'draft';
  autoClosePrevious?: boolean;
}

export async function createCentralStatutoryConfig(
  db: Client,
  input: UpsertCentralStatutoryInput,
  actor: { id: string; email: string }
): Promise<CentralStatutoryConfig> {
  if (!input.name?.trim()) throw new Error('Configuration name is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom)) {
    throw new Error('effectiveFrom must be in YYYY-MM-DD format.');
  }
  if (input.effectiveTo && !/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveTo)) {
    throw new Error('effectiveTo must be in YYYY-MM-DD format.');
  }
  if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
    throw new Error('effectiveTo cannot be earlier than effectiveFrom.');
  }
  if (!input.reason?.trim()) {
    throw new Error('Audit reason is required when updating statutory configuration.');
  }

  const numericChecks: Array<[string, number]> = [
    ['pfWageCeilingPaise', input.pfWageCeilingPaise],
    ['pfEmployeePercent', input.pfEmployeePercent],
    ['emprEpfPercent', input.emprEpfPercent],
    ['emprEpsPercent', input.emprEpsPercent],
    ['emprEpsCapPaise', input.emprEpsCapPaise],
    ['emprEdliPercent', input.emprEdliPercent],
    ['emprAdminPercent', input.emprAdminPercent],
    ['esiWageLimitPaise', input.esiWageLimitPaise],
    ['esiEmployeePercent', input.esiEmployeePercent],
    ['esiEmployerPercent', input.esiEmployerPercent],
  ];
  for (const [field, val] of numericChecks) {
    if (typeof val !== 'number' || Number.isNaN(val) || val < 0) {
      throw new Error(`${field} must be a non-negative number.`);
    }
  }

  const flags = await getCentralConfigSchemaFlags(db);
  const targetStatus = input.status || 'active';
  const effectiveToCheck = input.effectiveTo || '9999-12-31';
  const activeCond = flags.hasIsActive ? `status = 'active' AND is_active = 1` : `status = 'active'`;
  const preCloseStmts: InStatement[] = [];

  if (targetStatus === 'active') {
    const overlap = await queryOne<{ id: string; effective_from: string; effective_to: string | null }>(
      {
        sql: `SELECT id, effective_from, effective_to FROM payroll_configurations
              WHERE ${activeCond}
                AND effective_from <= ?
                AND COALESCE(effective_to, '9999-12-31') >= ?
              LIMIT 1`,
        args: [effectiveToCheck, input.effectiveFrom],
      },
      db
    );
    if (overlap) {
      if (input.autoClosePrevious && overlap.effective_from < input.effectiveFrom) {
        const d = new Date(`${input.effectiveFrom}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() - 1);
        const dayBefore = d.toISOString().slice(0, 10);
        preCloseStmts.push({
          sql: flags.hasExtendedCols
            ? `UPDATE payroll_configurations SET effective_to = ?, updated_by = ?, updated_at = ? WHERE id = ?`
            : `UPDATE payroll_configurations SET effective_to = ?, updated_at = ? WHERE id = ?`,
          args: flags.hasExtendedCols
            ? [dayBefore, actor.email || actor.id, new Date().toISOString(), overlap.id]
            : [dayBefore, new Date().toISOString(), overlap.id],
        });
      } else {
        throw new Error(
          `Overlapping active statutory configuration exists (${overlap.effective_from} to ${overlap.effective_to || 'open'}). Close or set effective_to on the prior range first.`
        );
      }
    }
  }

  let nextVersion = 1;
  if (flags.hasVersion) {
    const maxVerRow = await queryOne<{ max_ver: number | null }>(
      { sql: `SELECT MAX(version) as max_ver FROM payroll_configurations`, args: [] },
      db
    );
    nextVersion = (maxVerRow?.max_ver || 0) + 1;
  } else {
    const cntRow = await queryOne<{ cnt: number }>(
      { sql: `SELECT COUNT(*) as cnt FROM payroll_configurations`, args: [] },
      db
    );
    nextVersion = (cntRow?.cnt || 0) + 1;
  }
  const now = new Date().toISOString();
  const id = `stat_cfg_${input.effectiveFrom}_v${nextVersion}_${Date.now()}`;
  const pfEmployerTotal = 0;

  const auditId = `audit_stat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const insertStmt: InStatement = flags.hasExtendedCols
    ? {
        sql: `INSERT INTO payroll_configurations (
                id, name, version, effective_from, effective_to, is_active, status,
                pf_wage_ceiling_paise, pf_employee_percent, emp_pf_base,
                pf_employer_percent, empr_epf_percent, empr_eps_percent, empr_eps_cap_paise,
                empr_edli_percent, empr_admin_percent,
                esi_wage_limit_paise, esi_employee_percent, esi_employer_percent, emp_esi_base,
                reason, created_by, updated_by, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          input.name.trim(),
          nextVersion,
          input.effectiveFrom,
          input.effectiveTo || null,
          targetStatus === 'active' ? 1 : 0,
          targetStatus,
          Math.round(input.pfWageCeilingPaise),
          input.pfEmployeePercent,
          input.empPfBase || 'earned_basic_da',
          pfEmployerTotal,
          0,
          0,
          0,
          0,
          0,
          Math.round(input.esiWageLimitPaise),
          input.esiEmployeePercent,
          0,
          input.empEsiBase || 'total_earnings',
          input.reason.trim(),
          actor.email || actor.id,
          actor.email || actor.id,
          now,
          now,
        ],
      }
    : {
        sql: `INSERT INTO payroll_configurations (
                id, name, effective_from, effective_to,
                pf_wage_ceiling_paise, pf_employee_percent, pf_employer_percent,
                esi_wage_limit_paise, esi_employee_percent, esi_employer_percent,
                pt_slabs_json, status, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)`,
        args: [
          id,
          input.name.trim(),
          input.effectiveFrom,
          input.effectiveTo || null,
          Math.round(input.pfWageCeilingPaise),
          input.pfEmployeePercent,
          0,
          Math.round(input.esiWageLimitPaise),
          input.esiEmployeePercent,
          0,
          targetStatus,
          now,
          now,
        ],
      };

  const stmts: InStatement[] = [
    ...preCloseStmts,
    insertStmt,
    {
      sql: `INSERT INTO audit_logs (
              id, user_id, user_email, action, module, record_id, client_id,
              previous_value_json, new_value_json, reason, timestamp
            ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
      args: [
        auditId,
        actor.id,
        actor.email,
        'CREATE_STATUTORY_CONFIG',
        'payroll_statutory_config',
        id,
        JSON.stringify({ ...input, version: nextVersion, pfEmployerTotal }),
        input.reason.trim(),
        now,
      ],
    },
  ];

  await batch(stmts, db);

  const created = await queryOne<CentralStatutoryConfig>(
    { sql: `SELECT * FROM payroll_configurations WHERE id = ?`, args: [id] },
    db
  );
  return created!;
}

export async function closeCentralStatutoryConfig(
  db: Client,
  id: string,
  effectiveTo: string,
  reason: string,
  actor: { id: string; email: string }
): Promise<CentralStatutoryConfig> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveTo)) {
    throw new Error('effectiveTo must be in YYYY-MM-DD format.');
  }
  const existing = await queryOne<CentralStatutoryConfig>(
    { sql: `SELECT * FROM payroll_configurations WHERE id = ?`, args: [id] },
    db
  );
  if (!existing) throw new Error('Statutory configuration record not found.');
  if (effectiveTo < existing.effective_from) {
    throw new Error('effectiveTo cannot be earlier than effective_from.');
  }

  const now = new Date().toISOString();
  const auditId = `audit_stat_close_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const flags = await getCentralConfigSchemaFlags(db);
  await batch(
    [
      {
        sql: flags.hasExtendedCols
          ? `UPDATE payroll_configurations SET effective_to = ?, updated_by = ?, updated_at = ? WHERE id = ?`
          : `UPDATE payroll_configurations SET effective_to = ?, updated_at = ? WHERE id = ?`,
        args: flags.hasExtendedCols
          ? [effectiveTo, actor.email || actor.id, now, id]
          : [effectiveTo, now, id],
      },
      {
        sql: `INSERT INTO audit_logs (
                id, user_id, user_email, action, module, record_id, client_id,
                previous_value_json, new_value_json, reason, timestamp
              ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        args: [
          auditId,
          actor.id,
          actor.email,
          'CLOSE_STATUTORY_CONFIG',
          'payroll_statutory_config',
          id,
          JSON.stringify({ effective_to: existing.effective_to }),
          JSON.stringify({ effective_to: effectiveTo }),
          reason || 'Closed statutory effective date range',
          now,
        ],
      },
    ],
    db
  );

  const updated = await queryOne<CentralStatutoryConfig>(
    { sql: `SELECT * FROM payroll_configurations WHERE id = ?`, args: [id] },
    db
  );
  return updated!;
}
