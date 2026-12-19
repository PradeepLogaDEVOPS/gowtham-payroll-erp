import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { PaymentRepository } from '@/lib/db/repositories/paymentRepository';
import { getDatabaseClient, queryOne } from '@/lib/db/sqlite';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const body = await request.json();
    const { runId, employeeId, amountPaidPaise, paymentMethod, transactionReference, paymentDate, notes } = body;

    if (!runId || !employeeId || !amountPaidPaise || !paymentMethod || !transactionReference || !paymentDate) {
      return NextResponse.json(
        { ok: false, error: 'runId, employeeId, amountPaidPaise, paymentMethod, transactionReference, and paymentDate are required' },
        { status: 400 }
      );
    }

    const db = getDatabaseClient();
    const runRow = await queryOne<{ client_id: string }>(
      { sql: 'SELECT client_id FROM payroll_runs WHERE id = ? LIMIT 1', args: [runId] },
      db
    );
    if (!runRow) {
      return NextResponse.json({ ok: false, error: 'Payroll run not found' }, { status: 404 });
    }
    requireClientAccess(user, runRow.client_id);

    const paymentRepo = new PaymentRepository();
    const payment = await paymentRepo.recordDisbursement({
      runId,
      employeeId,
      amountPaidPaise,
      paymentMethod,
      transactionReference,
      paymentDate,
      notes,
    });

    return NextResponse.json({ ok: true, payment });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const { searchParams } = new URL(request.url);
    const runId = searchParams.get('runId');

    if (!runId) {
      return NextResponse.json({ ok: false, error: 'runId is required' }, { status: 400 });
    }

    const db = getDatabaseClient();
    const runRow = await queryOne<{ client_id: string }>(
      { sql: 'SELECT client_id FROM payroll_runs WHERE id = ? LIMIT 1', args: [runId] },
      db
    );
    if (!runRow) {
      return NextResponse.json({ ok: false, error: 'Payroll run not found' }, { status: 404 });
    }
    requireClientAccess(user, runRow.client_id);

    const paymentRepo = new PaymentRepository();
    const payments = await paymentRepo.listPaymentsForRun(runId);

    return NextResponse.json({ ok: true, payments });
  } catch (err) {
    return handleApiError(err);
  }
}
