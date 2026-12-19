import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { ContractBillingRepository } from '@/lib/db/repositories/contractBillingRepository';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const body = await request.json();
    const { invoiceId, clientId, amountPaise, paymentDate, paymentMode, referenceNumber, notes } = body;

    if (!invoiceId || !clientId || !amountPaise || !paymentDate || !paymentMode || !referenceNumber) {
      return NextResponse.json(
        { ok: false, error: 'invoiceId, clientId, amountPaise, paymentDate, paymentMode, and referenceNumber are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);

    const billingRepo = new ContractBillingRepository();
    const invoice = await billingRepo.findInvoiceById(invoiceId);
    if (!invoice) {
      return NextResponse.json({ ok: false, error: 'Invoice not found' }, { status: 404 });
    }
    requireClientAccess(user, invoice.client_id);

    const receipt = await billingRepo.recordReceipt({
      invoiceId,
      clientId,
      amountPaise,
      paymentDate,
      paymentMode,
      referenceNumber,
      notes,
      receivedBy: user.id,
    });

    return NextResponse.json({ ok: true, receipt }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
