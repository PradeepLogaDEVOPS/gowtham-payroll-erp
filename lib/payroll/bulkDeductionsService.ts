import type { Client, InStatement } from '@libsql/client';
import crypto from 'node:crypto';
import { queryAll, queryOne, batch } from '@/lib/db/sqlite';
import { PayrollProcessingEngine } from './payrollProcessingEngine';
import type { ParsedDeductionExcelRow } from '@/lib/excel/deductionsExcel';

export interface DeductionFieldValues {
  canteen: number;
  uniform: number;
  advance: number;
  room: number;
  lwf: number;
  employerLwf: number;
  serviceCharge: number;
  employerUniform: number;
}

export interface BulkDeductionPreviewRow {
  rowNumber: number;
  employeeCode: string;
  excelEmployeeName: string;
  erpEmployeeId?: string;
  erpEmployeeName?: string;
  status: 'valid' | 'invalid' | 'duplicate';
  errors: string[];
  warnings: string[];
  fieldsToUpdateCount: number;
  existing: DeductionFieldValues | null;
  proposed: {
    canteen: number | null;
    uniform: number | null;
    advance: number | null;
    room: number | null;
    lwf: number | null;
    employerLwf: number | null;
    serviceCharge: number | null;
    employerUniform: number | null;
  };
  resolved: DeductionFieldValues;
}

export interface BulkDeductionsPreviewResult {
  clientId: string;
  period: string;
  importHash: string;
  totalRows: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  nameWarningCount: number;
  fieldsToUpdateCount: number;
  previewRows: BulkDeductionPreviewRow[];
}

function paiseToInr(v: unknown): number {
  return Math.round((Number(v || 0) / 100) * 100) / 100;
}

