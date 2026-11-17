import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { PaymentRepository } from '@/lib/db/repositories/paymentRepository';
import { requireAuth, requireRole, handleApiError } from '@/lib/auth/serverAuth';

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

    const paymentRepo = new PaymentRepository();
    const payments = await paymentRepo.listPaymentsForRun(runId);

    return NextResponse.json({ ok: true, payments });
  } catch (err) {
    return handleApiError(err);
  }
}
