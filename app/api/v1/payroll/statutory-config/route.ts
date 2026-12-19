import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { requireAuth, requireRole, handleApiError } from '@/lib/auth/serverAuth';
import {
  listCentralStatutoryConfigs,
  getEffectiveCentralStatutoryConfig,
  createCentralStatutoryConfig,
  closeCentralStatutoryConfig,
} from '@/lib/payroll/statutoryConfigService';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'admin', 'hrAdmin', 'payrollFinance']);

    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || new Date().toISOString().slice(0, 7);

    const db = getDatabaseClient();
    const [configs, effective] = await Promise.all([
      listCentralStatutoryConfigs(db),
      getEffectiveCentralStatutoryConfig(db, period),
    ]);

    return NextResponse.json({ ok: true, period, effective, configs });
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

    if (body.action === 'close') {
      if (!body.id || !body.effectiveTo) {
        return NextResponse.json(
          { ok: false, error: 'id and effectiveTo are required to close a statutory configuration.' },
          { status: 400 }
        );
      }
      const updated = await closeCentralStatutoryConfig(
        db,
        String(body.id),
        String(body.effectiveTo),
        String(body.reason || 'Closed effective date range'),
        actor
      );
      return NextResponse.json({ ok: true, config: updated });
    }

    const created = await createCentralStatutoryConfig(
      db,
      {
        name: String(body.name || '').trim(),
        effectiveFrom: String(body.effectiveFrom || '').trim(),
        effectiveTo: body.effectiveTo ? String(body.effectiveTo).trim() : null,
        pfWageCeilingPaise: Math.round(Number(body.pfWageCeiling) * 100),
        pfEmployeePercent: Number(body.pfEmployeePercent),
        empPfBase: body.empPfBase ? String(body.empPfBase) : 'earned_basic_da',
        emprEpfPercent: 0,
        emprEpsPercent: 0,
        emprEpsCapPaise: 0,
        emprEdliPercent: 0,
        emprAdminPercent: 0,
        esiWageLimitPaise: Math.round(Number(body.esiWageLimit) * 100),
        esiEmployeePercent: Number(body.esiEmployeePercent),
        esiEmployerPercent: 0,
        empEsiBase: body.empEsiBase ? String(body.empEsiBase) : 'total_earnings',
        reason: String(body.reason || '').trim(),
        status: body.status === 'draft' ? 'draft' : 'active',
        autoClosePrevious: Boolean(body.autoClosePrevious),
      },
      actor
    );

    return NextResponse.json({ ok: true, config: created }, { status: 201 });
  } catch (err: any) {
    if (err?.message && !err?.statusCode) {
      const msg = String(err.message);
      const status = msg.includes('Overlapping') ? 409 : 400;
      return NextResponse.json({ ok: false, error: msg }, { status });
    }
    return handleApiError(err);
  }
}
