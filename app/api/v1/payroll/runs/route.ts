import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { PayrollRepository } from '@/lib/db/repositories/payrollRepository';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const clientId = searchParams.get('clientId') || undefined;
    const status = searchParams.get('status') || undefined;
    const runId = searchParams.get('runId') || undefined;

    const payrollRepo = new PayrollRepository();

    if (runId) {
      const run = await payrollRepo.findRunById(runId);
      if (!run) return NextResponse.json({ ok: false, error: 'Payroll run not found' }, { status: 404 });
      if (run.client_id) requireClientAccess(user, run.client_id);
      const details = await payrollRepo.getEmployeeDetails(runId);
      return NextResponse.json({ ok: true, run, details });
    }

    if (clientId && clientId !== 'all') {
      requireClientAccess(user, clientId);
    }

    const runs = await payrollRepo.listRuns({ clientId, status });
    return NextResponse.json({ ok: true, runs });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const body = await request.json();
    const {
      id,
      payrollPeriod,
      clientId,
      status,
      totalGrossPaise,
      totalEarnedGrossPaise,
      totalDeductionsPaise,
      totalNetPayablePaise,
      totalEmployerCostPaise,
      employeeCount,
      details,
    } = body;

    if (!id || !payrollPeriod || !clientId || !status || !Array.isArray(details)) {
      return NextResponse.json(
        { ok: false, error: 'id, payrollPeriod, clientId, status, and details[] are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);

    const payrollRepo = new PayrollRepository();
    const run = await payrollRepo.createOrUpdateRun({
      id,
      payrollPeriod,
      clientId,
      status,
      totalGrossPaise: totalGrossPaise || 0,
      totalEarnedGrossPaise: totalEarnedGrossPaise || 0,
      totalDeductionsPaise: totalDeductionsPaise || 0,
      totalNetPayablePaise: totalNetPayablePaise || 0,
      totalEmployerCostPaise: totalEmployerCostPaise || 0,
      employeeCount: employeeCount || details.length,
      finalizedBy: status === 'finalized' ? user.id : null,
      finalizedAt: status === 'finalized' ? new Date().toISOString() : null,
      details,
    });

    return NextResponse.json({ ok: true, run });
  } catch (err) {
    return handleApiError(err);
  }
}
