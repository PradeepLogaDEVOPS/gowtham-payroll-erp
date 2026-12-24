import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient, queryAll } from '@/lib/db/sqlite';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  resolveAuthorizedClientIds,
  handleApiError,
} from '@/lib/auth/serverAuth';
import { sortClientsByCode } from '@/lib/utils/clientSorting';
import {
  ptConfigTableExists,
  listPtConfigs,
  resolveEffectivePtConfig,
  createPtConfig,
  updatePtConfigStatus,
  DEFAULT_REFERENCE_PT_SLABS,
  parsePtSlabsJson,
} from '@/lib/payroll/ptConfigService';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'admin', 'hrAdmin', 'payrollFinance']);

    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || new Date().toISOString().slice(0, 7);
    const db = getDatabaseClient();
    const schemaReady = await ptConfigTableExists(db);

    const authorizedIds = resolveAuthorizedClientIds(user);
    const clients = await queryAll<{ id: string; code: string; name: string; status: string }>(
      { sql: `SELECT id, code, name, status FROM client_companies WHERE status = 'active' ORDER BY code ASC`, args: [] },
      db
    );
    const scopedClients = sortClientsByCode(
      authorizedIds !== null ? clients.filter((c) => authorizedIds.includes(c.id)) : clients
    );

    if (!schemaReady) {
      return NextResponse.json({
        ok: true,
        schemaReady: false,
        period,
        globalEffective: null,
        globalHistory: [],
        referenceDefaultSlabs: DEFAULT_REFERENCE_PT_SLABS,
        companies: scopedClients.map((c) => ({
          clientId: c.id,
          clientCode: c.code,
          clientName: c.name,
          mode: 'global_default' as const,
          resolvedSource: 'none' as const,
          resolvedSlabs: [],
          effectiveConfig: null,
          history: [],
        })),
      });
    }

    const [allRows, globalEffective] = await Promise.all([
      listPtConfigs(db),
      resolveEffectivePtConfig(db, 'all', period),
    ]);

    const globalHistory = allRows.filter((r) => r.client_scope === 'all' && r.client_id === null);
    const byCompany = new Map<string, typeof allRows>();
    for (const r of allRows) {
      if (r.client_scope === 'company' && r.client_id) {
        const list = byCompany.get(r.client_id) || [];
        list.push(r);
        byCompany.set(r.client_id, list);
      }
    }

    const companies = await Promise.all(
      scopedClients.map(async (c) => {
        const resolved = await resolveEffectivePtConfig(db, c.id, period);
        const history = byCompany.get(c.id) || [];
        const hasActiveCompany = resolved.source === 'company' && resolved.config !== null;
        return {
          clientId: c.id,
          clientCode: c.code,
          clientName: c.name,
          mode: hasActiveCompany ? ('custom_rates' as const) : ('global_default' as const),
          resolvedSource: resolved.source,
          resolvedSlabs: resolved.slabs,
          effectiveConfig: resolved.config,
          history,
        };
      })
    );

    return NextResponse.json({
      ok: true,
      schemaReady: true,
      period,
      globalEffective: globalEffective.config,
      globalEffectiveSlabs: globalEffective.slabs,
      globalHistory,
      referenceDefaultSlabs: DEFAULT_REFERENCE_PT_SLABS,
      companies,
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
    const db = getDatabaseClient();
    const actor = { id: user.id, email: user.email || user.id };

    if (body.action === 'activate' || body.action === 'deactivate') {
      if (!body.id) {
        return NextResponse.json({ ok: false, error: 'Configuration id is required.' }, { status: 400 });
      }
      if (body.clientId) {
        requireClientAccess(user, String(body.clientId));
      }
      const updated = await updatePtConfigStatus(
        db,
        String(body.id),
        body.action,
        String(body.reason || ''),
        actor,
        Boolean(body.autoClosePrevious)
      );
      return NextResponse.json({
        ok: true,
        config: updated,
        slabs: parsePtSlabsJson(updated.slabs_json),
      });
    }

    const clientScope = body.clientScope === 'company' ? 'company' : 'all';
    const clientId = clientScope === 'company' ? String(body.clientId || '').trim() : null;
    if (clientScope === 'company' && clientId) {
      requireClientAccess(user, clientId);
    }

    const created = await createPtConfig(
      db,
      {
        clientScope,
        clientId,
        name: String(body.name || '').trim(),
        slabs: Array.isArray(body.slabs) ? body.slabs : [],
        effectiveFrom: String(body.effectiveFrom || '').trim(),
        effectiveTo: body.effectiveTo ? String(body.effectiveTo).trim() : null,
        status: body.status === 'draft' ? 'draft' : 'active',
        reason: String(body.reason || '').trim(),
        autoClosePrevious: Boolean(body.autoClosePrevious),
      },
      actor
    );

    return NextResponse.json(
      {
        ok: true,
        config: created,
        slabs: parsePtSlabsJson(created.slabs_json),
      },
      { status: 201 }
    );
  } catch (err: any) {
    if (err?.message && !err?.statusCode) {
      const msg = String(err.message);
      const status = msg.includes('Overlapping') ? 409 : 400;
      return NextResponse.json({ ok: false, error: msg }, { status });
    }
    return handleApiError(err);
  }
}
