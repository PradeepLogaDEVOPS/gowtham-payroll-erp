import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient, queryAll } from '@/lib/db/sqlite';
import { ClientRepository } from '@/lib/db/repositories/clientRepository';
import { AuditRepository } from '@/lib/db/repositories/auditRepository';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  resolveAuthorizedClientIds,
  handleApiError,
} from '@/lib/auth/serverAuth';
import { normalizeApplicabilityFlag } from '@/lib/payroll/applicability';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'admin', 'hrAdmin', 'payrollFinance']);

    const db = getDatabaseClient();
    const cols = await queryAll<{ name: string }>(
      { sql: `PRAGMA table_info(client_companies)`, args: [] },
      db
    );
    const schemaReady =
      cols.some((c) => c.name === 'default_pf_applicable') &&
      cols.some((c) => c.name === 'default_esi_applicable');

    const authorizedIds = resolveAuthorizedClientIds(user);
    const clientRepo = new ClientRepository(db);
    let clients = await clientRepo.list({ status: 'active' });
    if (authorizedIds !== null) {
      clients = clients.filter((c) => authorizedIds.includes(c.id));
    }

    const items = clients.map((c) => ({
      clientId: c.id,
      clientCode: c.code,
      clientName: c.name,
      defaultPfApplicable: normalizeApplicabilityFlag(c.default_pf_applicable),
      defaultEsiApplicable: normalizeApplicabilityFlag(c.default_esi_applicable),
    }));

    return NextResponse.json({ ok: true, schemaReady, items });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance', 'hrAdmin']);

    const body = await request.json();
    const clientId = String(body.clientId || '').trim();
    const reason = String(body.reason || '').trim();

    if (!clientId) {
      return NextResponse.json({ ok: false, error: 'clientId is required.' }, { status: 400 });
    }
    if (!reason) {
      return NextResponse.json(
        { ok: false, error: 'Audit reason is required when updating company applicability defaults.' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);

    const db = getDatabaseClient();
    const cols = await queryAll<{ name: string }>(
      { sql: `PRAGMA table_info(client_companies)`, args: [] },
      db
    );
    const schemaReady =
      cols.some((c) => c.name === 'default_pf_applicable') &&
      cols.some((c) => c.name === 'default_esi_applicable');
    if (!schemaReady) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Database migration 023_employee_pf_esi_applicability.sql has not been applied yet.',
        },
        { status: 409 }
      );
    }

    const clientRepo = new ClientRepository(db);
    const existing = await clientRepo.findById(clientId);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Company not found.' }, { status: 404 });
    }

    const defaultPfApplicable = normalizeApplicabilityFlag(body.defaultPfApplicable);
    const defaultEsiApplicable = normalizeApplicabilityFlag(body.defaultEsiApplicable);

    const updated = await clientRepo.update(clientId, {
      defaultPfApplicable,
      defaultEsiApplicable,
    });

    const auditRepo = new AuditRepository(db);
    await auditRepo
      .log({
        userId: user.id,
        userEmail: user.email || user.id,
        action: 'UPDATE_COMPANY_APPLICABILITY_DEFAULTS',
        module: 'payroll_applicability_defaults',
        recordId: clientId,
        clientId,
        previousValue: {
          default_pf_applicable: existing.default_pf_applicable ?? null,
          default_esi_applicable: existing.default_esi_applicable ?? null,
        },
        newValue: {
          default_pf_applicable: defaultPfApplicable,
          default_esi_applicable: defaultEsiApplicable,
        },
        reason,
      })
      .catch(() => {});

    return NextResponse.json({
      ok: true,
      item: {
        clientId: updated.id,
        clientCode: updated.code,
        clientName: updated.name,
        defaultPfApplicable: normalizeApplicabilityFlag(updated.default_pf_applicable),
        defaultEsiApplicable: normalizeApplicabilityFlag(updated.default_esi_applicable),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