function computeImportHash(clientId: string, period: string, rows: ParsedDeductionExcelRow[]): string {
  const payload = JSON.stringify({
    clientId,
    period,
    rows: rows.map((r) => [
      r.employeeCode,
      r.canteen,
      r.uniform,
      r.advance,
      r.room,
      r.lwf,
      r.employerLwf,
      r.serviceCharge,
      r.employerUniform,
    ]),
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export async function assertDeductionsEditableForPeriod(
  db: Client | undefined,
  clientId: string,
  period: string
): Promise<void> {
  if (!clientId || !/^\d{4}-\d{2}$/.test(period || '')) {
    throw new Error('clientId and period (YYYY-MM) are required.');
  }

  const clientRow = await queryOne<{ id: string }>(
    { sql: `SELECT id FROM client_companies WHERE id = ? LIMIT 1`, args: [clientId] },
    db
  );
  if (!clientRow) {
    throw new Error(`Selected company '${clientId}' does not exist.`);
  }

  const existingRun = await queryOne<{ id: string; status: string }>(
    {
      sql: `SELECT id, status FROM payroll_runs WHERE client_id = ? AND payroll_period = ? AND status != 'cancelled' LIMIT 1`,
      args: [clientId, period],
    },
    db
  );
  if (existingRun) {
    if (['finalized', 'locked', 'paid'].includes(existingRun.status)) {
      throw new Error(`Cannot modify deductions: payroll run for ${period} is ${existingRun.status}.`);
    }
    const latestApp = await queryOne<{ to_status: string }>(
      {
        sql: `SELECT to_status FROM payroll_approvals WHERE payroll_run_id = ? ORDER BY performed_at DESC LIMIT 1`,
        args: [existingRun.id],
      },
      db
    );
    if (
      latestApp &&
      ['Submitted for Approval', 'Approved', 'Finalized', 'Locked', 'Paid'].includes(latestApp.to_status)
    ) {
      throw new Error(
        `Cannot modify deductions: payroll run for ${period} is in '${latestApp.to_status}' stage. Reject back to Draft first.`
      );
    }
  }
}

export async function previewBulkDeductionsImport(
  db: Client | undefined,
  params: {
    clientId: string;
    period: string;
    rows: ParsedDeductionExcelRow[];
  }
): Promise<BulkDeductionsPreviewResult> {
  const { clientId, period, rows } = params;
  if (!clientId || !/^\d{4}-\d{2}$/.test(period || '')) {
    throw new Error('clientId and period (YYYY-MM) are required.');
  }

  const companyEmployees = await queryAll<{
    id: string;
    employee_code: string;
    name: string;
    current_client_id: string;
  }>(
    {
      sql: `SELECT id, employee_code, name, current_client_id
            FROM employees
            WHERE current_client_id = ? AND status != 'archived'`,
      args: [clientId],
    },
    db
  );

  const byCode = new Map<string, { id: string; employee_code: string; name: string }>();
  for (const e of companyEmployees) {
    byCode.set(e.employee_code.trim().toUpperCase(), e);
  }

  // Also load any cross-company matches for clear diagnostics
  const unknownCodes = Array.from(
    new Set(
      rows
        .map((r) => r.employeeCode.trim().toUpperCase())
        .filter((c) => c && !byCode.has(c))
    )
  );
  const otherCompanyByCode = new Map<string, { employee_code: string; current_client_id: string }>();
  if (unknownCodes.length > 0) {
    const CHUNK = 400;
    for (let i = 0; i < unknownCodes.length; i += CHUNK) {
      const slice = unknownCodes.slice(i, i + CHUNK);
      const otherRows = await queryAll<{ employee_code: string; current_client_id: string }>(
        {
          sql: `SELECT employee_code, current_client_id FROM employees WHERE UPPER(employee_code) IN (${slice.map(() => '?').join(',')})`,
          args: slice,
        },
        db
      );
      for (const o of otherRows) {
        otherCompanyByCode.set(o.employee_code.trim().toUpperCase(), o);
      }
    }
  }

  const existingDeductions = await queryAll<any>(
    {
      sql: `SELECT * FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`,
      args: [clientId, period],
    },
    db
  );
  const existingByEmpId = new Map<string, any>(existingDeductions.map((d) => [d.employee_id, d]));

  // Detect duplicates in Excel
  const codeCounts = new Map<string, number>();
  for (const r of rows) {
    const key = r.employeeCode.trim().toUpperCase();
    if (key) codeCounts.set(key, (codeCounts.get(key) || 0) + 1);
  }

  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;
  let nameWarningCount = 0;
  let totalFieldsToUpdate = 0;

  const previewRows: BulkDeductionPreviewRow[] = rows.map((r) => {
    const codeKey = r.employeeCode.trim().toUpperCase();
    const errors = [...(r.parseErrors || [])];
    const warnings: string[] = [];
    let status: 'valid' | 'invalid' | 'duplicate' = 'valid';

    const matchedEmp = codeKey ? byCode.get(codeKey) : undefined;
    if (!codeKey) {
      status = 'invalid';
    } else if ((codeCounts.get(codeKey) || 0) > 1) {
      status = 'duplicate';
      errors.push(`Duplicate Employee ID '${r.employeeCode}' in Excel file`);
    } else if (!matchedEmp) {
      status = 'invalid';
      const other = otherCompanyByCode.get(codeKey);
      if (other) {
        errors.push(`Employee '${r.employeeCode}' belongs to another company (${other.current_client_id})`);
      } else {
        errors.push(`Unknown Employee ID '${r.employeeCode}'`);
      }
    } else if (
      r.excelEmployeeName &&
      r.excelEmployeeName.trim().toLowerCase() !== matchedEmp.name.trim().toLowerCase()
    ) {
      warnings.push(`Excel name "${r.excelEmployeeName}" differs from ERP name "${matchedEmp.name}"`);
    }

    // Re-validate numeric amounts server-side
    const numericPairs: Array<[string, number | null]> = [
      ['Canteen', r.canteen],
      ['Uniform', r.uniform],
      ['Advance', r.advance],
      ['Room', r.room],
      ['Employee LWF', r.lwf],
      ['Employer LWF', r.employerLwf],
      ['Service Charge', r.serviceCharge],
      ['Employer Uniform', r.employerUniform],
    ];
    for (const [lbl, val] of numericPairs) {
      if (val !== null && (typeof val !== 'number' || !Number.isFinite(val) || isNaN(val) || val < 0)) {
        errors.push(`${lbl}: invalid or negative amount`);
      }
    }

    if (errors.length > 0 && status === 'valid') {
      status = 'invalid';
    }

    const existingRow = matchedEmp ? existingByEmpId.get(matchedEmp.id) : null;
    const existing: DeductionFieldValues | null = existingRow
      ? {
          canteen: paiseToInr(existingRow.canteen_paise ?? existingRow.canteen_override_paise),
          uniform: paiseToInr(existingRow.uniform_paise),
          advance: paiseToInr(existingRow.advance_paise),
          room: paiseToInr(existingRow.room_paise),
          lwf: paiseToInr(existingRow.lwf_paise),
          employerLwf: paiseToInr(existingRow.employer_lwf_paise),
          serviceCharge: paiseToInr(existingRow.service_charge_paise),
          employerUniform: paiseToInr(existingRow.empr_uniform_paise),
        }
      : null;

    const resolved: DeductionFieldValues = {
      canteen: r.canteen !== null ? r.canteen : existing?.canteen ?? 0,
      uniform: r.uniform !== null ? r.uniform : existing?.uniform ?? 0,
      advance: r.advance !== null ? r.advance : existing?.advance ?? 0,
      room: r.room !== null ? r.room : existing?.room ?? 0,
      lwf: r.lwf !== null ? r.lwf : existing?.lwf ?? 0,
      employerLwf: r.employerLwf !== null ? r.employerLwf : existing?.employerLwf ?? 0,
      serviceCharge: r.serviceCharge !== null ? r.serviceCharge : existing?.serviceCharge ?? 0,
      employerUniform: r.employerUniform !== null ? r.employerUniform : existing?.employerUniform ?? 0,
    };

    const rowFieldsToUpdate = [
      r.canteen,
      r.uniform,
      r.advance,
      r.room,
      r.lwf,
      r.employerLwf,
      r.serviceCharge,
      r.employerUniform,
    ].filter((v) => v !== null).length;

    if (status === 'valid') {
      validCount++;
      totalFieldsToUpdate += rowFieldsToUpdate;
      if (warnings.length > 0) nameWarningCount++;
    } else if (status === 'duplicate') {
      duplicateCount++;
    } else {
      invalidCount++;
    }

    return {
      rowNumber: r.rowNumber,
      employeeCode: r.employeeCode,
      excelEmployeeName: r.excelEmployeeName,
      erpEmployeeId: matchedEmp?.id,
      erpEmployeeName: matchedEmp?.name,
      status,
      errors,
      warnings,
      fieldsToUpdateCount: rowFieldsToUpdate,
      existing,
      proposed: {
        canteen: r.canteen,
        uniform: r.uniform,
        advance: r.advance,
        room: r.room,
        lwf: r.lwf,
        employerLwf: r.employerLwf,
        serviceCharge: r.serviceCharge,
        employerUniform: r.employerUniform,
      },
      resolved,
    };
  });

  return {
    clientId,
    period,
    importHash: computeImportHash(clientId, period, rows),
    totalRows: rows.length,
    validCount,
    invalidCount,
    duplicateCount,
    nameWarningCount,
    fieldsToUpdateCount: totalFieldsToUpdate,
    previewRows,
  };
}

export async function commitBulkDeductionsImport(
  db: Client | undefined,
  params: {
    clientId: string;
    period: string;
    rows: ParsedDeductionExcelRow[];
    importHash?: string;
    reason?: string;
    actor: { id: string; email: string };
  }
): Promise<{
  savedCount: number;
  fieldsUpdatedCount: number;
  importHash: string;
  skippedInvalidCount: number;
}> {
  const { clientId, period, rows, actor } = params;
  await assertDeductionsEditableForPeriod(db, clientId, period);

  const preview = await previewBulkDeductionsImport(db, { clientId, period, rows });
  const effectiveHash = params.importHash || preview.importHash;

  if (preview.validCount === 0) {
    throw new Error('No valid rows to import.');
  }

  // Prevent duplicate processing of the exact same import payload
  const duplicateImport = await queryOne<{ id: string }>(
    {
      sql: `SELECT id FROM audit_logs
            WHERE module = 'payroll_deductions'
              AND action = 'BULK_IMPORT_MANUAL_DEDUCTIONS'
              AND client_id = ?
              AND record_id = ?
            LIMIT 1`,
      args: [clientId, `bulk_${clientId}_${period}_${effectiveHash.slice(0, 16)}`],
    },
    db
  );
  if (duplicateImport) {
    throw new Error('This exact Excel import has already been processed for this company and period.');
  }

  const cols = await queryAll<{ name: string }>(
    { sql: `PRAGMA table_info(payroll_manual_deductions)`, args: [] },
    db
  );
  const hasConfirmCols = cols.some((c) => c.name === 'is_confirmed');
  const hasManualPtCols = cols.some((c) => c.name === 'pt_paise');
  const hasCanteenOverrideCol = cols.some((c) => c.name === 'canteen_override_paise');

  const existingDeductions = await queryAll<any>(
    {
      sql: `SELECT * FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`,
      args: [clientId, period],
    },
    db
  );
  const existingByEmpId = new Map<string, any>(existingDeductions.map((d) => [d.employee_id, d]));

  const now = new Date().toISOString();
  const validRows = preview.previewRows.filter((r) => r.status === 'valid' && r.erpEmployeeId);
  const statements: InStatement[] = [];

  for (const r of validRows) {
    const empId = r.erpEmployeeId!;
    const existing = existingByEmpId.get(empId);
    const id = existing?.id || `pmd_${clientId}_${empId}_${period}`;

    // CRITICAL: Never touch pt_paise during Excel import so automatic PT policy (or existing PT override) is preserved!
    const preservedPtPaise =
      existing && existing.pt_paise !== undefined ? existing.pt_paise : null;

    const canteenPaise = Math.round(r.resolved.canteen * 100);
    const uniformPaise = Math.round(r.resolved.uniform * 100);
    const advancePaise = Math.round(r.resolved.advance * 100);
    const roomPaise = Math.round(r.resolved.room * 100);
    const lwfPaise = Math.round(r.resolved.lwf * 100);
    const employerLwfPaise = Math.round(r.resolved.employerLwf * 100);
    const serviceChargePaise = Math.round(r.resolved.serviceCharge * 100);
    const employerUniformPaise = Math.round(r.resolved.employerUniform * 100);

    const reasonText =
      String(params.reason || '').trim() || `Bulk Excel import (${period})`;

    if (hasConfirmCols && hasManualPtCols) {
      statements.push({
        sql: `INSERT INTO payroll_manual_deductions (
                id, client_id, employee_id, period,
                pt_paise, canteen_paise, uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                service_charge_paise, empr_uniform_paise,
                reason, entered_by, approval_status, approved_by, approved_at,
                is_confirmed, confirmed_by, confirmed_at, source, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, 1, ?, ?, 'excel_import', ?, ?)
              ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
                canteen_paise = excluded.canteen_paise,
                uniform_paise = excluded.uniform_paise,
                advance_paise = excluded.advance_paise,
                room_paise = excluded.room_paise,
                lwf_paise = excluded.lwf_paise,
                employer_lwf_paise = excluded.employer_lwf_paise,
                service_charge_paise = excluded.service_charge_paise,
                empr_uniform_paise = excluded.empr_uniform_paise,
                reason = excluded.reason,
                entered_by = excluded.entered_by,
                approval_status = 'approved',
                approved_by = excluded.approved_by,
                approved_at = excluded.approved_at,
                is_confirmed = 1,
                confirmed_by = excluded.confirmed_by,
                confirmed_at = excluded.confirmed_at,
                source = 'excel_import',
                updated_at = excluded.updated_at`,
        args: [
          id,
          clientId,
          empId,
          period,
          preservedPtPaise,
          canteenPaise,
          uniformPaise,
          advancePaise,
          roomPaise,
          lwfPaise,
          employerLwfPaise,
          serviceChargePaise,
          employerUniformPaise,
          reasonText,
          actor.email,
          actor.email,
          now,
          actor.email,
          now,
          now,
          now,
        ],
      });
    } else if (hasConfirmCols && hasCanteenOverrideCol) {
      const nextCanteenOverridePaise =
        r.proposed.canteen !== null
          ? canteenPaise
          : existing?.canteen_override_paise !== undefined
            ? existing.canteen_override_paise
            : null;
      statements.push({
        sql: `INSERT INTO payroll_manual_deductions (
                id, client_id, employee_id, period,
                uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                canteen_override_paise, canteen_override_reason,
                reason, entered_by, approval_status, approved_by, approved_at,
                is_confirmed, confirmed_by, confirmed_at, source, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, 1, ?, ?, 'excel_import', ?, ?)
              ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
                uniform_paise = excluded.uniform_paise,
                advance_paise = excluded.advance_paise,
                room_paise = excluded.room_paise,
                lwf_paise = excluded.lwf_paise,
                employer_lwf_paise = excluded.employer_lwf_paise,
                canteen_override_paise = excluded.canteen_override_paise,
                canteen_override_reason = excluded.canteen_override_reason,
                reason = excluded.reason,
                entered_by = excluded.entered_by,
                approval_status = 'approved',
                approved_by = excluded.approved_by,
                approved_at = excluded.approved_at,
                is_confirmed = 1,
                confirmed_by = excluded.confirmed_by,
                confirmed_at = excluded.confirmed_at,
                source = 'excel_import',
                updated_at = excluded.updated_at`,
        args: [
          id,
          clientId,
          empId,
          period,
          uniformPaise,
          advancePaise,
          roomPaise,
          lwfPaise,
          employerLwfPaise,
          nextCanteenOverridePaise,
          r.proposed.canteen !== null ? reasonText : existing?.canteen_override_reason ?? null,
          reasonText,
          actor.email,
          actor.email,
          now,
          actor.email,
          now,
          now,
          now,
        ],
      });
    } else {
      statements.push({
        sql: `INSERT INTO payroll_manual_deductions (
                id, client_id, employee_id, period,
                uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                reason, entered_by, approval_status, approved_by, approved_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?)
              ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
                uniform_paise = excluded.uniform_paise,
                advance_paise = excluded.advance_paise,
                room_paise = excluded.room_paise,
                lwf_paise = excluded.lwf_paise,
                employer_lwf_paise = excluded.employer_lwf_paise,
                reason = excluded.reason,
                entered_by = excluded.entered_by,
                approval_status = 'approved',
                approved_by = excluded.approved_by,
                approved_at = excluded.approved_at,
                updated_at = excluded.updated_at`,
        args: [
          id,
          clientId,
          empId,
          period,
          uniformPaise,
          advancePaise,
          roomPaise,
          lwfPaise,
          employerLwfPaise,
          reasonText,
          actor.email,
          actor.email,
          now,
          now,
          now,
        ],
      });
    }
  }

  statements.push({
    sql: `INSERT INTO audit_logs (
            id, user_id, user_email, action, module, record_id, client_id,
            previous_value_json, new_value_json, reason, ip_address, timestamp
          ) VALUES (?, ?, ?, 'BULK_IMPORT_MANUAL_DEDUCTIONS', 'payroll_deductions', ?, ?, NULL, ?, ?, NULL, ?)`,
    args: [
      `aud_bulk_ded_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      actor.id,
      actor.email,
      `bulk_${clientId}_${period}_${effectiveHash.slice(0, 16)}`,
      clientId,
      JSON.stringify({
        period,
        savedCount: validRows.length,
        fieldsUpdatedCount: preview.fieldsToUpdateCount,
        importHash: effectiveHash,
      }),
      String(params.reason || '').trim() || `Bulk Excel deductions import (${validRows.length} employees)`,
      now,
    ],
  });

  // Execute all upserts + audit log in a single atomic transaction
  await batch(statements, db);

  const engine = new PayrollProcessingEngine(db);
  await engine.syncDraftRunAfterManualDeductionChange({
    clientId,
    period,
    userEmail: actor.email,
  });

  return {
    savedCount: validRows.length,
    fieldsUpdatedCount: preview.fieldsToUpdateCount,
    importHash: effectiveHash,
    skippedInvalidCount: preview.invalidCount + preview.duplicateCount,
  };
}
