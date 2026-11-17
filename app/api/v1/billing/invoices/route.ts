import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { ContractBillingRepository } from '@/lib/db/repositories/contractBillingRepository';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('clientId') || undefined;
    const status = searchParams.get('status') || undefined;
    const invoiceId = searchParams.get('invoiceId') || undefined;

    const billingRepo = new ContractBillingRepository();

    if (invoiceId) {
      const invoice = await billingRepo.findInvoiceById(invoiceId);
      if (!invoice) return NextResponse.json({ ok: false, error: 'Invoice not found' }, { status: 404 });
      requireClientAccess(user, invoice.client_id);
      return NextResponse.json({ ok: true, invoice });
    }

    if (clientId && clientId !== 'all') {
      requireClientAccess(user, clientId);
    }

    const invoices = await billingRepo.listInvoices({ clientId, status });
    return NextResponse.json({ ok: true, invoices });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const body = await request.json();
    const { clientId, contractId, billingPeriod, invoiceDate, dueDate, cgstRate, sgstRate, igstRate, items } = body;

    if (!clientId || !contractId || !billingPeriod || !invoiceDate || !dueDate || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'clientId, contractId, billingPeriod, invoiceDate, dueDate, and items[] are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);

    const billingRepo = new ContractBillingRepository();
    const invoice = await billingRepo.createInvoice({
      clientId,
      contractId,
      billingPeriod,
      invoiceDate,
      dueDate,
      cgstRate,
      sgstRate,
      igstRate,
      items,
    });

    return NextResponse.json({ ok: true, invoice }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
