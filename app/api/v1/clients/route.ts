import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { ClientRepository } from '@/lib/db/repositories/clientRepository';
import { AuditRepository } from '@/lib/db/repositories/auditRepository';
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
    const status = (searchParams.get('status') as any) || 'all';
    const search = searchParams.get('search') || undefined;
    const id = searchParams.get('id') || undefined;

    const clientRepo = new ClientRepository();

    if (id) {
      requireClientAccess(user, id);
      const single = await clientRepo.findById(id);
      if (!single) {
        return NextResponse.json({ ok: false, error: 'Client not found' }, { status: 404 });
      }
      return NextResponse.json({
        ok: true,
        client: single,
        clients: [single],
      });
    }

    const authorizedIds = resolveAuthorizedClientIds(user);
    let clients = await clientRepo.list({ status, search });

    if (authorizedIds !== null) {
      clients = clients.filter((c) => authorizedIds.includes(c.id));
    }

    return NextResponse.json({
      ok: true,
      clients,
      total: clients.length,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin']);

    const body = await request.json();
    const code = (body.code || '').trim().toUpperCase();
    const name = (body.name || '').trim();
    const employeeIdPrefix = (body.employeeIdPrefix || body.employee_id_prefix || '').trim().toUpperCase();
    const contactPerson = (body.contactPerson || body.contact_person || '').trim();
    const phone = (body.phone || '').trim();
    const email = (body.email || '').trim().toLowerCase();
    const address = body.address || null;
    const gstin = body.gstin || null;
    const contractStartDate = body.contractStartDate || body.contract_start_date || null;
    const contractEndDate = body.contractEndDate || body.contract_end_date || null;
    const billingDetails = body.billingDetails || body.billing_details || null;
    const status = (body.status === 'inactive' ? 'inactive' : 'active') as 'active' | 'inactive';

    if (!code || !name || !contactPerson || !phone) {
      return NextResponse.json(
        { ok: false, error: 'Company code, name, contact person, and phone are required.' },
        { status: 400 }
      );
    }

    const clientRepo = new ClientRepository();
    const existing = await clientRepo.findByCode(code);
    if (existing) {
      return NextResponse.json(
        { ok: false, error: `Company with code '${code}' already exists` },
        { status: 409 }
      );
    }

    const created = await clientRepo.create({
      code,
      name,
      employeeIdPrefix: employeeIdPrefix || undefined,
      contactPerson,
      phone,
      email,
      address,
      gstin,
      contractStartDate,
      contractEndDate,
      billingDetails,
      status,
    });

    const auditRepo = new AuditRepository();
    await auditRepo.log({
      userId: user.id,
      userEmail: user.email,
      action: 'created',
      module: 'clients',
      recordId: created.id,
      clientId: created.id,
      newValue: created,
      reason: 'Created new client company',
    }).catch(() => {});

    return NextResponse.json({ ok: true, client: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin']);

    const body = await request.json();
    const id = body.id;
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Client ID is required for update.' }, { status: 400 });
    }
    requireClientAccess(user, id);

    const clientRepo = new ClientRepository();
    const existing = await clientRepo.findById(id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Client not found.' }, { status: 404 });
    }

    const code = (body.code || existing.code).trim().toUpperCase();
    if (code !== existing.code) {
      const codeDuplicate = await clientRepo.findByCode(code);
      if (codeDuplicate && codeDuplicate.id !== id) {
        return NextResponse.json(
          { ok: false, error: `Client code '${code}' is already used by another company.` },
          { status: 409 }
        );
      }
    }

    const updated = await clientRepo.update(id, {
      code,
      name: body.name !== undefined ? body.name.trim() : existing.name,
      employeeIdPrefix:
        body.employeeIdPrefix !== undefined
          ? body.employeeIdPrefix
          : body.employee_id_prefix !== undefined
          ? body.employee_id_prefix
          : undefined,
      contactPerson: body.contactPerson !== undefined ? body.contactPerson.trim() : (body.contact_person || existing.contact_person),
      phone: body.phone !== undefined ? body.phone.trim() : existing.phone,
      email: body.email !== undefined ? body.email.trim().toLowerCase() : existing.email,
      address: body.address !== undefined ? body.address : existing.address,
      gstin: body.gstin !== undefined ? body.gstin : existing.gstin,
      contractStartDate: body.contractStartDate || body.contract_start_date || existing.contract_start_date,
      contractEndDate: body.contractEndDate || body.contract_end_date || existing.contract_end_date,
      billingDetails: body.billingDetails || body.billing_details || existing.billing_details,
      status: body.status || existing.status,
    });

    const auditRepo = new AuditRepository();
    await auditRepo.log({
      userId: user.id,
      userEmail: user.email,
      action: 'updated',
      module: 'clients',
      recordId: id,
      clientId: id,
      previousValue: existing,
      newValue: updated,
      reason: 'Updated client company details',
    }).catch(() => {});

    return NextResponse.json({ ok: true, client: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin']);

    const body = await request.json();
    const { id, status, reason } = body;

    if (!id || !status || (status !== 'active' && status !== 'inactive')) {
      return NextResponse.json(
        { ok: false, error: 'Valid client ID and status (active/inactive) are required.' },
        { status: 400 }
      );
    }

    const clientRepo = new ClientRepository();
    const existing = await clientRepo.findById(id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Client not found.' }, { status: 404 });
    }

    const updated = await clientRepo.update(id, { status });

    const auditRepo = new AuditRepository();
    await auditRepo.log({
      userId: user.id,
      userEmail: user.email,
      action: status === 'active' ? 'reactivated' : 'deactivated',
      module: 'clients',
      recordId: id,
      clientId: id,
      previousValue: { status: existing.status },
      newValue: { status },
      reason: reason || null,
    }).catch(() => {});

    return NextResponse.json({ ok: true, client: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
