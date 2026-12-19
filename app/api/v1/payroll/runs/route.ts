import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { queryOne } from '@/lib/db/sqlite';
import { PayrollRepository } from '@/lib/db/repositories/payrollRepository';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  resolveAuthorizedClientIds,
  handleApiError,
} from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const clientId = searchParams.get('clientId') || undefined;
    const status = searchParams.get('status') || undefined;
    const runId = searchParams.get('runId') || undefined;
    const employeeId = searchParams.get('employeeId') || undefined;

    const payrollRepo = new PayrollRepository();

    if (runId) {
      const run = await payrollRepo.findRunById(runId);
      if (!run) return NextResponse.json({ ok: false, error: 'Payroll run not found' }, { status: 404 });
      if (run.client_id) requireClientAccess(user, run.client_id);
      const details = await payrollRepo.getEmployeeDetails(runId);
      return NextResponse.json({ ok: true, run, details });
    }

    const authorizedIds = resolveAuthorizedClientIds(user, clientId);

    if (employeeId) {
      let history = await payrollRepo.getEmployeeSalaryHistory({ clientId, employeeId });
      if (authorizedIds !== null) {
        history = history.filter((row) => row.run_client_id && authorizedIds.includes(row.run_client_id));
      }
      return NextResponse.json({ ok: true, history });
    }

    let runs = await payrollRepo.listRuns({ clientId, status });
    if (authorizedIds !== null) {
      runs = runs.filter((r) => r.client_id && authorizedIds.includes(r.client_id));
    }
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

    // Check for existing payroll run for same period
    const existing = await queryOne<{ id: string }>(`
      SELECT id FROM payroll_runs 
      WHERE client_id = ? AND payroll_period = ? AND status NOT IN ('cancelled')
    `, [clientId, payrollPeriod]);
    if (existing && existing.id !== id) {
      return NextResponse.json({ ok: false, error: 'A payroll run already exists for this period. Use the existing run or cancel it first.' }, { status: 409 });
    }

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

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ ok: false, error: 'Run id is required' }, { status: 400 });
    }

    const payrollRepo = new PayrollRepository();
    const run = await payrollRepo.findRunById(id);
    if (!run) {
      return NextResponse.json({ ok: false, error: 'Payroll run not found' }, { status: 404 });
    }

    if (run.client_id) {
      requireClientAccess(user, run.client_id);
    }

    await payrollRepo.deleteRun(id);

    return NextResponse.json({ ok: true, message: 'Payroll run deleted successfully' });
  } catch (err) {
    return handleApiError(err);
  }
}
