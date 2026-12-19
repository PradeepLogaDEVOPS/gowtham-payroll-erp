import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient, queryAll } from '@/lib/db/sqlite';
import { EmployeeRepository } from '@/lib/db/repositories/employeeRepository';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  handleApiError,
} from '@/lib/auth/serverAuth';
import { normalizeApplicabilityFlag } from '@/lib/payroll/applicability';

type BulkAction = 'unchanged' | 'yes' | 'no' | 'inherit';

function parseBulkAction(val: unknown): BulkAction {
  if (val === 'yes' || val === 'no' || val === 'inherit' || val === 'unchanged') {
    return val;
  }
  return 'unchanged';
}

function resolveActionValue(action: BulkAction, current: 0 | 1 | null): 0 | 1 | null {
  if (action === 'unchanged') return current;
  if (action === 'yes') return 1;
  if (action === 'no') return 0;
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance']);

    const body = await request.json();
    const rawIds: unknown[] = Array.isArray(body.employeeIds) ? body.employeeIds : [];
    const employeeIds = Array.from(
      new Set(rawIds.map((x) => String(x || '').trim()).filter(Boolean))
    );
    const expectedClientId = body.expectedClientId ? String(body.expectedClientId).trim() : undefined;
    const pfAction = parseBulkAction(body.pfAction);
    const esiAction = parseBulkAction(body.esiAction);
    const reason = String(body.reason || '').trim();

    if (employeeIds.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'At least one employeeId must be selected.' },
        { status: 400 }
      );
    }
    if (pfAction === 'unchanged' && esiAction === 'unchanged') {
      return NextResponse.json(
        { ok: false, error: 'Select a change for PF Applicable or ESI Applicable (cannot leave both unchanged).' },
        { status: 400 }
      );
    }
    if (!reason) {
      return NextResponse.json(
        { ok: false, error: 'Audit reason is required for bulk PF / ESI applicability updates.' },
        { status: 400 }
      );
    }

    const db = getDatabaseClient();
    const empCols = await queryAll<{ name: string }>(
      { sql: `PRAGMA table_info(employees)`, args: [] },
      db
    );
    const schemaReady =
      empCols.some((c) => c.name === 'pf_applicable') &&
      empCols.some((c) => c.name === 'esi_applicable');
    if (!schemaReady) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Database migration 023_employee_pf_esi_applicability.sql has not been applied yet.',
        },
        { status: 409 }
      );
    }

    // Batch-fetch all target employees in 1 query (zero N+1)
    const placeholders = employeeIds.map(() => '?').join(', ');
    const targetRows = await queryAll<{
      id: string;
      employee_code: string;
      name: string;
      current_client_id: string | null;
      pf_applicable: number | null;
      esi_applicable: number | null;
    }>(
      {
        sql: `SELECT id, employee_code, name, current_client_id, pf_applicable, esi_applicable
              FROM employees
              WHERE id IN (${placeholders})`,
        args: employeeIds,
      },
      db
    );

    if (targetRows.length !== employeeIds.length) {
      return NextResponse.json(
        { ok: false, error: 'One or more selected employees were not found.' },
        { status: 404 }
      );
    }

    // Enforce company-level access & cross-company guard
    for (const row of targetRows) {
      if (row.current_client_id) {
        requireClientAccess(user, row.current_client_id);
      }
      if (expectedClientId && expectedClientId !== 'all' && row.current_client_id !== expectedClientId) {
        return NextResponse.json(
          {
            ok: false,
            error: `Cross-company protection: Employee ${row.employee_code} (${row.name}) belongs to another company.`,
          },
          { status: 403 }
        );
      }
    }

    const updates = targetRows.map((row) => {
      const prevPf = normalizeApplicabilityFlag(row.pf_applicable);
      const prevEsi = normalizeApplicabilityFlag(row.esi_applicable);
      const nextPf = resolveActionValue(pfAction, prevPf);
      const nextEsi = resolveActionValue(esiAction, prevEsi);
      return {
        id: row.id,
        clientId: row.current_client_id,
        prevPf,
        prevEsi,
        nextPf,
        nextEsi,
      };
    });

    const repo = new EmployeeRepository(db);
    const result = await repo.bulkUpdateApplicability({
      updates,
      actor: { id: user.id, email: user.email || user.id },
      reason,
    });

    return NextResponse.json({
      ok: true,
      updatedCount: result.updatedCount,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
