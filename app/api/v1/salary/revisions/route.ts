import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { requireAuth, requireRole, requireClientAccess, resolveAuthorizedClientIds, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const employeeId = searchParams.get('employeeId') || undefined;
    const clientId = searchParams.get('clientId') || undefined;
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!) : 100;
    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;

    const salaryRepo = new SalaryRepository();
    const allRevisions = await salaryRepo.listRevisions({
      employeeId,
      clientId: effectiveClientId,
      limit,
    });
    const revisions =
      authorizedIds !== null
        ? allRevisions.filter((r) => (r.client_id ? authorizedIds.includes(r.client_id) : false))
        : allRevisions;

    return NextResponse.json({ ok: true, revisions });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance']);

    const body = await request.json();
    const {
      structureId,
      effectiveDate,
      reason,
      basicPaise,
      daPaise,
      hraPaise,
      otherAllowancePaise,
      elWagesPaise,
      newGrossPaise,
    } = body;

    if (!structureId || !effectiveDate || !reason) {
      return NextResponse.json(
        { ok: false, error: 'structureId, effectiveDate, and reason are required' },
        { status: 400 }
      );
    }

    const salaryRepo = new SalaryRepository();
    const existingStructure = await salaryRepo.findById(structureId);
    if (!existingStructure) {
      return NextResponse.json({ ok: false, error: 'Salary structure not found' }, { status: 404 });
    }
    if (existingStructure.client_id) {
      requireClientAccess(user, existingStructure.client_id);
    }

    const result = await salaryRepo.createRevision({
      structureId,
      effectiveDate,
      reason,
      changedBy: user.email || user.id,
      basicPaise,
      daPaise,
      hraPaise,
      otherAllowancePaise,
      elWagesPaise,
      newGrossPaise,
    });

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
